// Settings every function shares. This is the only file that touches keys.
import { createClient } from "npm:@supabase/supabase-js@2";
import { gemini } from "./gemini.ts";
import { openrouter } from "./openrouter.ts";
import type { Ai } from "./agent_loop.ts";

export const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
export const must = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
export const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
export async function allowed(req: Request): Promise<boolean> {
  const t = req.headers.get("x-run-token") ?? "";
  return !!t && (await db.rpc("check_run_token", { t })).data === true;
}
export const callRules = (req: Request | string, submission_id: string) => fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/rules`, { method: "POST", headers: { "content-type": "application/json", "x-run-token": typeof req === "string" ? req : req.headers.get("x-run-token") ?? "" }, body: JSON.stringify({ submission_id }) });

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
