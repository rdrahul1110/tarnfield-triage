// Runs the fixed rules on the latest facts and saves the answer. Earlier answers are kept.
import { allowed, callRules, db, must, reply } from "../_shared/setup.ts";
import { applyUpdates, assess, building, ENGINE_VERSION, type Fact, type Other, type Update } from "./engine.ts";

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// The latest facts of every other submission, kept short: who they are and where their buildings are.
async function otherFiles(id: string): Promise<(Other & { knows: boolean })[]> {
  // deno-lint-ignore no-explicit-any
  const list = must(await db.from("current_queue").select("submission_id, run_id, gaps").neq("submission_id", id)) as any[];
  if (!list.length) return [];
  // deno-lint-ignore no-explicit-any
  const rows: any[] = [];
  for (let at = 0; ; at += 1000) {
    const page = must(await db.from("facts").select("run_id, item_no, field, value").in("run_id", list.map((x) => x.run_id)).in("field", ["business_name", "owners", "broker_company", "address", "zip"]).not("value", "is", null).order("id").range(at, at + 999))!;
    rows.push(...page); if (page.length < 1000) break;
  }
  return list.map((x) => {
    const mine = rows.filter((r) => r.run_id === x.run_id), one = (f: string) => mine.find((r) => r.field === f)?.value ?? null;
    return { id: x.submission_id, name: one("business_name"), owners: one("owners"), broker: one("broker_company"), knows: JSON.stringify(x.gaps).includes(`${id} `) || JSON.stringify(x.gaps).includes(`${id}.`),
      addresses: mine.filter((r) => r.field === "address").map((r) => building(r.value, mine.find((z) => z.field === "zip" && z.item_no === r.item_no)?.value ?? null)) };
  });
}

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
    const others = await otherFiles(sub.id);
    const a = assess({ facts, rules: set.rules, received_on: sub.received_on, today, sanctions, cleared, others, coast: (address, zip) => coast.get(squash(address + zip)) ?? null });
    const saved = must(await db.from("assessments").insert({ ...a, submission_id: sub.id, run_id: run.id, rule_version: set.version, engine_version: ENGINE_VERSION, assessed_as_of: today }).select("id").single())!;
    must(await db.from("logbook").insert({ submission_id: sub.id, actor_type: "rule", actor: ENGINE_VERSION, action: "assessed", detail: { assessment_id: saved.id, rule_version: set.version, status: a.status, result: a.result, total_points: a.total_points, reasons: a.checks.filter((c) => c.outcome !== "fits").map((c) => c.reason) } }));
    // The earlier file was judged before this one came in, so judge it again. It stops there, because that file then has the warning too.
    for (const o of others) if (a.gaps.some((g) => g.item === "Same business sent twice" && new RegExp(`\\b${o.id}\\b`).test(g.detail)) && !o.knows) await callRules(o.id);
    return reply({ id: saved.id, status: a.status, result: a.result, points: a.total_points });
  } catch (e) { return reply({ error: e instanceof Error ? e.message : String(e) }, 500); }
});
