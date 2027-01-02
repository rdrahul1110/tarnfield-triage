// Settings every function shares. This is the only file that touches keys.
import { createClient } from "npm:@supabase/supabase-js@2";
import { gemini, openrouter } from "./providers.ts";
import type { Ai } from "./agent_loop.ts";

export const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
export const must = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
// Lets the screens, which live at another address, call our functions.
export const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info" };
export const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", ...CORS } });
export async function allowed(req: Request): Promise<boolean> {
  const t = req.headers.get("x-run-token") ?? "";
  return !!t && (await db.rpc("check_run_token", { t })).data === true;
}
// The signed-in person behind a click. The name comes from the login, never from what the browser sends.
export async function signedIn(req: Request): Promise<{ name: string; role: string } | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer /i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  if (!data.user) return null;
  const row = must(await db.from("sign_ins").select("staff(name, role)").eq("user_id", data.user.id).maybeSingle());
  return (row?.staff as unknown as { name: string; role: string }) ?? null;
}
// Asks the rules to judge a file again, and waits for the answer.
export async function callRules(submission_id: string) {
  const token = must(await db.rpc("internal_token")) as string;
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/rules`, { method: "POST", headers: { "content-type": "application/json", "x-run-token": token }, body: JSON.stringify({ submission_id }) });
  return await r.json();
}

// Gemini is the main model. OpenRouter takes over if Gemini fails, for example when a daily limit runs out.
// deno-lint-ignore no-explicit-any
export function aiChoices(system: string, tools: any[]): Ai[] {
  const g = Deno.env.get("GEMINI_API_KEY_TARNISH"), or = Deno.env.get("OPENROUTER_API_KEY_2"), list: Ai[] = [];
  const main = "gemini-3.5-flash-lite", backup = ["nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free"];
  if (g) list.push({ model: main, llm: gemini(g, main, system, tools) });
  if (or) list.push({ model: backup[0], llm: openrouter(or, backup, system, tools) });
  if (!list.length) throw new Error("No AI key is set");
  return list;
}
