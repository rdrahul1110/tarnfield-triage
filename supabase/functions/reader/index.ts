import { db } from "./db.ts";
import { type Llm, PROMPT_VERSION, runReader } from "./agent.ts";
import { gemini } from "./gemini.ts";
import { openrouter } from "./openrouter.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
// Gemini is the main model. OpenRouter takes over if Gemini fails, for example when a daily limit runs out.
const MAIN_MODEL = "gemini-3.5-flash-lite";
const BACKUP_MODELS = ["nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free"];
type Ai = { model: string; llm: Llm };
function aiChoices(): Ai[] {
  const g = Deno.env.get("GEMINI_API_KEY_TARNISH"), or = Deno.env.get("OPENROUTER_API_KEY_2");
  const list: Ai[] = [];
  if (g) list.push({ model: MAIN_MODEL, llm: gemini(g, MAIN_MODEL) });
  if (or) list.push({ model: BACKUP_MODELS[0], llm: openrouter(or, BACKUP_MODELS) });
  if (!list.length) throw new Error("No AI key is set");
  return list;
}
const must = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  const token = req.headers.get("x-run-token") ?? "";
  if (!token || (await db.rpc("check_run_token", { t: token })).data !== true) return reply({ error: "Not allowed" }, 401);
  const { submission_id } = await req.json().catch(() => ({}));
  const sub = await db.from("submissions").select("id").eq("id", String(submission_id)).maybeSingle();
  if (!sub.data) return reply({ error: "No such submission" }, 404);
  const run = must(await db.from("agent_runs").insert({ submission_id, agent: "reader", model: "not chosen yet", prompt_version: PROMPT_VERSION }).select("id").single())!;
  EdgeRuntime.waitUntil(work(submission_id, run.id, token));
  return reply({ run_id: run.id }, 202);
});

async function work(submission_id: string, run_id: string, token: string) {
  const log = async (action: string, detail: Record<string, unknown>) => {
    must(await db.from("logbook").insert({ submission_id, actor_type: "agent", actor: "reader", action, detail: { run_id, ...detail } }));
  };
  try {
    must(await db.from("submissions").update({ status: "reading" }).eq("id", submission_id));
    const rows = must(await db.from("documents").select("*").eq("submission_id", submission_id).order("file_name"))!;
    const docs = await Promise.all(rows.map(async (d) => {
      const f = await db.storage.from("submissions").download(d.storage_path);
      if (f.error) throw new Error(`Could not open ${d.file_name}: ${f.error.message}`);
      return { ...d, bytes: new Uint8Array(await f.data.arrayBuffer()) };
    }));
    const choices = aiChoices();
    let ai = choices[0], out: Awaited<ReturnType<typeof runReader>> | null = null;
    for (const [i, choice] of choices.entries()) {
      ai = choice;
      must(await db.from("agent_runs").update({ model: ai.model }).eq("id", run_id));
      await log("started", { model: ai.model, prompt: PROMPT_VERSION });
      try { out = await runReader(docs, ai.llm, log); break; }
      catch (e) {
        if (i === choices.length - 1) throw e;
        await log("switched_provider", { from: ai.model, reason: String(e instanceof Error ? e.message : e).slice(0, 200) });
      }
    }
    if (!out) throw new Error("No AI provider finished the job");
    must(await db.from("facts").insert(out.facts.map((f) => ({ ...f, submission_id, run_id }))));
    must(await db.from("agent_runs").update({ status: "done", model: out.models.join(", ") || ai.model, steps: out.steps, input_tokens: out.inTok, output_tokens: out.outTok, summary: out.summary, finished_at: new Date().toISOString() }).eq("id", run_id));
    const toCheck = out.facts.filter((f) => f.needs_check).length;
    const name = out.facts.find((f) => f.field === "business_name" && f.value)?.value;
    must(await db.from("submissions").update({ status: toCheck ? "needs_check" : "read", business_name: name }).eq("id", submission_id));
    await log("finished", { facts: out.facts.length, to_check: toCheck, steps: out.steps });
    // New facts mean the rules must run again.
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/rules`, { method: "POST", headers: { "content-type": "application/json", "x-run-token": token }, body: JSON.stringify({ submission_id }) });
    if (!r.ok) await log("rules_not_run", { status: r.status });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.from("agent_runs").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", run_id);
    await db.from("submissions").update({ status: "failed" }).eq("id", submission_id);
    await db.from("logbook").insert({ submission_id, actor_type: "agent", actor: "reader", action: "failed", detail: { run_id, error } });
  }
}
