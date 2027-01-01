import { aiChoices, allowed, callRules, db, must, reply } from "../_shared/setup.ts";
import { withBackup } from "../_shared/agent_loop.ts";
import { PROMPT_VERSION, runReader, SYSTEM, TOOLS } from "./agent.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  if (!(await allowed(req))) return reply({ error: "Not allowed" }, 401);
  const { submission_id } = await req.json().catch(() => ({}));
  const sub = await db.from("submissions").select("id").eq("id", String(submission_id)).maybeSingle();
  if (!sub.data) return reply({ error: "No such submission" }, 404);
  const run = must(await db.from("agent_runs").insert({ submission_id, agent: "reader", model: "not chosen yet", prompt_version: PROMPT_VERSION }).select("id").single())!;
  EdgeRuntime.waitUntil(work(submission_id, run.id, req.headers.get("x-run-token")!));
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
    const { out, model } = await withBackup(aiChoices(SYSTEM, TOOLS), log, async (model) => {
      must(await db.from("agent_runs").update({ model }).eq("id", run_id));
      await log("started", { model, prompt: PROMPT_VERSION });
    }, (ai) => runReader(docs, ai.llm, log));
    must(await db.from("facts").insert(out.facts.map((f) => ({ ...f, submission_id, run_id }))));
    must(await db.from("agent_runs").update({ status: "done", model: out.models.join(", ") || model, steps: out.steps, input_tokens: out.inTok, output_tokens: out.outTok, summary: out.summary, finished_at: new Date().toISOString() }).eq("id", run_id));
    const toCheck = out.facts.filter((f) => f.needs_check).length;
    const name = out.facts.find((f) => f.field === "business_name" && f.value)?.value;
    must(await db.from("submissions").update({ status: toCheck ? "needs_check" : "read", business_name: name }).eq("id", submission_id));
    await log("finished", { facts: out.facts.length, to_check: toCheck, steps: out.steps });
    // New facts mean the rules must run again.
    const r = await callRules(token, submission_id);
    if (!r.ok) await log("rules_not_run", { status: r.status });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.from("agent_runs").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", run_id);
    await db.from("submissions").update({ status: "failed" }).eq("id", submission_id);
    await db.from("logbook").insert({ submission_id, actor_type: "agent", actor: "reader", action: "failed", detail: { run_id, error } });
  }
}
