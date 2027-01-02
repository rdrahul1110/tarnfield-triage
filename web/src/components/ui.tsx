// Small shared pieces.
import type { ButtonHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import { OUTCOME, RESULT } from "@/lib/format";
import type { Outcome, Result } from "@/lib/types";

const TONE = { fits: "bg-in-tint text-in", review: "bg-look-tint text-look", outside: "bg-out-tint text-out", unknown: "bg-page text-soft", no_result: "bg-page text-soft", stopped: "bg-plum-tint text-plum" } as const;
const Chip = ({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) => <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-[13px] font-semibold ${TONE[tone]}`}>{children}</span>;
export const ResultChip = ({ r }: { r: Result }) => <Chip tone={r}>{RESULT[r]}</Chip>;
export const OutcomeChip = ({ o }: { o: Outcome }) => <Chip tone={o}>{OUTCOME[o]}</Chip>;

const KIND = {
  main: "bg-plum text-white hover:bg-plum-deep disabled:bg-line disabled:text-soft",
  quiet: "border bg-sheet text-ink hover:border-plum hover:text-plum disabled:text-soft disabled:hover:border-line",
  link: "text-plum underline decoration-1 underline-offset-3 hover:text-plum-deep px-0!",
};
export const Button = ({ kind = "quiet", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof KIND }) => <button type="button" {...p} className={`min-h-10 rounded px-4 py-2 text-[15px] font-semibold transition-colors ${KIND[kind]} ${className}`} />;

export function Box({ label, hint, error, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string | undefined; error?: boolean }) {
  return (
    <label className="block">
      <span className="font-semibold">{label}</span>
      {hint && <span className="block text-sm text-soft">{hint}</span>}
      <textarea rows={3} {...p} aria-invalid={error} className={`mt-1.5 block w-full rounded border bg-sheet px-3 py-2 leading-relaxed placeholder:text-soft/70 ${error ? "border-out" : "border-soft/40"}`} />
    </label>
  );
}
export const Problem = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded bg-out-tint px-3 py-2 font-medium text-out">{children}</p>;
export const Empty = ({ title, children }: { title: string; children: ReactNode }) => <div className="px-5 py-12 text-center"><p className="font-semibold">{title}</p><p className="mx-auto mt-1 max-w-[52ch] text-soft">{children}</p></div>;
export const Section = ({ title, note, children, id }: { title: string; note?: ReactNode; children: ReactNode; id?: string }) => (
  <section id={id} className="scroll-mt-20 border-t px-5 py-6 first:border-t-0 sm:px-7">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4"><h2 className="text-lg font-bold">{title}</h2>{note && <div className="text-sm text-soft">{note}</div>}</div>
    {children}
  </section>
);
