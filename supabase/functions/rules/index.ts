// Runs the fixed rules on the latest facts and saves the answer. Earlier answers are kept.
import { allowed, db, must, reply } from "../_shared/setup.ts";
import { applyUpdates, assess, ENGINE_VERSION, type Fact, type Update } from "./engine.ts";

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

Deno.serve(async (req) => {
  if (!(await allowed(req))) return reply({ error: "Not allowed" }, 401);
  const { submission_id } = await req.json().catch(() => ({}));
  try {
    const sub = must(await db.from("submissions").select("id, received_on").eq("id", String(submission_id)).maybeSingle());
    if (!sub) return reply({ error: "No such submission" }, 404);
    const run = must(await db.from("agent_runs").select("id").eq("submission_id", sub.id).eq("agent", "reader").eq("status", "done").order("started_at", { ascending: false }).limit(1).maybeSingle());
    if (!run) return reply({ error: "This submission has not been read yet" }, 409);
    // deno-lint-ignore no-explicit-any
    const rows = must(await db.from("facts").select("grp, item_no, field, value, needs_check, documents(file_name)").eq("run_id", run.id)) as any[];
    const read: Fact[] = rows.map((f) => ({ ...f, document: f.documents?.file_name ?? "" }));
    const updates = must(await db.from("fact_updates").select("grp, item_no, field, value, source").eq("submission_id", sub.id).eq("status", "confirmed").order("decided_at").order("id")) as Update[];
    const facts = applyUpdates(read, updates);
    const set = must(await db.from("rule_sets").select("version, rules").eq("active", true).single())!;
    const sanctions = must(await db.from("sanctions_list").select("name"))!;
    // Matches Compliance has cleared, unless it blocked the file afterwards.
    const reviews = must(await db.from("compliance_reviews").select("outcome, matches").eq("submission_id", sub.id).order("created_at"))!;
    const cleared = reviews.slice(reviews.findLastIndex((r) => r.outcome === "blocked") + 1).flatMap((r) => r.matches);
    const coast = new Map(must(await db.from("coast_distance").select("address, zip, miles"))!.map((c) => [squash(c.address + c.zip), Number(c.miles)]));
    const setting = must(await db.from("app_settings").select("value").eq("name", "demo_date").maybeSingle());
    const today = setting?.value ?? new Date().toISOString().slice(0, 10);
    const a = assess({ facts, rules: set.rules, received_on: sub.received_on, today, sanctions, cleared, coast: (address, zip) => coast.get(squash(address + zip)) ?? null });
    const saved = must(await db.from("assessments").insert({ ...a, submission_id: sub.id, run_id: run.id, rule_version: set.version, engine_version: ENGINE_VERSION, assessed_as_of: today }).select("id").single())!;
    must(await db.from("logbook").insert({ submission_id: sub.id, actor_type: "rule", actor: ENGINE_VERSION, action: "assessed", detail: { assessment_id: saved.id, rule_version: set.version, status: a.status, result: a.result, total_points: a.total_points, reasons: a.checks.filter((c) => c.outcome !== "fits").map((c) => c.reason) } }));
    return reply({ id: saved.id, status: a.status, result: a.result, points: a.total_points });
  } catch (e) { return reply({ error: e instanceof Error ? e.message : String(e) }, 500); }
});
