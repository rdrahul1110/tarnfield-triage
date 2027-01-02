// "Where does this come from?" Click a point and the exact words appear beside it.
import { createContext, useContext, useState, type ReactNode } from "react";
import { FileText, X } from "lucide-react";
import { docName } from "@/lib/format";

type Shown = { doc: string; quote: string; label: string };
const Ctx = createContext<{ shown: Shown | null; show: (s: Shown | null) => void }>({ shown: null, show: () => {} });
export function SourceProvider({ children }: { children: ReactNode }) { const [shown, show] = useState<Shown | null>(null); return <Ctx.Provider value={{ shown, show }}>{children}</Ctx.Provider>; }

export function Sourced({ doc, quote, children, className = "" }: { doc?: string | null | undefined; quote?: string | null | undefined; children: ReactNode; className?: string }) {
  const { shown, show } = useContext(Ctx), label = typeof children === "string" ? children : "";
  if (!doc || !quote) return <span className={className}>{children}</span>;
  const on = shown?.doc === doc && shown.quote === quote && shown.label === label;
  return <button type="button" aria-pressed={on} title={`See it in ${docName(doc)}`} onClick={() => show(on ? null : { doc, quote, label })} className={`rounded-sm text-left underline decoration-soft/40 decoration-1 underline-offset-4 hover:decoration-plum hover:decoration-2 ${on ? "bg-mark decoration-ink" : ""} ${className}`}>{children}</button>;
}

const Quote = ({ s }: { s: Shown }) => {
  const rows = s.quote.split("\n").map((r) => r.replace(/^Row \d+: /, "").split(" | "));
  if (rows.some((r) => r.length > 2)) return <div className="overflow-x-auto"><table className="border-collapse text-sm"><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="whitespace-nowrap border bg-mark px-2 py-1">{c}</td>)}</tr>)}</tbody></table></div>;
  return <p className="whitespace-pre-line leading-relaxed"><mark className="bg-mark px-0.5 text-ink">{s.quote}</mark></p>;
};
export function SourcePanel() {
  const { shown, show } = useContext(Ctx);
  return (
    <aside aria-live="polite" className={`${shown ? "fixed inset-x-0 bottom-0 z-30 border-t shadow-[0_-8px_24px_rgb(30_35_60/0.12)]" : "hidden"} max-h-[55vh] overflow-y-auto bg-sheet lg:sticky lg:top-20 lg:z-0 lg:block lg:max-h-[calc(100vh-7rem)] lg:rounded-md lg:border lg:shadow-none`}>
      {shown ? (
        <div className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2"><FileText size={18} className="shrink-0 text-plum" aria-hidden="true" /><div><p className="font-bold leading-tight">{docName(shown.doc)}</p><p className="text-sm text-soft">{shown.doc}</p></div></div>
            <button type="button" aria-label="Close" onClick={() => show(null)} className="-m-2 p-2 text-soft hover:text-ink"><X size={18} /></button>
          </div>
          <p className="mb-2 mt-5 text-sm text-soft">{shown.quote.includes(" | ") ? "The row, as it was read" : "The exact words"}</p>
          <Quote s={shown} />
          {shown.label && <><p className="mb-1 mt-5 text-sm text-soft">Used for</p><p>{shown.label}</p></>}
        </div>
      ) : (
        <div className="p-5"><p className="font-bold">Where does it come from?</p><p className="mt-1 text-soft">Anything underlined comes from the broker's documents. Click it to see the exact words here.</p></div>
      )}
    </aside>
  );
}
