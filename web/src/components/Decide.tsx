import { useState } from "react";
import { toast } from "sonner";
import { DONE, ROLE, time } from "@/lib/format";
import { differs, needsLevel, quoteBlocks, snapshot, stageOf, summaryOf, useStore } from "@/lib/store";
import type { Action, Decision, Live, SampleFile } from "@/lib/types";
import { Box, Button, Problem } from "./ui";

const SAY: Record<Action, [string, string]> = { quote: ["Quote", "Offer cover"], decline: ["Decline", "Turn it down"], refer: ["Refer", "Ask someone more senior"] };

export function Decide({ f, l, onAsk }: { f: SampleFile; l: Live; onAsk: () => void }) {
  const { person, decide, reopen } = useStore(), p = person!, last = l.decisions.at(-1), stage = stageOf(f, l), s = snapshot(f, l), rec = summaryOf(f, l)?.rec;
  const [action, setAction] = useState<Action | null>(null), [reason, setReason] = useState(""), [why, setWhy] = useState(""), [to, setTo] = useState<Decision["referTo"]>(null), [problem, setProblem] = useState<string | null>(null), [undo, setUndo] = useState(false);
  const senior = p.role === "senior_underwriter" ? (["chief"] as const) : (["senior_underwriter", "chief"] as const), diff = action ? differs(f, l, p, action) : false, blocks = quoteBlocks(f, l, p);

  if (stage === "quoted" || stage === "declined") return (
    <div>
      <p className="text-xl font-extrabold">{DONE[last!.action]} by {last!.by}</p><p className="text-soft">{time(last!.at)}</p>
      <p className="mt-3 max-w-[68ch]">{last!.reason}</p>{last!.why && <p className="mt-2 max-w-[68ch]"><span className="text-soft">Why it differs from the recommendation: </span>{last!.why}</p>}
      {last!.exception && <p className="mt-2 font-semibold text-out">Recorded as an exception to the limits.</p>}
      <p className="mt-2 text-soft">The checked details went to the policy system as {l.policy.at(-1)!.ref}.</p>
      {p.role !== "assistant" && p.role !== "compliance" && (undo ? <form className="mt-4 max-w-[68ch] space-y-3" onSubmit={(e) => { e.preventDefault(); const r = reopen(f.id, reason); setProblem(r); if (!r) { setUndo(false); setReason(""); toast("File reopened"); } }}><Box label="Why are you reopening it?" value={reason} onChange={(e) => setReason(e.target.value)} />{problem && <Problem>{problem}</Problem>}<div className="flex gap-3"><Button type="submit" kind="main">Reopen file</Button><Button onClick={() => { setUndo(false); setProblem(null); }}>Cancel</Button></div></form> : <Button kind="link" className="mt-3" onClick={() => setUndo(true)}>Reopen this file</Button>)}
    </div>
  );
  const referred = last?.action === "refer" && <p className="mb-4 max-w-[68ch] rounded bg-plum-tint px-4 py-3"><strong>{last.by} referred this to the {ROLE[last.referTo!]}.</strong> {last.reason}</p>;
  if (p.role === "assistant" || p.role === "compliance") return <>{referred}<p className="max-w-[68ch] text-soft">{p.role === "assistant" ? "An underwriter decides. You can settle what is missing with the broker, and check facts read from scans." : "An underwriter decides. You can see the full history once they have."}</p></>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!action) return; const r = decide(f.id, action, reason, why, action === "refer" ? to : null); setProblem(r); if (!r) { toast.success(`${DONE[action]}: ${f.business}`); setAction(null); setReason(""); setWhy(""); } }}>
      {referred}
      <div role="radiogroup" aria-label="Your decision" className="grid gap-2 sm:grid-cols-4">
        {(["quote", "decline", "refer"] as const).map((a) => p.role === "chief" && a === "refer" ? null : <button key={a} type="button" role="radio" aria-checked={action === a} onClick={() => { setAction(a); setProblem(null); setTo(a === "refer" ? (needsLevel(s) === 3 || p.role === "senior_underwriter" ? "chief" : "senior_underwriter") : null); }} className={`rounded border-2 px-4 py-3 text-left transition-colors ${action === a ? "border-plum bg-plum-tint" : "border-line hover:border-plum/50"}`}><span className="block text-[17px] font-bold">{SAY[a][0]}</span><span className="text-sm text-soft">{SAY[a][1]}</span></button>)}
        <button type="button" onClick={onAsk} className="rounded border-2 border-dashed px-4 py-3 text-left hover:border-plum/50"><span className="block text-[17px] font-bold">Ask the broker</span><span className="text-sm text-soft">Not a decision yet</span></button>
      </div>
      {action && (action === "quote" && blocks.length ? (
        <div className="mt-4 rounded bg-look-tint px-4 py-3"><p className="font-semibold">You can't quote this yet</p><ul className="mt-1 list-disc pl-5">{blocks.map((b) => <li key={b}>{b}</li>)}</ul></div>
      ) : (
        <div className="mt-5 max-w-[68ch] space-y-4">
          {action === "quote" && s.result === "outside" && <p className="rounded bg-out-tint px-4 py-3 font-medium text-out">This file is outside the limits. Your quote will be recorded as an exception.</p>}
          {action === "refer" && <fieldset><legend className="font-semibold">Who should decide?</legend><div className="mt-1.5 flex flex-wrap gap-x-6 gap-y-2">{senior.map((r) => <label key={r} className="flex items-center gap-2"><input type="radio" name="to" checked={to === r} onChange={() => setTo(r)} className="size-4 accent-plum" />{r === "chief" ? "Chief Underwriting Officer" : "Senior underwriter"}</label>)}</div></fieldset>}
          <Box label="Your reason" hint="This stays in the record, so write it for someone reading it next year." value={reason} onChange={(e) => setReason(e.target.value)} error={!!problem && reason.trim().length < 10} />
          {diff && <Box label="Why do you disagree with the recommendation?" hint={`The recommendation is to ${rec}.`} value={why} onChange={(e) => setWhy(e.target.value)} error={!!problem && why.trim().length < 10} />}
          {problem && <Problem>{problem}</Problem>}
          <Button type="submit" kind="main">{SAY[action][0]} {action === "refer" ? "this file" : "this submission"}</Button>
        </div>
      ))}
    </form>
  );
}
