// Tests the code around the AI with a scripted stand-in model. No API key needed.
import { runReader } from "../supabase/functions/reader/agent.ts";
import { appearsIn, openDoc } from "../supabase/functions/_shared/documents.ts";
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
    [call("save_general_facts", { facts: [f("business_name","Maple & Rye Bakery Group LLC","Maple & Rye Bakery Group LLC"), f("total_insured_value","9900000","Total insured value $9,900,000"), f("owners","Helen Marsh, Tomas Okafor","Helen Marsh, Tomas Okafor"), f("description","Retail bakeries","Retail bakeries with on-site baking"), f("business_type","bakery","Retail bakeries"), f("start_date","2027-03-01","Requested start date 03/01/2027"), f("cover_wanted","Commercial property; General liability","Commercial property; General liability"), f("alcohol_sold","no","Is alcohol sold? No"), f("closing_time","6:00 pm","Latest closing time 6:00 pm"), f("broker_name","Priya Nolan","Priya Nolan"), f("broker_company","Lakeside Commercial Brokers","Lakeside Commercial Brokers"), { ...f("claims_report_date","2026-12-14","Report date: 12/14/2026"), document: "claims_history.pdf" }, { ...f("claims_period_start","2020-01-01","Period covered: 01/01/2020"), document: "claims_history.pdf" }, { ...f("business_name","Maple & Rye Bakery Group LLC","Insured: Maple & Rye Bakery Group LLC"), document: "claims_history.pdf" }, { ...f("closing_time", null, null), document: "covering_note.pdf" }] }), call("save_locations", { locations: [{ document: "schedule_of_locations.xlsx", page: 1, confidence: 1, address: "118 Orchard St", city: "Lancaster", state: "PA", zip: "17602", insured_value: "2400000", year_built: "2004", construction: "Masonry", sprinklers: "Yes" }] }), call("save_claims", { claims: [{ document: "claims_history.pdf", page: 1, confidence: .9, date_of_loss: null, line: null, description: "No claims reported in this period.", paid: null, reserved: null, status: null }] })],
    [call("finish", { summary: "done" })],
  ];
  let i = 0;
  const r = await runReader(load("S01"), () => Promise.resolve({ content: { role: "model", parts: script[i++] }, inTok: 1, outTok: 1 }), (a) => { seen.push(a); return Promise.resolve(); });
  ok(seen.includes("finish_refused"), "early finish refused");
  ok(!r.facts.some((x) => x.grp === "claim"), "a 'no claims' line is not saved as a claim");
  ok(r.facts.filter((x) => x.field === "closing_time").length === 1, "a needless blank is dropped");
  const bad = r.facts.filter((x) => x.needs_check).map((x) => x.field);
  ok(JSON.stringify(bad) === '["total_insured_value"]', "only the invented total is flagged: " + bad);
});
import { scanImages } from "../supabase/functions/_shared/documents.ts";
import { toMessages } from "../supabase/functions/_shared/providers.ts";
Deno.test("scan image is pulled out of the PDF, and messages keep their order", () => {
  const im = scanImages(load("S05").find((d) => d.file_name === "application.pdf")!.bytes);
  ok(im.length === 1 && im[0].bytes.length > 20000, "one page image"); Deno.writeFileSync("/tmp/scan.jpg", im[0].bytes);
  const m = toMessages([{ role: "user", parts: [{ text: "hi" }] }, { raw: { role: "assistant", content: "", tool_calls: [] }, parts: [] }, { role: "user", parts: [{ functionResponse: { id: "1", name: "x", response: {} } }, { text: "Pages" }] }], "system");
  ok(m.map((x) => x.role).join() === "system,user,assistant,tool,user", "order");
});
import { openrouter } from "../supabase/functions/_shared/providers.ts";
Deno.test("switches to the backup model when the first one breaks", async () => {
  const used: string[] = []; const real = globalThis.fetch;
  globalThis.fetch = ((_: unknown, o: RequestInit) => { const m = JSON.parse(String(o.body)).model; used.push(m); return Promise.resolve(m === "a" ? new Response('{"error":{"code":503,"message":"down"}}', { status: 503 }) : new Response(JSON.stringify({ model: m, choices: [{ message: { content: "", tool_calls: [] } }] }))); }) as typeof fetch;
  try { const llm = openrouter("k", ["a", "b"], "s", [{ functionDeclarations: [] }]); await llm([]); await llm([]); } finally { globalThis.fetch = real; }
  ok(used.join() === "a,b,b", "order was " + used);
});
Deno.test("a business type outside the list is sent back to the AI, and stray symbols are dropped", async () => {
  let n = 0; const answers: string[] = [];
  const good = { field: "business_type", quote: "Retail bakeries", document: "application.pdf", page: 1, confidence: 1 };
  const turns = [{ name: "read_document", args: { file_name: "application.pdf" } }, { name: "save_general_facts", args: { facts: [{ ...good, value: "bread maker" }] } }, { name: "save_general_facts", args: { facts: [{ ...good, value: "Bakery},{confidence:1,document:" }] } }];
  // deno-lint-ignore no-explicit-any
  try { await runReader(load("S01"), (contents: any) => { answers.push(JSON.stringify(contents.at(-1))); if (n >= turns.length) throw new Error("end of script"); return Promise.resolve({ content: { role: "model", parts: [{ functionCall: turns[n++] }] }, inTok: 1, outTok: 1 }); }, () => Promise.resolve()); } catch (e) { ok(String(e).includes("end of script"), String(e)); }
  ok(answers[2].includes("must be exactly one of"), "refused: " + answers[2].slice(0, 200)); ok(!answers[3].includes("must be exactly one of"), "the clean one is accepted");
});
