// Tests the code around the AI with a scripted stand-in model. No API key needed.
import { runReader } from "../supabase/functions/reader/agent.ts";
import { appearsIn, openDoc } from "../supabase/functions/reader/documents.ts";
const dir = new URL("../samples/submissions/", import.meta.url).pathname;
const load = (s: string) => [...Deno.readDirSync(dir + s)].map((f) => ({ id: f.name, file_name: f.name, mime_type: f.name.endsWith("pdf") ? "application/pdf" : "xlsx", bytes: Deno.readFileSync(`${dir}${s}/${f.name}`) }));
const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };

Deno.test("values are found in the right formats", async () => {
  const s4 = await openDoc(load("S04").find((d) => d.file_name.endsWith("xlsx"))!);
  ok(appearsIn("insured_value", "7100000", s4.text), "$7.1M"); ok(!appearsIn("insured_value", "7200000", s4.text), "wrong value rejected");
  const n3 = await openDoc(load("S03").find((d) => d.file_name === "covering_note.pdf")!);
  ok(appearsIn("total_insured_value", "24000000", n3.text), "$24.0M in note");
  const n8 = await openDoc(load("S08").find((d) => d.file_name === "covering_note.pdf")!);
  ok(appearsIn("start_date", "2027-01-07", n8.text), "January 7");
  const a5 = await openDoc(load("S05").find((d) => d.file_name === "application.pdf")!); ok(a5.scanned, "scan detected");
  const s2 = await openDoc(load("S02").find((d) => d.file_name.endsWith("xlsx"))!); ok(s2.text.includes("(blank)") && s2.text.includes("TBC"), "gaps visible"); console.log(s2.text);
});
Deno.test("agent loop: refuses early finish, flags an invented value", async () => {
  const call = (name: string, args: unknown) => ({ functionCall: { name, args } });
  const seen: string[] = [];
  const f = (field: string, value: string | null, quote: string | null) => ({ field, value, quote, document: "application.pdf", page: 1, confidence: .95 });
  const script = [
    [call("finish", { summary: "done" })],
    load("S01").map((d) => call("read_document", { file_name: d.file_name })),
    [call("save_general_facts", { facts: [f("business_name","Maple & Rye Bakery Group LLC","Maple & Rye Bakery Group LLC"), f("total_insured_value","9900000","Total insured value $9,900,000"), f("owners","Helen Marsh, Tomas Okafor","Helen Marsh, Tomas Okafor"), f("description","Retail bakeries","Retail bakeries with on-site baking"), f("business_type","bakery","Retail bakeries"), f("start_date","2027-03-01","Requested start date 03/01/2027"), f("cover_wanted","Commercial property; General liability","Commercial property; General liability"), f("alcohol_sold","no","Is alcohol sold? No"), f("closing_time","6:00 pm","Latest closing time 6:00 pm"), f("broker_name","Priya Nolan","Priya Nolan"), f("broker_company","Lakeside Commercial Brokers","Lakeside Commercial Brokers")] }), call("save_locations", { locations: [{ document: "schedule_of_locations.xlsx", page: 1, confidence: 1, address: "118 Orchard St", city: "Lancaster", state: "PA", zip: "17602", insured_value: "2400000", year_built: "2004", construction: "Masonry", sprinklers: "Yes" }] }), call("save_claims", { claims: [] })],
    [call("finish", { summary: "done" })],
  ];
  let i = 0;
  const r = await runReader(load("S01"), () => Promise.resolve({ content: { role: "model", parts: script[i++] }, inTok: 1, outTok: 1 }), (a) => { seen.push(a); return Promise.resolve(); });
  ok(seen.includes("finish_refused"), "early finish refused");
  const bad = r.facts.filter((x) => x.needs_check).map((x) => x.field);
  ok(JSON.stringify(bad) === '["total_insured_value"]', "only the invented total is flagged: " + bad);
});
