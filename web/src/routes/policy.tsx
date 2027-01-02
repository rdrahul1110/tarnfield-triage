import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Empty } from "@/components/ui";
import { day, time, usd, value } from "@/lib/format";
import { FILES, useStore } from "@/lib/store";

export const Route = createFileRoute("/policy")({ head: () => ({ meta: [{ title: "Policy system | Tarnfield" }, { name: "description", content: "A stand-in for Tarnfield's policy system." }] }), component: Policy });
const NAME = { quote: "Quote", declined: "Declined", withdrawn: "Withdrawn" };

function Policy() {
  const { live } = useStore(), [open, setOpen] = useState<string | null>(null);
  const rows = FILES.flatMap((f) => live[f.id]!.policy.map((p) => ({ f, l: live[f.id]!, p }))).sort((a, b) => b.p.at.localeCompare(a.p.at));
  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">Policy system</h1>
      <p className="mt-1 max-w-[70ch] text-soft">A stand-in for the system Tarnfield already uses. The checked details arrive here after each decision, so nobody types them again.</p>
      <div className="mt-5 overflow-hidden rounded-md bg-sheet">
        {rows.length === 0 ? <Empty title="Nothing has arrived yet">Quote or decline a file and its details appear here.</Empty> : <ul className="divide-y">{rows.map(({ f, l, p }) => {
          const key = p.ref + p.status, get = (k: string) => l.changes.filter((c) => c.f === k && c.g === "general").at(-1)?.v ?? f.facts.find((x) => x.f === k && x.doc === "application.pdf")?.v ?? f.facts.find((x) => x.f === k)?.v ?? null, places = new Set(f.facts.filter((x) => x.g === "location").map((x) => x.n)).size, claims = new Set(f.facts.filter((x) => x.g === "claim").map((x) => x.n)).size;
          const sum = [...new Set(f.facts.filter((x) => x.g === "location").map((x) => x.n))].reduce((a, n) => a + Number(l.changes.filter((c) => c.g === "location" && c.n === n && c.f === "insured_value").at(-1)?.v ?? f.facts.find((x) => x.g === "location" && x.n === n && x.f === "insured_value")?.v ?? 0), 0);
          return (
            <li key={key}>
              <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)} className="grid w-full gap-x-6 px-5 py-4 text-left hover:bg-plum-tint focus-visible:-outline-offset-2 sm:grid-cols-[7rem_1fr_7rem_11rem]"><span className="text-soft">{p.ref}</span><span className="text-[17px] font-bold">{f.business}</span><span className="font-semibold">{NAME[p.status]}</span><span className="text-soft">{time(p.at)}</span></button>
              {open === key && p.status !== "withdrawn" && <dl className="grid gap-x-8 gap-y-3 border-t bg-page px-5 py-4 sm:grid-cols-3">{([["Owners", get("owners")], ["Type of business", value("business_type", get("business_type"))], ["Cover starts", day(get("start_date"))], ["Cover wanted", get("cover_wanted")], ["Total of the buildings", sum ? usd(sum) : "Not needed"], ["Alcohol share of sales", get("alcohol_share") ? value("alcohol_share", get("alcohol_share")) : "None"], ["Buildings", places], ["Past claims", claims], ["Broker", get("broker_name")]] as [string, string | number | null][]).map(([k, v]) => <div key={k}><dt className="text-sm text-soft">{k}</dt><dd>{v ?? "Not given"}</dd></div>)}</dl>}
            </li>);
        })}</ul>}
      </div>
    </>
  );
}
