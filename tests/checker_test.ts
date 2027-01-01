// Tests the code around the Checker with a scripted stand-in for the AI.
import { compose, type Input, runChecker } from "../supabase/functions/checker/agent.ts";
import type { Any } from "../supabase/functions/_shared/agent_loop.ts";
const dir = new URL("../samples/submissions/", import.meta.url).pathname;
const load = (s: string) => [...Deno.readDirSync(dir + s)].map((f) => ({ id: f.name, file_name: f.name, mime_type: "", bytes: Deno.readFileSync(`${dir}${s}/${f.name}`) }));
const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const call = (name: string, args: Any) => ({ functionCall: { name, args } });
const play = async (inp: Partial<Input>, script: Any[][]) => {
  let i = 0; const told: string[] = [];
  const out = await runChecker({ job: "gaps", docs: load("S03"), business: "Northgate", facts: "general: total_insured_value=24000000", ...inp }, (c) => { const last = c.at(-1).parts; for (const p of last) told.push(...(p.functionResponse?.response?.problems ?? [])); return Promise.resolve({ content: { role: "model", parts: script[i++] }, inTok: 1, outTok: 1 }); }, () => Promise.resolve());
  return { out, told };
};
const gaps = [{ item: "Total insured value", kind: "conflict", detail: "The documents say $24,000,000, but the buildings add up to $27,500,000. The $3,500,000 gap equals the Asheville building" }];
const finding = (q: string, x: Any = {}) => call("save_findings", { findings: [{ gap: "G1", who: "broker", finding: "Asheville was likely left out", question: q, document: "covering_note.pdf", quote: "Total insured value is $24.0M", ...x }] });
const good = "Should Asheville, at $3.5M, be part of the cover?", read = call("read_document", { file_name: "covering_note.pdf" }), mail = call("write_email", { subject: "Northgate: one quick question", opening: "Thanks for sending Northgate over." }), end = call("finish", { summary: "x" });

Deno.test("refuses invented numbers, internal wording, false quotes and early finish", async () => {
  const { out, told } = await play({ gaps }, [[end], [read], [finding("Is the total $31,000,000?")], [finding("This is over the limit, can you confirm?")], [finding(good, { quote: "Asheville is new" })], [finding("Please confirm Asheville")], [finding(good, { quote: null })], [finding(good)], [end], [mail], [end]]);
  const t = told.join("|");
  for (const w of ["Nothing has been saved", "31000000", "internal wording", "not in covering_note.pdf", "must be a question", "exact words that show this", "write_email first"]) ok(t.includes(w), `missing: ${w} in ${t}`);
  ok(out.email && out.findings!.length === 1, "finished");
});
Deno.test("every gap needs a finding", async () => { const { told } = await play({ gaps: [...gaps, { item: "B", kind: "missing", detail: "b" }] }, [[read], [finding(good)], [call("save_findings", { findings: [{ gap: "G1", who: "broker", finding: "f", question: good, document: "covering_note.pdf", quote: "Northgate" }, { gap: "G2", who: "assistant", finding: "f", question: "Look it up", document: "covering_note.pdf", quote: "Northgate" }] }), mail, end]]); ok(told.join().includes("Still needed: G2"), told.join()); });
const open = [{ id: "a", topic: "Alcohol share of sales", question: "What share of sales is alcohol?" }, { id: "b", topic: "Closing time", question: "When do you close?" }], text = "We close at 2 am on weekends. Will check on the alcohol split.";
const reading = (u: Any, x: Any = {}) => call("save_reading", { answers: [{ question: "Q1", state: "not_answered", follow_up: "Could you send the alcohol share of sales?", ...x }, { question: "Q2", state: "answered", answer: "2 am", quote: "We close at 2 am on weekends", updates: u }] });
Deno.test("a reply: values must be in the broker's own words, and only open points are asked again", async () => {
  const up = (value: string, field = "closing_time") => [{ grp: "general", item_no: 0, field, value, quote: "We close at 2 am on weekends" }];
  const { out, told } = await play({ job: "reply", docs: [], open, reply: text }, [[reading(up("0.3", "alcohol_share"))], [reading(up("3 am"))], [reading(up("2 am"), { follow_up: null })], [reading(up("2 am"))], [mail, end]]);
  const t = told.join("|"); for (const w of ['alcohol_share="0.3"', 'closing_time="3 am"', "Q1 follow_up needs a question"]) ok(t.includes(w), `missing ${w}: ${t}`);
  ok(out.reading.answers[1].updates[0].value === "2 am" && out.email, "saved");
});
Deno.test("no follow-up email when everything is answered", async () => { const { out } = await play({ job: "reply", docs: [], open: [open[1]], reply: text }, [[call("save_reading", { answers: [{ question: "Q1", state: "answered", answer: "2 am", quote: "We close at 2 am", updates: [{ grp: "general", item_no: 0, field: "closing_time", value: "2 am", quote: "We close at 2 am" }] }] }), end]]); ok(out.email === null, "no email"); });
Deno.test("the email lists every question", () => { const e = compose("Beth Aldous", "Hello.", ["One?", "Two?"]); ok(e.startsWith("Hi Beth,") && e.includes("1. One?\n2. Two?"), e); ok(!compose(null, "Hello.", ["One?"]).includes("1."), "one question has no number"); });
Deno.test("answers can come one at a time, labelled in different ways", async () => {
  const topics = open.map((o) => ({ ...o, topic: "Topic " + o.id }));
  const one = (q: string) => call("save_reading", { answers: [{ question: q, state: "answered", answer: "x", quote: "We close at 2 am" }] });
  for (const pair of [["Q1", "Q2"], ["1", "Q2 (Closing time)"], ["Topic a", "When do you close?"]]) { const { out } = await play({ job: "reply", docs: [], open: topics, reply: text }, [[one(pair[0])], [one(pair[1])], [end]]); ok(out.reading.answers.length === 2, pair.join()); }
});
Deno.test("a second greeting is removed", async () => { const { out } = await play({ gaps }, [[read], [finding(good)], [call("write_email", { subject: "s", opening: "Hello Ellen, thanks for this one." }), end]]); ok(out.email!.opening === "Thanks for this one.", out.email!.opening); });
Deno.test("a promise to come back keeps the question open without nagging", async () => { const { out } = await play({ job: "reply", docs: [], open: [open[0]], reply: text }, [[call("save_reading", { answers: JSON.stringify([{ question: "Q1", state: "promised", answer: "Will check", quote: "Will check on the alcohol split" }]) }), end]]); ok(out.email === null && out.reading.answers[0].state === "promised", "no email"); });
Deno.test("an answer must come with the fact it settles, and 60% becomes 0.6", async () => {
  const say = "Alcohol is about 60% of sales.", a = (field: string, value: string) => call("save_reading", { answers: [{ question: "Q1", state: "answered", answer: "60%", quote: say, updates: [{ grp: "general", item_no: 0, field, value, quote: say }] }] });
  const { out, told } = await play({ job: "reply", docs: [], open: [open[0]], reply: say }, [[a("alcohol_sold", "yes")], [a("alcohol_share", "60")], [end]]);
  ok(told.join().includes("add an update for alcohol_share"), told.join()); ok(out.reading.answers[0].updates[0].value === "0.6", "share");
});
Deno.test("a yes without a figure is accepted after one nudge", async () => {
  const yes = call("save_reading", { answers: [{ question: "Q1", state: "answered", answer: "Include it", quote: "Yes, please include Asheville" }] });
  const { out, told } = await play({ job: "reply", docs: [], open: [{ id: "a", topic: "Total insured value", question: "Include Asheville?" }], reply: "Yes, please include Asheville." }, [[yes], [yes], [end]]); ok(told.length === 1 && out.reading.answers.length === 1, told.join());
});
