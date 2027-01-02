import { time } from "@/lib/format";
import type { Log } from "@/lib/types";
const DOT: Record<Log["kind"], string> = { person: "bg-plum", agent: "bg-soft", rule: "bg-soft", system: "bg-line" };
export const History = ({ log }: { log: Log[] }) => (
  <ol className="relative ml-1.5 border-l pl-6">
    {log.map((x, i) => <li key={i} className="relative pb-5 last:pb-0"><span aria-hidden="true" className={`absolute -left-[1.84rem] top-1.5 size-3 rounded-full ring-4 ring-sheet ${DOT[x.kind]}`} /><p><strong>{x.who}</strong>{x.kind === "agent" && <span className="text-soft"> (AI agent)</span>}{x.kind === "rule" && <span className="text-soft"> (fixed rules)</span>}</p><p className="max-w-[72ch]">{x.text}</p><p className="text-sm text-soft">{time(x.at)}</p></li>)}
  </ol>
);
