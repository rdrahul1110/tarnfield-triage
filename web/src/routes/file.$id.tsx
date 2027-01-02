import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CircleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Broker } from "@/components/Broker";
import { Decide } from "@/components/Decide";
import { Facts } from "@/components/Facts";
import { History } from "@/components/History";
import { Limits } from "@/components/Limits";
import { Sourced, SourcePanel, SourceProvider } from "@/components/Source";
import { Box, Button, Empty, Problem, ResultChip, Section } from "@/components/ui";
import { cap, day, daysFrom, usd } from "@/lib/format";
import { TODAY, useFile, useStore, waiting } from "@/lib/store";
import type { Live, Point, SampleFile } from "@/lib/types";

export const Route = createFileRoute("/file/$id")({ head: () => ({ meta: [{ title: "File | Tarnfield" }, { name: "description", content: "Everything needed to decide one submission." }] }), component: () => { const { id } = Route.useParams(); return <SourceProvider key={id}><FilePage id={id} /></SourceProvider>; } });

const WEIGHT = { serious: ["bg-out", "Serious"], moderate: ["bg-look", "Moderate"], minor: ["bg-soft", "Minor"] } as const;
const Words = ({ p }: { p: Point }) => <><Sourced doc={p.doc} quote={p.quote}>{p.text}</Sourced>{p.check && <span className="text-sm text-soft"> From the limits</span>}</>;

function Match({ f, l }: { f: SampleFile; l: Live }) {
  const { person, review } = useStore(), [reason, setReason] = useState(""), [problem, setProblem] = useState<string | null>(null);
  if (person!.role !== "compliance" && person!.role !== "chief") return <Section title={l.review ? "Compliance has blocked this file" : "This file is with Compliance"}><p className="max-w-[68ch] text-soft">Compliance needs to check it before anyone can work on it. Please don't contact the broker about it.</p></Section>;
  const settle = (o: "cleared" | "blocked") => { const r = review(f.id, o, reason); setProblem(r); if (!r) toast.success(o === "cleared" ? "Match cleared" : "File blocked"); };
  return (
    <Section title="Possible sanctions match" note="Clearing it skips only this exact pair of names">
      {f.hits.map((h) => <div key={h.given + h.listed} className="grid gap-px overflow-hidden rounded border bg-line sm:grid-cols-2"><div className="bg-sheet p-4"><p className="text-sm text-soft">In the submission, as owner</p><p className="text-xl font-bold">{h.given}</p><p className="text-soft">{f.business}</p></div><div className="bg-sheet p-4"><p className="text-sm text-soft">On the sanctions list</p><p className="text-xl font-bold">{h.listed}</p><p className="text-soft">Individual</p></div></div>)}
      {l.review?.outcome === "blocked" ? <p className="mt-4"><strong>Blocked by {l.review.by}.</strong> {l.review.reason}</p> : person!.role === "chief" ? <p className="mt-4 text-soft">Only Compliance can settle this.</p> : (
        <div className="mt-5 max-w-[68ch] space-y-3"><Box label="What did you check?" hint="For example, date of birth, address or company number." value={reason} onChange={(e) => setReason(e.target.value)} error={!!problem} />{problem && <Problem>{problem}</Problem>}<div className="flex flex-wrap gap-3"><Button kind="main" onClick={() => settle("cleared")}>Not the same person: clear it</Button><Button onClick={() => settle("blocked")}>Same person: block this file</Button></div></div>
      )}
    </Section>
  );
}
function Review({ f, l, toBroker }: { f: SampleFile; l: Live; toBroker: () => void }) {
  const { s, summary, stage } = useFile(f.id)!, missing = s.gaps.filter((g) => g.kind === "missing").length, reply = l.replies.some((r) => !r.settled), draft = l.emails.some((e) => e.status === "draft");
  return (
    <>
      {s.gaps.length > 0 && (
        <Section title={missing ? "What's missing" : "What doesn't match"}>
          <ul className="space-y-3">{s.gaps.map((g) => { const q = f.questions.find((x) => x.topic === g.item); return <li key={g.item} className="flex gap-3"><CircleAlert size={18} className="mt-0.5 shrink-0 text-look" aria-hidden="true" /><div><p className="font-semibold">{g.item}{g.kind === "conflict" && <span className="font-normal text-soft"> (the documents disagree)</span>}</p><p><Sourced doc={q?.doc} quote={q?.quote}>{g.detail}</Sourced></p></div></li>; })}</ul>
          {(reply || draft || waiting(f, l)) && <Button className="mt-4" kind={reply || draft ? "main" : "quiet"} onClick={toBroker}>{reply ? "See the broker's reply" : draft ? "Check the email to the broker" : "See the conversation"}</Button>}
        </Section>
      )}
      <Section title="Against the limits" note="Fixed rules, not AI"><Limits checks={s.checks} /></Section>
      {summary ? (
        <>
          <Section title="What stands out" note="Written by the Risk agent. Every point has a source">
            <div className="grid gap-8 md:grid-cols-[1.25fr_1fr]">
              <div><h3 className="mb-2 font-bold">Worries</h3>{summary.worries.length ? <ul className="space-y-3">{summary.worries.map((w, i) => { const [dot, name] = WEIGHT[w.severity ?? "minor"]; return <li key={i} className="flex gap-3"><span aria-hidden="true" className={`mt-1.5 h-4 w-1.5 shrink-0 rounded-sm ${dot}`} /><div><span className="sr-only">{name}: </span><Words p={w} /></div></li>; })}</ul> : <p className="text-soft">Nothing in the documents stood out.</p>}</div>
              <div className="space-y-6"><div><h3 className="mb-2 font-bold">In its favour</h3>{summary.strengths.length ? <ul className="space-y-2">{summary.strengths.map((p, i) => <li key={i}><Words p={p} /></li>)}</ul> : <p className="text-soft">Nothing stood out.</p>}</div><div><h3 className="mb-2 font-bold">Still not known</h3>{summary.unknowns.length ? <ul className="space-y-2 text-soft">{summary.unknowns.map((u) => <li key={u}>{u}</li>)}</ul> : <p className="text-soft">Nothing that would change the picture.</p>}</div></div>
            </div>
          </Section>
        </>
      ) : <Section title="What stands out"><p className="max-w-[68ch] text-soft">{s.status === "incomplete" ? "The Risk agent writes this once nothing is missing." : "The Risk agent has not written this up in the sample. You can still decide without it."}</p></Section>}
      <Section title="The facts" note={`Read from ${f.docs.length} document${f.docs.length === 1 ? "" : "s"}`}><Facts f={f} l={l} /></Section>
      {summary && <Section title="Recommendation" note="A suggestion. The decision is yours"><p className="text-xl font-extrabold">{cap(summary.rec)}</p><p className="mt-1 max-w-[72ch]">{summary.reason}</p></Section>}
      <Section title={stage === "quoted" || stage === "declined" ? "The decision" : "Your decision"}><Decide f={f} l={l} onAsk={toBroker} /></Section>
    </>
  );
}
type Tab = "review" | "broker" | "history";
function FilePage({ id }: { id: string }) {
  const { person } = useStore(), x = useFile(id), [tab, setTab] = useState<Tab>("review");
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  if (!x) return <div className="rounded-md bg-sheet"><Empty title="There is no file with that number"><Link to="/" className="text-plum underline">Go to the work list</Link></Empty></div>;
  const { f, l, s, stage } = x, held = stage === "with_compliance" || stage === "blocked", days = f.start ? daysFrom(TODAY, f.start) : null, total = f.facts.find((y) => y.f === "total_insured_value")?.v, todo = l.emails.filter((e) => e.status === "draft").length + l.replies.filter((r) => !r.settled).length;
  const about = f.facts.find((y) => y.g === "general" && y.f === "description")?.v, split = !held && tab === "review", seesHistory = !held || person!.role === "compliance" || person!.role === "chief";
  const tabs: [Tab, string][] = [["review", "Review"], ["broker", `Broker${todo ? ` (${todo} to do)` : ""}`], ["history", "History"]];
  return (
    <>
      <Link to="/" className="inline-flex items-center gap-1.5 text-soft hover:text-ink"><ArrowLeft size={16} aria-hidden="true" />Work list</Link>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1"><h1 className="text-[28px] font-extrabold tracking-tight">{f.business}</h1><ResultChip r={held ? "stopped" : s.result} /></div>
      <p className="mt-1 text-soft">{[about, total ? `${usd(total)} insured` : null, f.start ? `cover starts ${day(f.start)}${days !== null ? `, in ${days} days` : ""}` : "no start date"].filter(Boolean).join("; ")}</p>
      <div className={`mt-5 grid items-start gap-5 ${split ? "lg:grid-cols-[minmax(0,1fr)_320px]" : "max-w-[1000px]"}`}>
        <div className="min-w-0">
          {!held && <div role="tablist" aria-label="File" className="flex gap-1">{tabs.map(([t, name]) => <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)} className={`rounded-t px-4 py-2.5 font-semibold focus-visible:-outline-offset-2 ${tab === t ? "bg-sheet" : "text-soft hover:text-ink"}`}>{name}</button>)}</div>}
          <div className={`bg-sheet ${held ? "rounded-md" : "rounded-b-md rounded-tr-md"}`}>
            {held ? <><Match f={f} l={l} />{seesHistory && <Section title="History"><History log={l.log} /></Section>}</> : tab === "review" ? <Review f={f} l={l} toBroker={() => setTab("broker")} /> : tab === "broker" ? <Broker f={f} l={l} /> : <Section title="Everything that happened"><History log={person!.role === "compliance" || person!.role === "chief" ? l.log : l.log.filter((y) => !/match/i.test(y.text))} /></Section>}
          </div>
        </div>
        {split && <SourcePanel />}
      </div>
    </>
  );
}
