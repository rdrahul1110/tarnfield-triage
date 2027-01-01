// Runs the Risk agent on a judged file and saves the page it writes. Earlier pages are kept.
import { aiChoices, allowed, db, must, reply } from "../_shared/setup.ts";
import { type Any, type Log, withBackup } from "../_shared/agent_loop.ts";
import { applyUpdates, type Fact, type Update } from "../rules/engine.ts";
import { type Input, PROMPT_VERSION, runRisk, SYSTEM, TOOLS } from "./agent.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  if (!(await allowed(req))) return reply({ error: "Not allowed" }, 401);
  const b: Any = await req.json().catch(() => ({})), id = String(b.submission_id ?? "");
  try {
    const a = must(await db.from("current_queue").select("*").eq("submission_id", id).maybeSingle());
    if (!a) return reply({ error: "The rules have not judged this file yet" }, 404);
    if (a.result === "stopped") return reply({ error: "This file is with Compliance, so no summary is written" }, 409);
    if (a.status === "incomplete" && a.result !== "outside") return reply({ error: "This file is not complete yet", missing: a.gaps }, 409);
    const run = must(await db.from("agent_runs").insert({ submission_id: id, agent: "risk", model: "not chosen yet", prompt_version: PROMPT_VERSION }).select("id").single())!;
    EdgeRuntime.waitUntil(work(id, a, run.id));
    return reply({ run_id: run.id }, 202);
  } catch (e) { return reply({ error: e instanceof Error ? e.message : String(e) }, 500); }
});

async function work(id: string, a: Any, run_id: string) {
  const log: Log = async (action, detail) => { must(await db.from("logbook").insert({ submission_id: id, actor_type: "agent", actor: "risk", action, detail: { run_id, ...detail } })); };
  try {
    const rows = must(await db.from("documents").select("*").eq("submission_id", id).order("file_name"))!;
    const docs = await Promise.all(rows.map(async (d) => { const f = await db.storage.from("submissions").download(d.storage_path); if (f.error) throw new Error(f.error.message); return { ...d, bytes: new Uint8Array(await f.data.arrayBuffer()) }; }));
    for (const r of must(await db.from("broker_replies").select("id, number, body").eq("submission_id", id).order("number"))!) docs.push({ id: r.id, file_name: `broker_reply_${r.number}.txt`, mime_type: "text/plain", bytes: new TextEncoder().encode(r.body) });
    const read = (must(await db.from("facts").select("grp, item_no, field, value, needs_check, documents(file_name)").eq("run_id", a.run_id)) as Any[]).map((f) => ({ ...f, document: f.documents?.file_name ?? "" })) as Fact[];
    const updates = must(await db.from("fact_updates").select("grp, item_no, field, value, source").eq("submission_id", id).eq("status", "confirmed").order("decided_at").order("id")) as Update[];
    const facts = applyUpdates(read, updates).sort((x, y) => x.grp.localeCompare(y.grp) || x.item_no - y.item_no), lines = new Map<string, string[]>();
    for (const f of facts) { const k = f.grp === "general" ? `general (${f.document})` : `${f.grp} ${f.item_no}`; lines.set(k, [...(lines.get(k) ?? []), `${f.field}=${f.value ?? "missing"}`]); }
    const types = [...new Set(facts.filter((f) => f.field === "business_type" && f.value).map((f) => f.value!.toLowerCase()))];
    // Today this is a lookup by business type. With a long manual, a search could replace it here without changing anything else.
    const notes = must(await db.from("guidance_notes").select("business_type, points, version").in("business_type", [...types, "any"]))!;
    const input: Input = {
      docs, business: a.business_name, result: a.result, checks: a.checks, gaps: a.gaps, unconfirmed: a.facts_to_confirm,
      facts: [...lines].map(([k, v]) => `${k}: ${v.join("; ")}`).join("\n"), guidance: notes.flatMap((n: Any) => n.points.map((p: string) => `- ${p}`)).join("\n") || "- No note for this type. Say so as an unknown.",
    };
    const { out, model } = await withBackup(aiChoices(SYSTEM, TOOLS), log, async (model) => {
      must(await db.from("agent_runs").update({ model }).eq("id", run_id)); await log("started", { model, prompt: PROMPT_VERSION, guidance: notes.map((n: Any) => `${n.business_type} v${n.version}`) });
    }, (ai) => runRisk(input, ai.llm, log));
    const s = out.summary;
    const saved = must(await db.from("risk_summaries").insert({ submission_id: id, run_id, assessment_id: a.id, business: s.business, strengths: s.strengths, worries: s.worries, unknowns: s.unknowns, recommendation: s.recommendation, reason: s.reason, questions: s.questions, guidance_used: notes.map((n: Any) => ({ type: n.business_type, version: n.version })) }).select("id").single())!;
    must(await db.from("agent_runs").update({ status: "done", model: out.models.join(", ") || model, steps: out.steps, input_tokens: out.inTok, output_tokens: out.outTok, finished_at: new Date().toISOString() }).eq("id", run_id));
    await log("recommended", { summary_id: saved.id, assessment_id: a.id, recommendation: s.recommendation, reason: s.reason });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.from("agent_runs").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", run_id);
    await log("failed", { error });
  }
}
