// Each limit as a ruler: where the file sits, and how close it is to the next mark.
import { LIMITS } from "@/lib/store";

import type { Check } from "@/lib/types";
import { OutcomeChip } from "./ui";

const count = (n: number) => String(n), pct = (n: number) => `${Math.round(n * 100)}%`;
const SCALES: Record<string, { b: { fits_max: number; review_max: number }; show: (n: number) => string }> = {
  "Total value": { b: LIMITS.total_value, show: (n) => `$${n / 1e6}M` }, "Largest building": { b: LIMITS.largest_building, show: (n) => `$${n / 1e6}M` },
  "Number of claims": { b: LIMITS.claims_count_5y, show: count }, "Cost of claims": { b: LIMITS.claims_cost_5y, show: (n) => `$${n / 1e3}K` }, Alcohol: { b: LIMITS.alcohol_share, show: pct },
};
// The rules already say the number in their sentence, so read it from there.
function amount(c: Check): number | null {
  const m = c.reason.match(/ is (?:at least )?\$?([\d,.]+)(%?)/);
  return m?.[1] ? Number(m[1].replace(/,|\.$/g, "")) / (m[2] ? 100 : 1) : null;
}
const DOT = { fits: "bg-in", review: "bg-look", outside: "bg-out", unknown: "bg-soft" };

function Ruler({ c }: { c: Check }) {
  const s = SCALES[c.check], n = amount(c);
  if (!s || n === null || c.outcome === "unknown") return null;
  // Half the ruler is "inside", so small numbers stay readable. Beyond the maximum, the mark stops at the end.
  const { fits_max: a, review_max: b } = s.b, at = n <= a ? (n / a) * 50 : n <= b ? 50 + ((n - a) / (b - a)) * 30 : Math.min(80 + ((n - b) / b) * 40, 98);
  return (
    <div className="relative mt-2 pb-5 text-xs text-soft" aria-hidden="true">
      <div className="flex h-2 overflow-hidden rounded-sm"><div className="w-1/2 bg-in-tint" /><div className="w-[30%] border-x-2 border-sheet bg-look-tint" /><div className="flex-1 bg-out-tint" /></div>
      <div className={`absolute -top-1 h-4 w-1.5 -translate-x-1/2 rounded-sm ring-2 ring-sheet ${DOT[c.outcome]}`} style={{ left: `${Math.max(at, 1)}%` }} />
      <span className="absolute left-1/2 top-3 -translate-x-1/2">{s.show(a)}</span><span className="absolute left-[80%] top-3 -translate-x-1/2">{s.show(b)}</span>
    </div>
  );
}
export function Limits({ checks }: { checks: Check[] }) {
  const order = { outside: 0, review: 1, unknown: 2, fits: 3 }, sorted = [...checks].sort((x, y) => order[x.outcome] - order[y.outcome]);
  return (
    <ul className="grid gap-x-10 gap-y-4 md:grid-cols-2">
      {sorted.map((c) => (
        <li key={c.check}>
          <div className="flex items-baseline justify-between gap-3"><span className="font-semibold">{c.check}</span><OutcomeChip o={c.outcome} /></div>
          <p className="text-soft">{c.reason}</p>
          <Ruler c={c} />
        </li>
      ))}
    </ul>
  );
}

