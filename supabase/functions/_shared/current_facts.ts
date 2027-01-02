// The facts as they stand now: what the Reader found, plus every correction a person has confirmed.
// The rules, the Checker and the Risk agent all use this, so they can never work from different versions.
import { db, must } from "./setup.ts";
import { applyUpdates, type Fact, type Update } from "../rules/engine.ts";

export async function currentFacts(submission_id: string, run_id: string): Promise<Fact[]> {
  // deno-lint-ignore no-explicit-any
  const rows = must(await db.from("facts").select("grp, item_no, field, value, needs_check, documents(file_name)").eq("run_id", run_id)) as any[];
  const updates = must(await db.from("fact_updates").select("grp, item_no, field, value, source").eq("submission_id", submission_id).eq("status", "confirmed").order("decided_at").order("id")) as Update[];
  return applyUpdates(rows.map((f) => ({ ...f, document: f.documents?.file_name ?? "" })), updates).sort((x, y) => x.grp.localeCompare(y.grp) || x.item_no - y.item_no);
}
