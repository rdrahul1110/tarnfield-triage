import { applyUpdates, assess, type Fact, namesMatch } from "../supabase/functions/rules/engine.ts";
const at = (p: string) => JSON.parse(Deno.readTextFileSync(new URL("../samples/" + p, import.meta.url)));
const rules = at("stand_ins/appetite_rules.json"), key = at("answer_key/answer_key.json").submissions, coastList = at("stand_ins/coast_distance.json").miles_to_hurricane_coast;
const sanctions = at("stand_ins/sanctions_list.json").entries;
const sq = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const coast = (a: string, z: string) => { const k = Object.keys(coastList).find((x) => sq(x).startsWith(sq(a)) && x.endsWith(z)); return k ? coastList[k] : null; };
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
// deno-lint-ignore no-explicit-any
type Any = any;
const g = (field: string, value: unknown, document = "application.pdf"): Fact => ({ grp: "general", item_no: 0, field, value: value === null ? null : String(value), document, needs_check: false });
function facts(k: Any): Fact[] {
  const f = k.facts, out = [g("business_name", k.business), g("owners", f.owners), g("description", f.description), g("business_type", f.business_type), g("start_date", f.start_date), g("cover_wanted", "Commercial property; General liability"), g("total_insured_value", f.application_total), g("alcohol_sold", f.alcohol_on_application.toLowerCase()), g("closing_time", f.closing_on_application), g("claims_report_date", "2026-12-14", "claims_history.pdf"), g("claims_period_start", "2020-01-01", "claims_history.pdf")];
  if (f.alcohol_on_application === "Yes") out.push(g("alcohol_share", f.alcohol_share));
  for (const [n, v] of k.note_facts) out.push(g(n, v, "covering_note.pdf"));
  const m: Any = { addr: "address", city: "city", state: "state", zip: "zip", value: "insured_value", year: "year_built", cons: "construction", spr: "sprinklers" };
  f.locations.forEach((l: Any, i: number) => { for (const q in l) out.push({ ...g(m[q], l[q]), grp: "location", item_no: i + 1 }); });
  f.claims.forEach((c: Any, i: number) => { for (const q in c) out.push({ ...g(q, c[q]), grp: "claim", item_no: i + 1 }); });
  return out;
}
const run = (fs: Fact[], x: Any = {}) => assess({ facts: fs, rules, received_on: "2027-01-04", today: "2027-01-04", sanctions, coast, ...x });
const clean = () => facts(key[0]); // S01, a file that fits
const set = (fs: Fact[], field: string, value: unknown, item = 0) => fs.map((f) => f.field === field && f.item_no === item ? { ...f, value: value === null ? null : String(value) } : f);
const claim = (n: number, date: string, paid: unknown, reserved: unknown = 0): Fact[] => [["date_of_loss", date], ["paid", paid], ["reserved", reserved]].map(([f, v]) => ({ ...g(f as string, v), grp: "claim", item_no: n }));
const noClaims = () => clean().filter((f) => f.grp !== "claim");
const oneBuilding = (v: number) => set(clean().filter((f) => f.grp !== "location" || f.item_no === 1), "insured_value", v, 1).map((f) => f.field === "total_insured_value" ? { ...f, value: String(v) } : f);
const outcome = (a: Any, c: string) => a.checks.find((x: Any) => x.check === c)?.outcome;

const EXPECT: Any = { Fits: "fits", Review: "review", Outside: "outside", "No result yet": "no_result", "Sent to Compliance": "stopped" };
for (const k of key) Deno.test(`${k.id}: ${k.tests}`, () => {
  const a = run(facts(k));
  eq(a.result, EXPECT[k.result], "result"); eq(a.total_points, k.queue_points, "points");
  eq(a.status, k.status.split(",")[0].toLowerCase(), "status"); eq(a.gaps.some((x) => x.kind === "conflict"), k.status.includes("conflict"), "conflict");
});
Deno.test("queue order matches the answer key", () => {
  const r = key.map((k: Any) => ({ id: k.id, pos: k.queue_position, a: run(facts(k)) })).filter((x: Any) => x.a.queue === "ranked").sort((x: Any, y: Any) => y.a.total_points - x.a.total_points || x.a.start_date.localeCompare(y.a.start_date));
  eq(r.map((x: Any) => x.pos), [1, 2, 3, 4, 5, 6], "order");
});
Deno.test("value limits: exactly on the line is still inside", () => {
  eq(outcome(run(oneBuilding(10_000_000)), "Largest building"), "fits", "$10M"); eq(outcome(run(oneBuilding(10_000_001)), "Largest building"), "review", "$10M+1");
  eq(outcome(run(oneBuilding(20_000_000)), "Largest building"), "review", "$20M"); eq(outcome(run(oneBuilding(20_000_001)), "Largest building"), "outside", "$20M+1");
  eq(outcome(run(oneBuilding(25_000_000)), "Total value"), "fits", "$25M"); eq(outcome(run(oneBuilding(50_000_001)), "Total value"), "outside", "$50M+1");
});
Deno.test("a claim exactly 5 years old counts, one day older does not", () => {
  eq(run([...noClaims(), ...claim(1, "2022-01-04", 5)]).figures.claims_count, 1, "5 years"); eq(run([...noClaims(), ...claim(1, "2022-01-03", 5)]).figures.claims_count, 0, "older");
});
Deno.test("claims: 2 fits, 3 review, 5 outside, open claims include the reserve", () => {
  const n = (c: number) => outcome(run([...noClaims(), ...Array.from({ length: c }, (_, i) => claim(i + 1, "2025-01-01", 1)).flat()]), "Number of claims");
  eq([n(0), n(2), n(3), n(4), n(5)], ["fits", "fits", "review", "review", "outside"], "counts");
  eq(outcome(run([...noClaims(), ...claim(1, "2025-01-01", 60000, 50000)]), "Cost of claims"), "review", "60K paid + 50K reserved");
});
Deno.test("missing never means fine", () => {
  eq(run(set(clean(), "insured_value", null, 1)).result, "no_result", "missing value"); eq(run(set(clean(), "alcohol_sold", null)).result, "no_result", "alcohol unknown");
  eq(run(set(clean(), "year_built", null, 1)).status, "incomplete", "missing year"); eq(run([]).status, "incomplete", "empty file"); eq(run([]).result, "no_result", "empty file result");
  eq(run(clean(), { coast: () => null }).result, "no_result", "coast unknown"); eq(run(clean(), { coast: () => null }).status, "incomplete", "coast unknown is missing"); eq(run([...noClaims(), ...claim(1, "2025-01-01", null, null)]).status, "incomplete", "claim without amount");
  eq(run(set(clean(), "claims_report_date", null)).status, "incomplete", "undated claims history"); eq(run(set(clean(), "claims_report_date", "2026-10-05")).status, "incomplete", "91 days old"); eq(run(set(clean(), "claims_report_date", "2026-10-06")).status, "complete", "90 days old");
});
Deno.test("a known problem still shows when something is missing", () => { const f = set(set(clean(), "insured_value", null, 1), "insured_value", 21_000_000, 2); eq(run(f).result, "outside", "result"); eq(run(f).status, "incomplete", "status"); });
Deno.test("business types: unknown goes to a person, riskier one counts", () => {
  eq(run(set(clean(), "business_type", "zoo")).result, "review", "unlisted"); eq(run([...clean(), g("business_type", "nightclub", "covering_note.pdf")]).result, "outside", "two types");
});
Deno.test("one location in a state not covered makes the file outside", () => eq(run(set(clean(), "state", "CA", 2)).result, "outside", "CA"));
Deno.test("the coast alone never makes a file outside", () => eq(run(clean(), { coast: () => 0 }).result, "review", "0 miles"));
Deno.test("new business with a short claims history is review, not incomplete", () => { const a = run(set(clean(), "claims_period_start", "2024-01-01")); eq([a.result, a.status], ["review", "complete"], "short history"); });
Deno.test("liability only: building values are not asked for", () => { const a = run(set(set(clean(), "cover_wanted", "General liability"), "insured_value", null, 1)); eq([a.result, a.status], ["fits", "complete"], "liability only"); });
Deno.test("alcohol: 25% fits, 26% review, 51% outside", () => { const s = (v: number) => outcome(run([...set(clean(), "alcohol_sold", "yes"), g("alcohol_share", v)]), "Alcohol"); eq([s(.25), s(.26), s(.51)], ["fits", "review", "outside"], "share"); });
Deno.test("sanctions names: order, initials and small slips match, different people do not", () => {
  const n = (x: string) => namesMatch("VELMARSH, Dorian", x);
  eq([n("Dorian A. Velmarsh"), n("Velmarsh Dorian"), n("Dorian Velmarch"), n("Dorian Smith"), n("Kate Velmarsh")], [true, true, true, false, false], "names");
});
Deno.test("same closing time written two ways is not a conflict", () => eq(run([...set(clean(), "closing_time", "18:00:00"), g("closing_time", "6 pm", "covering_note.pdf")]).gaps.length, 0, "gaps"));
Deno.test("same facts always give the same answer", () => eq(run(clean()), run(clean()), "repeat"));
Deno.test("a schedule in thousands is spotted, and its real size is used", () => {
  const f = set(set(set(clean(), "insured_value", 15000, 1), "insured_value", 2000, 2), "insured_value", 1000, 3).map((x) => x.field === "total_insured_value" ? { ...x, value: "18000000" } : x);
  const a = run(f); eq(outcome(a, "Largest building"), "review", "a $15M building must not pass as $15,000"); eq(a.figures.total_value, 18_000_000, "total"); eq(a.gaps[0].item, "Building values", "asks");
});
Deno.test("a value too low to be real never passes", () => { const a = run(set(clean(), "insured_value", 8500, 1).filter((x) => x.field !== "total_insured_value")); eq([a.result, a.status], ["no_result", "incomplete"], "low value"); });
Deno.test("volume: a month of 1,200 files", () => {
  const t0 = performance.now(), out = Array.from({ length: 1200 }, (_, i) => run(facts(key[i % key.length]).map((f) => f.field === "start_date" ? { ...f, value: `2027-0${1 + i % 9}-1${i % 10}` } : f)));
  const ranked = out.filter((a) => a.queue === "ranked").sort((x, y) => y.total_points! - x.total_points!); const ms = Math.round(performance.now() - t0);
  eq(out.length, 1200, "all done"); eq(ranked[0].total_points! >= ranked.at(-1)!.total_points!, true, "sorted"); console.log(`1,200 files judged and ranked in ${ms} ms`);
});
Deno.test("confirmed answers change the result, and the original facts are untouched", () => {
  const s6 = facts(key[5]), before = JSON.stringify(s6), u = (field: string, value: string) => ({ grp: "general", item_no: 0, field, value, source: "broker_reply_1.txt" });
  const mid = run(applyUpdates(s6, [u("alcohol_sold", "yes"), u("closing_time", "2 am")])); eq([mid.status, mid.gaps.map((g) => g.item)], ["incomplete", ["Alcohol share of sales"]], "half answered");
  const low = run(applyUpdates(s6, [u("alcohol_sold", "yes"), u("closing_time", "2 am"), u("alcohol_share", "0.2")])); eq([low.result, low.status], ["review", "complete"], "20%");
  const high = run(applyUpdates(s6, [u("alcohol_sold", "yes"), u("closing_time", "2 am"), u("alcohol_share", "0.6")])); eq(high.result, "outside", "60%"); eq(JSON.stringify(s6), before, "originals");
});
Deno.test("a building the broker removes is left out of the sums", () => { const a = run(applyUpdates(facts(key[2]), [{ grp: "location", item_no: 5, field: "removed", value: "yes", source: "r" }])); eq([a.figures.total_value, a.result, a.gaps.length], [24_000_000, "fits", 0], "without Asheville"); });
Deno.test("a cleared sanctions match is skipped, but only for that exact person", () => {
  const s07 = facts(key.find((k: Any) => k.id === "S07")), [hit] = run(s07).sanctions_hits;
  eq(run(s07, { cleared: [hit] }).result === "stopped", false, "cleared"); eq(run(s07, { cleared: [{ ...hit, given: "Someone Else" }] }).result, "stopped", "another person");
});
