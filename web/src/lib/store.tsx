// The demo's memory. It holds sample data and what you click, in this browser tab only.
// The rules for who may do what are the same as in the database, so the screens behave like the real thing.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import sample from "./sample.json";
import { cap, DONE, ROLE } from "./format";
import type { Action, Change, Decision, Live, Log, Person, Role, SampleFile, Stage, Step, Summary } from "./types";

export const FILES = sample.files as unknown as SampleFile[];
export const PEOPLE = sample.people as Person[];
export const LIMITS = sample.limits;
export const TODAY = "2027-01-04";
const KEY = "tarnfield-demo-1";
type All = { person: string | null; live: Record<string, Live>; clock: number; nextRef: number };

// A small fingerprint. Each history line includes the one before it, so a changed line shows up.
export function seal(before: string, l: Omit<Log, "seal">): string {
  let h = 0xcbf29ce484222325n;
  for (const ch of [before, l.at, l.who, l.kind, l.text].join("|")) h = BigInt.asUintN(64, (h ^ BigInt(ch.codePointAt(0)!)) * 0x100000001b3n);
  return h.toString(16).padStart(16, "0");
}
export const intact = (log: Log[]) => log.every((l, i) => seal(log[i - 1]?.seal ?? "start", l) === l.seal);

const stamp = (minutes: number) => `${TODAY}T${String(9 + Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;
const level = (r: Role) => ({ assistant: 0, compliance: 0, underwriter: 1, senior_underwriter: 2, chief: 3 })[r];
const add = (l: Live, at: string, who: string, kind: Log["kind"], text: string) => { const x = { at, who, kind, text }; l.log = [...l.log, { ...x, seal: seal(l.log.at(-1)?.seal ?? "start", x) }]; };

function begin(): All {
  const live: Record<string, Live> = {};
  FILES.forEach((f, i) => {
    const l: Live = { step: 0, emails: f.email ? [{ id: "first", kind: "first", ...f.email, status: "draft" }] : [], replies: [], changes: [], decisions: [], scanBy: null, review: null, log: [], policy: [] };
    const s = f.steps[0]!, at = stamp(Math.floor(i / 2));
    add(l, at, "Inbox", "system", `${f.docs.length} document${f.docs.length === 1 ? "" : "s"} received from the broker`);
    add(l, at, "Reader", "agent", `Read every document and saved ${f.facts.length} facts`);
    add(l, at, "Rules", "rule", s.result === "stopped" ? "Possible sanctions match. Sent to Compliance" : s.status === "incomplete" ? `Checked the limits. Found ${s.gaps.length} thing${s.gaps.length === 1 ? "" : "s"} to settle` : "Checked the limits. Nothing is missing");
    if (f.email) add(l, at, "Checker", "agent", "Looked into each gap and drafted an email to the broker");
    if (f.summary && f.script.length === 0) add(l, at, "Risk", "agent", `Wrote the summary. Recommends: ${f.summary.rec}`);
    live[f.id] = l;
  });
  let all: All = { person: null, live, clock: 40, nextRef: 1001 };
  // A few files are already under way, so every list has something in it.
  const did = (who: string, id: string, a: Action, reason: string, to: Decision["referTo"] = null) => { const r = decideOn({ ...all, person: who }, id, a, reason, "", to); if (typeof r === "string") throw new Error(`${id}: ${r}`); all = { ...r, person: null }; };
  did("laura", "T08", "refer", "35 shops and a total well over our limit. Claims are light, but this needs your view.", "senior_underwriter");
  did("david", "T06", "refer", "Hotel with a frozen pipe claim and no proof the pipes were fixed.", "senior_underwriter");
  did("david", "T13", "quote", "Small, modern office with no claims. Liability cover only.");
  did("laura", "T11", "decline", "One shop is in California, where we do not write business.");
  return all;
}

export const now = (a: All) => stamp(a.clock);
export const snapshot = (f: SampleFile, l: Live): Step => {
  const s = f.steps[Math.min(l.step, f.steps.length - 1)]!;
  if (s.result !== "stopped" || l.review?.outcome !== "cleared") return s;
  // Compliance cleared the name, so the other checks decide the result.
  const has = (o: string) => s.checks.some((c) => c.outcome === o), missing = s.gaps.some((g) => g.kind === "missing");
  return { ...s, status: missing ? "incomplete" : "complete", result: has("outside") ? "outside" : has("review") ? "review" : has("unknown") ? "no_result" : "fits", points: { start: 0, result: 30, value: 10, complete: 20 }, total: 60 };
};
// The Risk agent only writes once a file is complete.
export const summaryOf = (f: SampleFile, l: Live): Summary | null => (l.step === f.steps.length - 1 ? f.summary : null);
export function stageOf(f: SampleFile, l: Live): Stage {
  const s = snapshot(f, l), last = l.decisions.at(-1);
  if (s.result === "stopped") return l.review?.outcome === "blocked" ? "blocked" : "with_compliance";
  if (last?.action === "quote") return "quoted";
  if (last?.action === "decline") return "declined";
  if (last?.action === "refer") return "referred";
  return s.status === "incomplete" && s.result !== "outside" ? "needs_information" : "ready";
}
export const needsLevel = (s: Step) => (s.result === "fits" ? 1 : s.result === "review" ? 2 : 3);
// An email went out and the broker still owes us an answer.
export function waiting(f: SampleFile, l: Live): boolean {
  const sent = l.emails.filter((e) => e.status === "sent").at(-1), reply = l.replies.at(-1);
  return !!sent && (!reply || sent.at! > reply.at || (reply.settled && reply.script !== null && snapshot(f, l).status === "incomplete"));
}

// What stops this person from quoting right now.
export function quoteBlocks(f: SampleFile, l: Live, p: Person): string[] {
  const s = snapshot(f, l), out: string[] = [];
  if (s.status === "incomplete") out.push("Something is still missing");
  if (level(p.role) < needsLevel(s)) out.push(needsLevel(s) === 3 ? "Only the Chief Underwriting Officer can quote a file outside the limits" : "Only a senior underwriter can quote a file over a limit");
  if (l.replies.some((r) => !r.settled && r.script !== null)) out.push("The broker's answers have changes nobody has confirmed");
  if (s.status === "complete" && waiting(f, l)) out.push("The broker has not answered yet");
  if (f.toConfirm > 0 && !l.scanBy) out.push(`${f.toConfirm} fact${f.toConfirm === 1 ? " needs" : "s need"} a person to check ${f.toConfirm === 1 ? "it" : "them"} first`);
  return out;
}
export const differs = (f: SampleFile, l: Live, p: Person, a: Action) => {
  const r = summaryOf(f, l)?.rec;
  return !!r && a !== r && !(r === "refer" && level(p.role) >= Math.max(needsLevel(snapshot(f, l)), 2));
};

const who = (a: All) => PEOPLE.find((p) => p.id === a.person) ?? null;
const change = (a: All, id: string, fn: (l: Live, at: string) => void): All => { const l = { ...a.live[id]! }, at = now(a); fn(l, at); return { ...a, clock: a.clock + 3, live: { ...a.live, [id]: l } }; };
const fileOf = (id: string) => FILES.find((f) => f.id === id)!;

function decideOn(a: All, id: string, action: Action, reason: string, why: string, to: Decision["referTo"]): All | string {
  const p = who(a), f = fileOf(id), l = a.live[id]!, s = snapshot(f, l), last = l.decisions.at(-1);
  if (!p || level(p.role) === 0) return "Only an underwriter can make this decision";
  if (reason.trim().length < 10) return "Write a reason for your decision";
  if (s.result === "stopped") return "This file is with Compliance";
  if (last?.action === "quote" || last?.action === "decline") return `${last.by} has already decided this file. Reopen it first`;
  if (last?.action === "refer" && level(p.role) < level(last.referTo!)) return `This file was referred to the ${ROLE[last.referTo!]}`;
  if (action === "quote") { const b = quoteBlocks(f, l, p); if (b[0]) return b[0]; }
  if (action === "refer" && (!to || level(to) <= level(p.role))) return "Choose someone more senior to refer this to";
  const diff = differs(f, l, p, action), rec = summaryOf(f, l)?.rec ?? null;
  if (diff && why.trim().length < 10) return `The recommendation is to ${rec}. Say why you chose differently`;
  const ref = `TCI-${a.nextRef}`;
  const out = change(a, id, (x, at) => {
    x.decisions = [...x.decisions, { action, by: p.name, role: p.role, at, reason: reason.trim(), rec, differs: diff, why: diff ? why.trim() : null, referTo: action === "refer" ? to : null, exception: action === "quote" && s.result === "outside", step: x.step }];
    add(x, at, p.name, "person", `${DONE[action]}${action === "refer" ? ` to the ${ROLE[to!]}` : ""}. ${reason.trim()}`);
    if (action !== "refer") { x.policy = [...x.policy, { ref, at, status: action === "quote" ? "quote" : "declined" }]; add(x, at, "Policy system", "system", `Received the checked details as ${ref}`); }
  });
  return action === "refer" ? out : { ...out, nextRef: a.nextRef + 1 };
}

type Store = {
  ready: boolean; person: Person | null; live: Record<string, Live>; today: string;
  signIn: (id: string | null) => void; reset: () => void;
  // Each action returns what went wrong, or null when it worked.
  decide: (id: string, a: Action, reason: string, why: string, to: Decision["referTo"]) => string | null;
  reopen: (id: string, reason: string) => string | null; sendEmail: (id: string, email: string, body: string) => void; ask: (id: string, text: string) => string | null;
  addReply: (id: string, body: string) => string | null; settle: (id: string, accept: Change[]) => void; checkFacts: (id: string) => void; review: (id: string, outcome: "cleared" | "blocked", reason: string) => string | null;
};
const Ctx = createContext<Store | null>(null);
export const useStore = () => { const s = useContext(Ctx); if (!s) throw new Error("No store"); return s; };
export const useFile = (id: string) => { const s = useStore(), f = FILES.find((x) => x.id === id), l = f && s.live[id]; return f && l ? { f, l, s: snapshot(f, l), stage: stageOf(f, l), summary: summaryOf(f, l) } : null; };

export function StoreProvider({ children }: { children: ReactNode }) {
  const [all, setAll] = useState<All>(begin), [ready, setReady] = useState(false);
  useEffect(() => { try { const s = sessionStorage.getItem(KEY); if (s) setAll(JSON.parse(s) as All); } catch { /* Storage can be off. The demo still works. */ } setReady(true); }, []);
  useEffect(() => { if (ready) try { sessionStorage.setItem(KEY, JSON.stringify(all)); } catch { /* as above */ } }, [all, ready]);
  const edit = useCallback((id: string, fn: (l: Live, at: string, p: Person) => void) => setAll((a) => { const p = who(a); return p ? change(a, id, (l, at) => fn(l, at, p)) : a; }), []);

  const store = useMemo<Store>(() => ({
    ready, person: who(all), live: all.live, today: TODAY,
    signIn: (id) => setAll((a) => ({ ...a, person: id })),
    reset: () => setAll((a) => ({ ...begin(), person: a.person })),
    decide: (id, action, reason, why, to) => { const r = decideOn(all, id, action, reason, why, to); if (typeof r === "string") return r; setAll(r); return null; },
    reopen: (id, reason) => {
      const p = who(all), last = all.live[id]!.decisions.at(-1);
      if (!p || !last) return "This file has not been decided";
      if (level(p.role) < level(last.role)) return `Only someone as senior as ${last.by} can reopen this file`;
      if (reason.trim().length < 10) return "Write a reason for reopening this file";
      edit(id, (l, at) => { const old = l.policy.at(-1); l.decisions = [...l.decisions, { action: "reopen", by: p.name, role: p.role, at, reason: reason.trim(), rec: null, differs: false, why: null, referTo: null, exception: false, step: l.step }]; if (old) l.policy = [...l.policy, { ref: old.ref, at, status: "withdrawn" }]; add(l, at, p.name, "person", `Reopened. ${reason.trim()}`); });
      return null;
    },
    sendEmail: (id, email, body) => edit(id, (l, at, p) => { l.emails = l.emails.map((e) => (e.id === email ? { ...e, body, status: "sent", by: p.name, at } : e)); add(l, at, p.name, "person", "Sent an email to the broker"); }),
    ask: (id, text) => {
      if (text.trim().length < 5) return "Type your question first";
      const f = fileOf(id), hello = f.facts.find((x) => x.f === "broker_name")?.v?.split(" ")[0] ?? "";
      edit(id, (l, at, p) => { l.emails = [...l.emails, { id: `q${l.emails.length}`, kind: "question", subject: `A question about ${f.business}`, body: `Hi${hello ? ` ${hello}` : ""},\n\nWe have a question before we can go further:\n\n${cap(text.trim())}\n\nThanks,\n[Your name]\nTarnfield Commercial Insurance`, status: "draft" }]; add(l, at, p.name, "person", `Wrote a question for the broker: ${text.trim()}`); });
      return null;
    },
    addReply: (id, body) => {
      if (!body.trim()) return "Paste the broker's reply first";
      const f = fileOf(id);
      edit(id, (l, at, p) => {
        const known = f.script[l.step]?.body.trim() === body.trim() ? l.step : null;
        l.replies = [...l.replies, { body: body.trim(), by: p.name, at, script: known, settled: known === null }];
        add(l, at, p.name, "person", "Added the broker's reply"); if (known !== null) add(l, at, "Checker", "agent", `Read the reply and suggested ${f.script[known]!.changes.length} change${f.script[known]!.changes.length === 1 ? "" : "s"}`);
      });
      return null;
    },
    settle: (id, accept) => edit(id, (l, at, p) => {
      const f = fileOf(id), r = l.replies.find((x) => !x.settled); if (!r || r.script === null) return;
      const offered = f.script[r.script]!.changes.length; l.replies = l.replies.map((x) => (x === r ? { ...x, settled: true } : x));
      l.changes = [...l.changes, ...accept.map((c) => ({ ...c, by: p.name }))];
      add(l, at, p.name, "person", accept.length ? `Confirmed ${accept.length} of ${offered} change${offered === 1 ? "" : "s"}` : "Rejected the suggested changes");
      if (accept.length === offered) { l.step = Math.min(l.step + 1, f.steps.length - 1); add(l, at, "Rules", "rule", "Checked the limits again"); if (l.step === f.steps.length - 1 && f.summary) add(l, at, "Risk", "agent", `Wrote the summary. Recommends: ${f.summary.rec}`); }
    }),
    checkFacts: (id) => edit(id, (l, at, p) => { l.scanBy = p.name; add(l, at, p.name, "person", `Compared ${fileOf(id).toConfirm} facts with the documents`); }),
    review: (id, outcome, reason) => {
      const p = who(all);
      if (p?.role !== "compliance") return "Only Compliance can settle a possible match";
      if (reason.trim().length < 10) return "Write down what you checked";
      edit(id, (l, at) => { l.review = { outcome, by: p.name, at, reason: reason.trim() }; add(l, at, p.name, "person", `${outcome === "cleared" ? "Cleared" : "Blocked"} the possible match. ${reason.trim()}`); if (outcome === "cleared") add(l, at, "Rules", "rule", "Checked the limits again without that match"); });
      return null;
    },
  }), [all, ready, edit]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
