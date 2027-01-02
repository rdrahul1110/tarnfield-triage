export type Role = "assistant" | "underwriter" | "senior_underwriter" | "chief" | "compliance";
export type Person = { id: string; name: string; title: string; role: Role };
export type Outcome = "fits" | "review" | "outside" | "unknown";
export type Result = "fits" | "review" | "outside" | "no_result" | "stopped";
export type Check = { check: string; outcome: Outcome; reason: string };
export type Gap = { kind: "missing" | "conflict"; item: string; detail: string };
// g: group, n: item number, f: field, v: value, q: exact words, c: a person should check it
export type Fact = { g: "general" | "location" | "claim"; n: number; f: string; v: string | null; doc: string | null; q: string | null; c?: 1 };
export type Point = { text: string; check?: string; doc?: string; quote?: string; severity?: "serious" | "moderate" | "minor" };
export type Action = "quote" | "decline" | "refer";
export type Summary = { business: string; strengths: Point[]; worries: Point[]; unknowns: string[]; rec: Action; reason: string; questions: string[] };
export type Points = { start: number; result: number; value: number; complete: number };
export type Step = { result: Result; status: "complete" | "incomplete" | "stopped"; checks: Check[]; gaps: Gap[]; points: Points | null; total: number | null };
export type Change = { g: Fact["g"]; n: number; f: string; v: string; q: string };
export type Reply = { body: string; changes: Change[]; answers: { topic: string; answer: string }[]; extra: string[] };
export type Question = { id: string; topic: string; who: "broker" | "assistant"; text: string; finding: string | null; doc: string | null; quote: string | null };
export type SampleFile = {
  id: string; business: string; received: string; start: string | null; hits: { given: string; listed: string }[]; toConfirm: number; docs: string[];
  facts: Fact[]; steps: Step[]; script: Reply[]; summary: Summary | null; questions: Question[]; email: { subject: string; body: string } | null;
};

// What people do in the demo. Everything here lives in the browser only.
export type Decision = { action: Action | "reopen"; by: string; role: Role; at: string; reason: string; rec: Action | null; differs: boolean; why: string | null; referTo: "senior_underwriter" | "chief" | null; exception: boolean; step: number };
export type Email = { id: string; kind: "first" | "question"; subject: string; body: string; status: "draft" | "sent"; by?: string; at?: string };
export type Received = { body: string; by: string; at: string; script: number | null; settled: boolean };
export type Log = { at: string; who: string; kind: "agent" | "rule" | "person" | "system"; text: string; seal: string };
export type Policy = { ref: string; at: string; status: "quote" | "declined" | "withdrawn" };
export type Live = {
  step: number; emails: Email[]; replies: Received[]; changes: (Change & { by: string })[]; decisions: Decision[]; scanBy: string | null;
  review: { outcome: "cleared" | "blocked"; by: string; at: string; reason: string } | null; log: Log[]; policy: Policy[];
};
export type Stage = "ready" | "needs_information" | "referred" | "with_compliance" | "blocked" | "quoted" | "declined";
