import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Empty, ResultChip } from "@/components/ui";
import { day, daysFrom, ROLE, STAGE } from "@/lib/format";
import { FILES, snapshot, stageOf, TODAY, useStore, waiting } from "@/lib/store";
import type { Live, Person, SampleFile, Stage } from "@/lib/types";

export const Route = createFileRoute("/")({ head: () => ({ meta: [{ title: "Work list | Tarnfield" }, { name: "description", content: "Submissions waiting for a decision, most urgent first." }] }), component: WorkList });

type Tab = "ready" | "info" | "referred" | "compliance" | "done";
const TABS: [Tab, string, Stage[]][] = [["ready", "Ready to decide", ["ready"]], ["info", "Needs information", ["needs_information"]], ["referred", "Referred", ["referred"]], ["compliance", "With Compliance", ["with_compliance", "blocked"]], ["done", "Done", ["quoted", "declined"]]];
const HOME: Record<Person["role"], Tab> = { assistant: "info", underwriter: "ready", senior_underwriter: "referred", chief: "referred", compliance: "compliance" };
const EMPTY: Record<Tab, string> = { ready: "Files appear here once nothing is missing.", info: "Files appear here when something is missing or the documents disagree.", referred: "Files appear here when an underwriter asks someone more senior to decide.", compliance: "Files appear here when a name looks like one on the sanctions list.", done: "Quoted and declined files appear here." };

// One plain line on why the file is where it is.
function why(f: SampleFile, l: Live, stage: Stage): string {
  const s = snapshot(f, l), last = l.decisions.at(-1), days = f.start ? daysFrom(TODAY, f.start) : null;
  const start = days === null ? "" : days <= 14 ? `Cover starts in ${days} days` : "";
  if (stage === "with_compliance") return "A person in Compliance needs to check this first";
  if (stage === "blocked") return "Compliance has blocked this file";
  if (stage === "referred") return `${last!.by} asks the ${ROLE[last!.referTo!]}: ${last!.reason}`;
  if (stage === "quoted" || stage === "declined") return `${last!.by}: ${last!.reason}`;
  if (stage === "needs_information") {
    if (l.replies.some((r) => !r.settled)) return "The broker has replied. Confirm the changes";
    if (waiting(f, l)) return "Waiting for the broker";
    return [`${s.gaps.map((g) => g.item).join(", ")}`, l.emails.some((e) => e.status === "draft") ? "Email ready to send" : "", start].filter(Boolean).join(". ");
  }
  const over = s.checks.filter((c) => c.outcome === "outside" || c.outcome === "review")[0];
  return [start, s.result === "outside" ? "Quick decision" : "", over ? over.reason : start ? "" : "Nothing missing and nothing over a limit"].filter(Boolean).join(". ");
}
function WorkList() {
  const { person, live } = useStore(), [picked, pick] = useState<{ who: string; tab: Tab } | null>(null);
  const tab = picked && picked.who === person!.id ? picked.tab : HOME[person!.role], stages = TABS.find((t) => t[0] === tab)![2];
  const all = FILES.map((f) => ({ f, l: live[f.id]!, stage: stageOf(f, live[f.id]!) }));
  const points = (x: (typeof all)[number]) => snapshot(x.f, x.l).total ?? -1;
  const rows = all.filter((x) => stages.includes(x.stage)).sort((a, b) => points(b) - points(a) || (a.f.start ?? "9").localeCompare(b.f.start ?? "9"));
  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">Work list</h1>
      <div role="tablist" aria-label="Files by stage" className="mt-4 flex gap-1 overflow-x-auto">
        {TABS.map(([id, name, st]) => { const n = all.filter((x) => st.includes(x.stage)).length, on = id === tab; return <button key={id} role="tab" aria-selected={on} type="button" onClick={() => pick({ who: person!.id, tab: id })} className={`whitespace-nowrap rounded-t px-4 py-2.5 font-semibold focus-visible:-outline-offset-2 ${on ? "bg-sheet text-ink" : "text-soft hover:text-ink"}`}>{name} <span className={on ? "text-plum" : ""}>{n}</span></button>; })}
      </div>
      <div className="overflow-hidden rounded-b-md rounded-tr-md bg-sheet">
        {rows.length === 0 ? <Empty title="Nothing here right now">{EMPTY[tab]}</Empty> : (
          <ul className="divide-y">
            {rows.map(({ f, l, stage }) => (
              <li key={f.id}>
                <Link to="/file/$id" params={{ id: f.id }} className="grid gap-x-6 gap-y-1 px-5 py-4 hover:bg-plum-tint focus-visible:-outline-offset-2 md:grid-cols-[minmax(0,1fr)_11rem_9rem] md:items-center">
                  <span className="min-w-0"><span className="text-[17px] font-bold">{f.business}</span><span className="block text-soft">{why(f, l, stage)}</span></span>
                  <span>{stage === "with_compliance" || stage === "blocked" || stage === "quoted" || stage === "declined" ? <span className="font-semibold">{STAGE[stage]}</span> : <ResultChip r={snapshot(f, l).result} />}</span>
                  <span className="text-soft">{f.start ? <><span className="md:block">Starts </span>{day(f.start)}</> : "No start date"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {(tab === "ready" || tab === "info") && rows.length > 0 && <p className="mt-3 text-sm text-soft">Most urgent first: an early start date, a good fit, a larger value and a complete file all move a file up.</p>}
    </>
  );
}
