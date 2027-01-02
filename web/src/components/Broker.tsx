import { useState } from "react";
import { toast } from "sonner";
import { field, time, value } from "@/lib/format";
import { useStore, waiting } from "@/lib/store";
import type { Change, Email, Live, SampleFile } from "@/lib/types";
import { Box, Button, Empty, Problem, Section } from "./ui";

function Draft({ f, e, name }: { f: SampleFile; e: Email; name: string }) {
  const { sendEmail } = useStore(), [body, setBody] = useState(e.body.replace("[Your name]", name));
  return (
    <div className="max-w-[72ch]"><p className="mb-2"><span className="text-soft">Subject: </span><strong>{e.subject}</strong></p>
      <Box label="Message" hint="Written by the Checker. Change anything you like before it goes." rows={Math.min(22, body.split("\n").length + Math.ceil(body.length / 95))} value={body} onChange={(x) => setBody(x.target.value)} />
      <div className="mt-3 flex flex-wrap items-center gap-4"><Button kind="main" disabled={!body.trim()} onClick={() => { sendEmail(f.id, e.id, body); toast.success("Marked as sent"); }}>Mark as sent</Button><span className="text-sm text-soft">This demo records it. It does not send real email.</span></div>
    </div>
  );
}
function Changes({ f, l, script }: { f: SampleFile; l: Live; script: number }) {
  const { settle } = useStore(), r = f.script[script]!, [off, setOff] = useState<number[]>([]);
  // When the documents disagreed, show every value they gave.
  const was = (c: Change) => { const same = (x: { g: string; n: number; f: string }) => x.g === c.g && x.n === c.n && x.f === c.f, last = l.changes.filter(same).at(-1)?.v; return last ? value(c.f, last) : [...new Set(f.facts.filter(same).map((x) => value(x.f, x.v)))].join(" or ") || "Not given"; };
  const where = (c: Change) => c.g === "location" ? f.facts.find((x) => x.g === "location" && x.n === c.n && x.f === "address")?.v : null, n = r.changes.length - off.length;
  return (
    <Section title="What the reply would change" note="Nothing changes until you confirm it">
      <ul className="divide-y rounded border">{r.changes.map((c, i) => <li key={i}><label className="flex cursor-pointer gap-3 px-4 py-3"><input type="checkbox" checked={!off.includes(i)} onChange={() => setOff(off.includes(i) ? off.filter((x) => x !== i) : [...off, i])} className="mt-1 size-4 accent-plum" /><span><strong>{field(c.f)}</strong>{where(c) && <span className="text-soft">, {where(c)}</span>}<span className="block">{was(c)} <span className="text-soft">becomes</span> <strong>{value(c.f, c.v)}</strong></span><span className="mt-1 block text-sm"><mark className="bg-mark px-0.5 text-ink">{c.q}</mark></span></span></label></li>)}</ul>
      {r.extra.length > 0 && <div className="mt-4"><p className="font-semibold">Also mentioned</p>{r.extra.map((x) => <p key={x} className="text-soft">{x}</p>)}</div>}
      <div className="mt-4 flex flex-wrap gap-3"><Button kind="main" disabled={n === 0} onClick={() => { settle(f.id, r.changes.filter((_, i) => !off.includes(i))); toast.success("Confirmed. The limits were checked again"); }}>Confirm {n === r.changes.length ? (n === 1 ? "this change" : `all ${n}`) : `${n} of ${r.changes.length}`}</Button><Button onClick={() => settle(f.id, [])}>Reject {r.changes.length === 1 ? "it" : "all"}</Button></div>
    </Section>
  );
}
export function Broker({ f, l }: { f: SampleFile; l: Live }) {
  const { person, addReply, ask } = useStore(), p = person!, [reply, setReply] = useState(""), [question, setQuestion] = useState(""), [problem, setProblem] = useState<[string, string] | null>(null);
  const can = p.role !== "compliance", drafts = l.emails.filter((e) => e.status === "draft"), open = l.replies.find((r) => !r.settled && r.script !== null), next = f.script[l.step], sent = l.emails.some((e) => e.status === "sent");
  const talk = [...l.emails.filter((e) => e.status === "sent").map((e) => ({ at: e.at!, who: `${e.by} to the broker`, body: e.body, us: true })), ...l.replies.map((r) => ({ at: r.at, who: `Broker's reply, added by ${r.by}`, body: r.body, us: false }))].sort((a, b) => a.at.localeCompare(b.at));
  const own = f.questions.filter((q) => q.who === "assistant");
  return (
    <div>
      {open && can && <Changes f={f} l={l} script={open.script!} key={open.script} />}
      {drafts.map((e) => <Section key={e.id} title={e.kind === "first" ? "Email ready to check" : "Your question, ready to check"}>{can ? <Draft f={f} e={e} name={p.name} key={p.id} /> : <p className="whitespace-pre-line">{e.body}</p>}</Section>)}
      {own.length > 0 && <Section title="For us to settle" note="The broker can't help with this">{own.map((q) => <div key={q.id}><p className="font-semibold">{q.text}</p>{q.finding && <p className="text-soft">{q.finding}</p>}</div>)}</Section>}
      <Section title="Conversation" note={waiting(f, l) ? "Waiting for the broker" : undefined}>
        {talk.length === 0 ? <Empty title="Nothing sent yet">Emails to the broker and their replies appear here.</Empty> : <ol className="space-y-4">{talk.map((t, i) => <li key={i} className={`max-w-[72ch] rounded border px-4 py-3 ${t.us ? "" : "ml-auto bg-page"}`}><p className="mb-1.5 text-sm text-soft">{t.who}, {time(t.at)}</p><p className="whitespace-pre-line">{t.body}</p></li>)}</ol>}
      </Section>
      {can && sent && !open && (
        <Section title="Add the broker's reply">
          <form className="max-w-[72ch] space-y-3" onSubmit={(e) => { e.preventDefault(); const r = addReply(f.id, reply); setProblem(r ? ["reply", r] : null); if (!r) { setReply(""); if (reply.trim() !== next?.body.trim()) toast("Reply saved. Only the sample replies are read in this demo"); } }}>
            <Box label="Paste the reply" rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
            {problem?.[0] === "reply" && <Problem>{problem[1]}</Problem>}
            <div className="flex flex-wrap items-center gap-4"><Button type="submit" kind="main">Read the reply</Button>{next && <Button kind="link" onClick={() => setReply(next.body)}>Use the sample reply</Button>}</div>
          </form>
        </Section>
      )}
      {can && (
        <Section title="Ask the broker something else" id="ask">
          <form className="max-w-[72ch] space-y-3" onSubmit={(e) => { e.preventDefault(); const r = ask(f.id, question); setProblem(r ? ["ask", r] : null); if (!r) { setQuestion(""); toast("Draft ready to check"); } }}>
            <Box label="Your question" hint="Rough notes are fine. The Checker puts them into an email for you to check." value={question} onChange={(e) => setQuestion(e.target.value)} />
            {problem?.[0] === "ask" && <Problem>{problem[1]}</Problem>}
            <Button type="submit">Write the email</Button>
          </form>
          {(f.summary?.questions.length ?? 0) > 0 && l.step === f.steps.length - 1 && <div className="mt-5"><p className="text-sm text-soft">Suggested by the Risk agent</p><ul className="mt-1 space-y-1.5">{f.summary!.questions.map((q) => <li key={q}><button type="button" onClick={() => setQuestion(q)} className="text-left text-plum underline decoration-1 underline-offset-3 hover:text-plum-deep">{q}</button></li>)}</ul></div>}
        </Section>
      )}
    </div>
  );
}
