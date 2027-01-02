import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { History } from "@/components/History";
import { Button, Empty, ResultChip, Section } from "@/components/ui";
import { cap, DONE, ROLE, STAGE, time } from "@/lib/format";
import { FILES, intact, stageOf, useStore } from "@/lib/store";

export const Route = createFileRoute("/records")({ head: () => ({ meta: [{ title: "Records | Tarnfield" }, { name: "description", content: "What was used, what was recommended, who decided and why." }] }), component: Records });

function Records() {
  const { person, live } = useStore(), [id, setId] = useState<string | null>(null), [find, setFind] = useState(""), [check, setCheck] = useState<{ n: number; ok: boolean } | null>(null);
  if (person!.role !== "compliance" && person!.role !== "chief") return <div className="rounded-md bg-sheet"><Empty title="Records are for Compliance">Compliance and the Chief Underwriting Officer can open them.</Empty></div>;
  const rows = FILES.filter((f) => (f.business + f.id).toLowerCase().includes(find.toLowerCase())).sort((a, b) => live[b.id]!.decisions.length - live[a.id]!.decisions.length), f = FILES.find((x) => x.id === id) ?? rows[0], l = f && live[f.id];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">Records</h1>
        <div className="flex flex-wrap items-center gap-3">{check && <p role="status" className={`flex items-center gap-1.5 font-semibold ${check.ok ? "text-in" : "text-out"}`}><ShieldCheck size={18} aria-hidden="true" />{check.ok ? `All ${check.n} history lines are unchanged` : "Something in the history was changed"}</p>}<Button onClick={() => { const logs = Object.values(live).map((x) => x.log); setCheck({ n: logs.reduce((a, b) => a + b.length, 0), ok: logs.every(intact) }); }}>Check the history</Button></div>
      </div>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="rounded-md bg-sheet"><label className="block border-b p-4"><span className="text-sm font-semibold">Find a file</span><input value={find} onChange={(e) => setFind(e.target.value)} className="mt-1 block w-full rounded border border-soft/40 px-3 py-2" /></label>
          <ul className="max-h-[32vh] divide-y overflow-y-auto lg:max-h-[62vh]">{rows.map((x) => <li key={x.id}><button type="button" aria-current={x.id === f?.id} onClick={() => setId(x.id)} className={`block w-full px-4 py-2.5 text-left focus-visible:-outline-offset-2 ${x.id === f?.id ? "bg-plum-tint" : "hover:bg-page"}`}><span className="block font-semibold">{x.business}</span><span className="text-sm text-soft">{STAGE[stageOf(x, live[x.id]!)]}</span></button></li>)}{rows.length === 0 && <li className="p-4 text-soft">No file has that name.</li>}</ul>
        </div>
        {f && l && (
          <div className="min-w-0 rounded-md bg-sheet">
            <Section title={f.business} note={<Link to="/file/$id" params={{ id: f.id }} className="text-plum underline">Open the file</Link>}>
              {l.decisions.length === 0 ? <p className="text-soft">Nobody has decided this file yet.</p> : <ol className="space-y-5">{l.decisions.map((d, i) => { const s = f.steps[d.step] ?? f.steps[0]!, sm = f.summary; return (
                <li key={i} className="rounded border p-4">
                  <p className="text-lg font-bold">{DONE[d.action]} by {d.by}</p><p className="text-soft">{cap(ROLE[d.role])}, {time(d.at)}</p>
                  <dl className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                    <div className="sm:col-span-2"><dt className="text-sm text-soft">Reason</dt><dd>{d.reason}</dd></div>
                    {d.why && <div className="sm:col-span-2"><dt className="text-sm text-soft">Why it differs from the recommendation</dt><dd>{d.why}</dd></div>}
                    {d.action !== "reopen" && <><div><dt className="text-sm text-soft">Recommendation</dt><dd>{d.rec ? cap(d.rec) : "None was ready"}{d.rec && (d.differs ? " (not followed)" : "")}</dd></div><div><dt className="text-sm text-soft">Limits</dt><dd><ResultChip r={s.result} /></dd></div>
                      <div><dt className="text-sm text-soft">Information used</dt><dd>{f.docs.length} documents, {f.facts.length} facts{l.changes.length ? `, ${l.changes.length} confirmed changes` : ""}</dd></div><div><dt className="text-sm text-soft">Limits version</dt><dd>Version 1</dd></div>
                      {sm && d.rec && <div className="sm:col-span-2"><dt className="text-sm text-soft">What the Risk agent said</dt><dd>{sm.reason}</dd></div>}</>}
                  </dl>
                </li>); })}</ol>}
            </Section>
            {l.review && <Section title="Sanctions check"><p><strong>{cap(l.review.outcome)} by {l.review.by}</strong>, {time(l.review.at)}</p><p>{l.review.reason}</p></Section>}
            <Section title="Everything that happened"><History log={l.log} /></Section>
          </div>
        )}
      </div>
    </>
  );
}

