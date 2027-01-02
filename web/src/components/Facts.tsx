import { field, FIELD_ORDER, value } from "@/lib/format";
import { useStore } from "@/lib/store";
import type { Fact, Live, SampleFile } from "@/lib/types";
import { Sourced } from "./Source";
import { Button } from "./ui";

type Cell = Fact & { old?: string };
// A confirmed answer replaces the earlier value, and the earlier one is still shown.
function current(f: SampleFile, l: Live): Cell[] {
  let out: Cell[] = f.facts;
  for (const c of l.changes) { const old = [...new Set(out.filter((x) => x.g === c.g && x.n === c.n && x.f === c.f).map((x) => value(x.f, x.v)))].join(" or "); out = [...out.filter((x) => !(x.g === c.g && x.n === c.n && x.f === c.f)), { g: c.g, n: c.n, f: c.f, v: c.v, doc: "Broker reply", q: c.q, ...(old ? { old } : {}) }]; }
  return out;
}
const Value = ({ c, scan }: { c: Cell | undefined; scan: boolean }) => !c ? <span className="text-soft">Not given</span> : (
  <span><Sourced doc={c.doc} quote={c.q} className={c.v === null ? "text-look" : ""}>{value(c.f, c.v)}</Sourced>{c.old && <span className="block text-sm text-soft">Was: {c.old}</span>}{c.c && !scan && <span className="ml-1.5 whitespace-nowrap rounded bg-look-tint px-1.5 text-xs font-semibold text-look">Please check</span>}</span>
);
// Tables are read a row at a time, so a cell without its own quote shows its whole row.
function withRow(cells: Cell[], n: number, f: string, cols: string[]): Cell | undefined {
  const c = cells.find((x) => x.n === n && x.f === f);
  if (!c || (c.doc && c.q)) return c;
  const row = cols.map((k) => cells.find((x) => x.n === n && x.f === k)).filter((x) => x && !x.old);
  return { ...c, doc: c.doc ?? row.find((x) => x?.doc)?.doc ?? null, q: row.map((x) => x!.old ?? value(x!.f, x!.v)).join(" | ") };
}
function Table({ cells, cols, scan }: { cells: Cell[]; cols: string[]; scan: boolean }) {
  const rows = [...new Set(cells.map((c) => c.n))].sort((a, b) => a - b);
  return (
    <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0"><table className="w-full border-collapse text-left">
      <thead><tr>{cols.map((c) => <th key={c} scope="col" className="whitespace-nowrap border-b py-2 pr-5 text-sm font-semibold text-soft">{c === "description" ? "What happened" : field(c)}</th>)}</tr></thead>
      <tbody>{rows.map((n) => <tr key={n} className="border-b last:border-0">{cols.map((c) => <td key={c} className="py-2 pr-5 align-top"><Value c={withRow(cells, n, c, cols)} scan={scan} /></td>)}</tr>)}</tbody>
    </table></div>
  );
}
export function Facts({ f, l }: { f: SampleFile; l: Live }) {
  const { person, checkFacts } = useStore(), all = current(f, l), scan = !!l.scanBy, general = all.filter((x) => x.g === "general"), places = all.filter((x) => x.g === "location"), claims = all.filter((x) => x.g === "claim");
  const names = [...new Set(general.map((x) => x.f))].sort((a, b) => FIELD_ORDER.indexOf(a) - FIELD_ORDER.indexOf(b));
  return (
    <div className="space-y-7">
      {f.toConfirm > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded bg-look-tint px-4 py-3">
          <p>{scan ? <>{l.scanBy} compared {f.toConfirm === 1 ? "this fact" : `these ${f.toConfirm} facts`} with the documents.</> : <><strong>{f.toConfirm} fact{f.toConfirm === 1 ? "" : "s"} to check.</strong> Code could not match {f.toConfirm === 1 ? "it" : "them"} to the page, often because of a scan.</>}</p>
          {!scan && person!.role !== "compliance" && <Button onClick={() => checkFacts(f.id)}>I've checked {f.toConfirm === 1 ? "it" : "them"}</Button>}
        </div>
      )}
      <dl className="grid gap-x-10 gap-y-3 sm:grid-cols-2">
        {names.map((n) => { const v = general.filter((x) => x.f === n), shown = v.filter((x, i) => v.findIndex((y) => y.v === x.v) === i); return <div key={n}><dt className="text-sm text-soft">{field(n)}</dt><dd className="space-y-0.5">{shown.map((x, i) => <div key={i}><Value c={x} scan={scan} /></div>)}</dd></div>; })}
      </dl>
      {places.length > 0 && <div><h3 className="mb-1 font-bold">Buildings</h3><Table scan={scan} cells={places} cols={["address", "city", "state", "insured_value", "year_built", "construction", "sprinklers"]} /></div>}
      <div><h3 className="mb-1 font-bold">Past claims</h3>{claims.length ? <Table scan={scan} cells={claims} cols={["date_of_loss", "line", "description", "paid", "reserved", "status"]} /> : <p className="text-soft">The claims history shows none.</p>}</div>
    </div>
  );
}
