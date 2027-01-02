// Bugs an outside review found on 3 January 2027. Every test here failed on the old code except 8, where the rules were right and the decision step was not (see tests/database).
import { appearsIn, badFormat, quoteFound } from "../supabase/functions/_shared/documents.ts";
import { runReader } from "../supabase/functions/reader/agent.ts";
import { leftOut, runChecker } from "../supabase/functions/checker/agent.ts";
import { factProblems } from "../supabase/functions/_shared/facts.ts";
import { assess, type Fact } from "../supabase/functions/rules/engine.ts";

const rules = JSON.parse(Deno.readTextFileSync(new URL("../samples/stand_ins/appetite_rules.json", import.meta.url)));
const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const fact = (field: string, value: string | null, document = "application.pdf", grp = "general", item_no = 0): Fact => ({ grp, item_no, field, value, document, needs_check: false });
type V = Record<string, string | null>;
function shop(general: V = {}, place: V = {}, claims: V[] = [], extra: Fact[] = []): Fact[] {
  const g: V = { business_name: "A Shop LLC", owners: "Jane Roe", description: "shop", business_type: "shop", start_date: "2027-03-01", cover_wanted: "Commercial property and general liability", total_insured_value: "2000000", alcohol_sold: "no", closing_time: "6:00 pm", claims_report_date: "2026-12-18", claims_period_start: "2020-01-01", ...general };
  const l: V = { address: "1 Main St", city: "Akron", state: "OH", zip: "44308", insured_value: "2000000", year_built: "2004", construction: "Masonry", sprinklers: "Yes", ...place };
  return [...Object.entries(g).map(([k, v]) => fact(k, v)), ...Object.entries(l).map(([k, v]) => fact(k, v, "schedule.xlsx", "location", 1)), ...claims.flatMap((c, i) => Object.entries(c).map(([k, v]) => fact(k, v, "loss_run.pdf", "claim", i + 1))), ...extra];
}
const judge = (facts: Fact[], listed: string[] = []) => assess({ facts, rules, received_on: "2027-01-04", today: "2027-01-04", sanctions: listed.map((name) => ({ name })), coast: () => 200 });
const call = (name: string, args: unknown) => ({ functionCall: { name, args } });
// deno-lint-ignore no-explicit-any
const script = (turns: any[][], seen: string[] = []) => { let i = 0; return (c: any) => { seen.push(JSON.stringify(c.at(-1))); return Promise.resolve({ content: { role: "model", parts: turns[Math.min(i++, turns.length - 1)] }, inTok: 1, outTok: 1 }); }; };
const text = (name: string, t: string) => ({ id: name, file_name: name, mime_type: "text/plain", bytes: new TextEncoder().encode(t) });
const quiet = () => Promise.resolve();

Deno.test("1. values are checked unless the cover is clearly liability only", () => {
  for (const c of ["Building and contents", "Full package", "Property", "Building; general liability"]) ok(judge(shop({ cover_wanted: c, total_insured_value: "60000000" }, { insured_value: "60000000" })).result === "outside", c);
  for (const c of ["General liability only", "general liability", "GL only", "Commercial general liability cover"]) ok(judge(shop({ cover_wanted: c, total_insured_value: null }, { insured_value: null })).status === "complete", c);
});
Deno.test("2. a quote with a different amount is refused", () => {
  ok(!quoteFound("Value $2.50M", "Value $25.0M") && !quoteFound("1.50%", "Share 15.0%"), "moved dot");
  ok(quoteFound("Total value $25.0M, sprinklered", "Total  value\n$25.0M | sprinklered") && quoteFound("$9,900,000", "insured value $9,900,000.") && quoteFound("02/22/2027", "Start 02/22/2027"), "spacing and line breaks are fine");
});
Deno.test("3. the Reader can never finish without reading", async () => {
  let said = ""; try { await runReader([text("note.txt", "hello")], script([[call("finish", { summary: "done" })]]), quiet); } catch (e) { said = String(e); }
  ok(said.includes("Could not finish"), `got: ${said || "accepted"}`);
});
Deno.test("4. a claim amount that is missing or unreadable is never $0", async () => {
  for (const c of [{ date_of_loss: "2026-02-01", paid: null, reserved: "0", status: "Closed" }, { date_of_loss: "2026-02-01", paid: "1000", reserved: null, status: "Open" }, { date_of_loss: "2026-02-01", paid: "$600k", reserved: "0", status: "Closed" }]) { const a = judge(shop({}, {}, [c])); ok(a.result === "no_result" && a.status === "incomplete", JSON.stringify(c) + a.result); }
  ok(judge(shop({}, {}, [{ date_of_loss: "2026-02-01", paid: "1000", reserved: null, status: "Closed" }])).result === "fits", "a closed claim needs no reserve");
  const t = "Loss run. 02/01/2026 | Property | Fire | $600k | $0 | Closed", seen: string[] = [], row = { document: "loss_run.txt", page: 1, confidence: 1, date_of_loss: "2026-02-01", line: "Property", description: "Fire", reserved: "0", status: "Closed" };
  await runReader([text("loss_run.txt", t)], script([[call("read_document", { file_name: "loss_run.txt" })], [call("save_claims", { claims: [{ ...row, paid: "$600k" }] })], [call("finish", { summary: "x" })]], seen), quiet).catch(() => {});
  ok(seen[2].includes("claims were not saved"), "a list with a refused value is not saved: " + seen[2].slice(0, 400));
});
Deno.test("5. a sanctions match survives a comma", () => {
  for (const o of ["Smith, John", "Smith, John; Kate Lowell", "SMITH, John A.", "Kate Lowell and Smith, John", "John Smith, Kate Lowell"]) ok(judge(shop({ owners: o }), ["John Smith"]).result === "stopped", o);
  for (const o of ["John Brown, Mary Smith", "Kate Lowell, Jane Roe"]) ok(judge(shop({ owners: o }), ["John Smith"]).result === "fits", o);
});
Deno.test("7. a date in words must have the right year and day, and must exist", () => {
  ok(!appearsIn("date_of_loss", "2016-03-01", "Fire on March 1, 2026") && appearsIn("date_of_loss", "2026-03-01", "Fire on March 1, 2026") && appearsIn("date_of_loss", "2026-03-01", "on 1 March 2026"), "year");
  ok(!appearsIn("start_date", "2027-03-01", "from March 15"), "day"); ok(appearsIn("start_date", "2027-01-07", "start January 7"), "no year given");
  ok(badFormat("start_date", "2027-02-31") && !badFormat("start_date", "2028-02-29"), "real dates only");
});
Deno.test("8. a disagreement is marked, so nobody can quote before it is settled", () => ok(judge(shop({}, {}, [], [fact("closing_time", "2:00 am", "cover.pdf")])).gaps.some((g) => g.kind === "conflict"), "conflict"));
Deno.test("9. a value from another row is not accepted as proof", async () => {
  const t = "Row 1: 1 Main St | Akron | OH | 44308 | 9000000 | 2004 | Masonry | Yes\nRow 2: 5 Oak Ave | Canton | OH | 44702 | 1000000 | 1990 | Wood frame | No";
  const r1 = { document: "schedule.txt", page: 1, confidence: 1, address: "1 Main St", city: "Akron", state: "OH", zip: "44308", insured_value: "9000000", year_built: "2004", construction: "Masonry", sprinklers: "Yes" }, seen: string[] = [];
  await runReader([text("schedule.txt", t)], script([[call("read_document", { file_name: "schedule.txt" })], [call("save_locations", { locations: [{ ...r1, insured_value: "1000000" }] })], [call("save_locations", { locations: [r1] })], [call("finish", { summary: "x" })]], seen), quiet).catch(() => {});
  ok(seen[2].includes("insured_value") && seen[2].includes("same row"), "wrong row noticed: " + seen[2].slice(0, 300)); ok(!seen[3].includes("same row"), "right row accepted: " + seen[3].slice(0, 300));
});
Deno.test("10. a claims report from the future, or with no start, is a gap", () => {
  ok(judge(shop({ claims_report_date: "2028-01-01" })).status === "incomplete", "future"); ok(judge(shop({ claims_period_start: null })).status === "incomplete", "no start");
});
Deno.test("12 and 16. corrections are checked like any other fact", () => {
  const facts = shop();
  ok(factProblems({ grp: "location", item_no: 99, field: "insured_value", value: "4000000" }, facts), "no building 99"); ok(factProblems({ grp: "general", item_no: 0, field: "alcohol_share", value: "30 percent" }, facts), "bad format"); ok(factProblems({ grp: "general", item_no: 0, field: "colour", value: "red" }, facts), "unknown field");
  const c = { grp: "general", item_no: 0, field: "alcohol_share", value: "30%" }; ok(!factProblems(c, facts) && c.value === "0.3", "30% becomes 0.3");
  ok(!factProblems({ grp: "location", item_no: 1, field: "insured_value", value: "$4,000,000" }, facts), "money with signs");
  const a = judge(shop({ alcohol_share: "thirty" })); ok(a.status === "incomplete", "an unreadable number is a gap, not zero");
});
Deno.test("12. the Checker cannot change a building that is not there", async () => {
  const seen: string[] = [], u = (item_no: number) => call("save_reading", { answers: [{ question: "Q1", state: "answered", answer: "It is $4,000,000", quote: "The value is $4,000,000", updates: [{ grp: "location", item_no, field: "insured_value", value: "4000000", quote: "The value is $4,000,000" }] }] });
  await runChecker({ job: "reply", docs: [], business: "A", facts: "location 1: insured_value=missing", items: ["location 1"], open: [{ id: "q", question: "What is the value?", topic: "Building insured value" }], reply: "The value is $4,000,000" }, script([[u(99)], [u(1)], [call("finish", { summary: "x" })]], seen), quiet);
  ok(seen[1].includes("There is no location 99"), seen[1].slice(0, 300));
});
Deno.test("15. a question cut from an email is noticed", () => {
  const q = [{ id: "a", question: "What is the value?" }, { id: "b", question: "Who owns it?" }];
  ok(leftOut("Hi,\n\n1. What is the\nvalue?\n\nThanks", q).map((x) => x.id).join() === "b", "b was cut"); ok(!leftOut("1. What is the value?\n2. Who owns it?", q).length, "none cut");
});
Deno.test("finish ends the job, so nothing sent after it can change the result", async () => {
  const seen: string[] = []; const { runLoop } = await import("../supabase/functions/_shared/agent_loop.ts");
  await runLoop(script([[call("finish", {}), call("save", {})]]), "go", (n) => { seen.push(n); return Promise.resolve({ out: {}, done: n === "finish" }); }, 3);
  ok(seen.join() === "finish", seen.join());
});
