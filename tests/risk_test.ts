import { type Input, onlyRepeats, runRisk } from "../supabase/functions/risk/agent.ts";
import type { Any } from "../supabase/functions/_shared/agent_loop.ts";
const dir = new URL("../samples/submissions/", import.meta.url).pathname;
const load = (s: string) => [...Deno.readDirSync(dir + s)].map((f) => ({ id: f.name, file_name: f.name, mime_type: "", bytes: Deno.readFileSync(`${dir}${s}/${f.name}`) }));
const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const coast = { check: "Coast", outcome: "review", reason: "Close to a hurricane coast: Mount Pleasant (4 miles)" }, state = { check: "State", outcome: "fits", reason: "Every location is in a state Tarnfield covers" };
const base: Input = { docs: load("S04"), business: "Palmetto", facts: "general: x", guidance: "- Ask about the roof.", result: "review", unconfirmed: 0, checks: [coast, state], gaps: [] };
const good = (x: Any = {}) => ({ business: "Stores paper goods.", strengths: [{ text: "All states are covered.", source_type: "rule", check: "State" }], worries: [{ text: "The claim was wind damage at the coastal site.", severity: "moderate", source_type: "document", document: "claims_history.pdf", quote: "Wind damage to roof" }, { text: "One site is near the coast.", severity: "serious", source_type: "rule", check: "coast" }], unknowns: [], recommendation: "refer", reason: "The coastal site needs a senior look.", questions: [], ...x });
const play = async (inp: Partial<Input>, tries: Any[]) => {
  const told: string[] = [], script = [["claims_history.pdf", "covering_note.pdf"].map((f) => ({ functionCall: { name: "read_document", args: { file_name: f } } })), ...tries.map((a) => [{ functionCall: { name: "save_summary", args: a } }])]; let i = 0;
  const out = await runRisk({ ...base, ...inp }, (c) => { for (const p of c.at(-1).parts) told.push(...(p.functionResponse?.response?.problems ?? [])); return Promise.resolve({ content: { role: "model", parts: script[i++] }, inTok: 1, outTok: 1 }); }, () => Promise.resolve());
  return { out, t: told.join("|") };
};
Deno.test("risk: refuses each kind of bad page", async () => {
  const w = good().worries;
  const { out, t } = await play({}, [good({ recommendation: "quote" }), good({ reason: "There are no serious worries." }), good({ worries: [{ ...w[0], quote: "Flood damage" }, w[1]] }), good({ reason: "It could cost $9,999,999, or 77% more." }), good({ strengths: [{ text: "Coast is fine.", source_type: "rule", check: "Coast" }] }), good({ worries: [{ ...w[0], source_type: "guidance" }, w[1]], business: "An elderly owner." }), good()]);
  for (const x of ["must be refer or decline", "says there are no worries", "quote is not in claims_history.pdf", "9999999", "0.77", "did not pass", "guidance alone", "personal traits"]) ok(t.includes(x), `missing: ${x} in ${t}`);
  ok(out.summary.worries.length === 2 && out.summary.worries.some((p: Any) => p.check === "Coast" && p.text === coast.reason), "the rule result is there once, in its own words");
});
Deno.test("risk: a broken limit comes first, and unconfirmed facts are always mentioned", async () => {
  const { out } = await play({ result: "outside", unconfirmed: 12, checks: [{ ...coast, outcome: "outside" }, state] }, [good({ recommendation: "decline", worries: [good().worries[0]] })]);
  ok(out.summary.worries[0].check === "Coast" && out.summary.worries[0].severity === "serious", "added by code"); ok(out.summary.unknowns.at(-1).text.includes("12 facts"), "unconfirmed");
});
Deno.test("risk: never runs on a stopped or unfinished file", async () => { for (const r of ["stopped", "no_result"]) { let failed = false; try { await play({ result: r }, [good()]); } catch { failed = true; } ok(failed, r); } });
Deno.test("risk: a passed check is not a worry, and a repair needs proof", async () => {
  const fits = { result: "fits", checks: [{ ...coast, outcome: "fits" }, state] }, doc = good().worries[0], g = good({ worries: [doc], recommendation: "quote", reason: "The claims are small." });
  const { out, t } = await play(fits, [{ ...g, worries: good().worries }, { ...g, recommendation: "refer" }, { ...g, reason: "The roof was repaired." }, { ...g, strengths: [{ text: "The broker says the roof was replaced.", source_type: "document", document: "covering_note.pdf", quote: "roof" }] }, g, { ...g, questions: ["Has the roof been repaired since the wind damage?"] }]);
  for (const m of ["Add a question for the broker", "Coast passed", "list the serious worry", "repair as certain", "only the broker says"]) ok(t.includes(m), `missing: ${m} in ${t}`);
  ok(out.summary.recommendation === "quote", "saved");
});
Deno.test("risk: a rule cannot be cited for something it does not say", async () => {
  const s = (text: string) => good({ strengths: [{ text, source_type: "rule", check: "State" }] }), { t } = await play({}, [s("The building is masonry."), s("Alcohol is 18% of sales."), good({ reason: "It needs review, even though all rule checks pass." }), good()]);
  ok((t.match(/the State check does not say that/g) ?? []).length === 2, t); ok(t.includes("these did not: Coast"), t);
});
Deno.test("risk: woodworking is a business type, not a wood building", async () => {
  const wood = { check: "Business type", outcome: "review", reason: "Woodworking and furniture needs a senior look" }, w = { text: "Woodworking and furniture needs a senior look.", severity: "moderate", source_type: "rule", check: "Business type" };
  const { out, t } = await play({ checks: [wood, state] }, [good({ worries: [w] })]); ok(out.summary && !t, t);
});
Deno.test("risk: a worry that only repeats a rule is dropped, and one with more to say is kept", () => {
  const count = "The number of claims in 5 years is 6, over the 4 maximum. 1 older claim(s) not counted", cost = "The cost of claims in 5 years is $742,000, over the $500,000 maximum", near = "Close to a hurricane coast: Mount Pleasant (4 miles)";
  ok(onlyRepeats("There are 6 claims within the 5-year period.", count) && onlyRepeats("The total cost of claims is $742,000.", cost) && onlyRepeats("Location 1 is close to the hurricane coast in Mount Pleasant.", near), "repeats");
  ok(!onlyRepeats("All 6 claims were slips at Naperville.", count) && !onlyRepeats("Two fires cost $598,400.", cost) && !onlyRepeats("Mount Pleasant had wind damage in 2024.", near) && !onlyRepeats("There are 7 claims in 5 years.", count), "says more");
});
