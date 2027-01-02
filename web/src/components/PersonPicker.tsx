import { PEOPLE, useStore } from "@/lib/store";

const DOES: Record<string, string> = { assistant: "Settles what is missing with the broker", underwriter: "Quotes, declines or refers", senior_underwriter: "Decides files over a limit", chief: "Decides files outside the limits", compliance: "Settles sanctions matches and checks the records" };
export function PersonPicker() {
  const { signIn } = useStore();
  return (
    <main className="mx-auto grid min-h-screen max-w-[1100px] content-center gap-10 px-5 py-12 md:grid-cols-[1fr_1.15fr] md:gap-16">
      <div>
        <p className="text-lg font-extrabold tracking-tight">Tarnfield</p>
        <h1 className="mt-6 text-4xl font-extrabold tracking-tight">Every submission, ready for a decision</h1>
        <p className="mt-4 max-w-[46ch] text-lg text-soft">The agents read the broker's documents, find what is missing and write up the risk. You make the decision.</p>
        <p className="mt-6 max-w-[46ch] text-sm text-soft">This demo uses invented businesses. There is no password, so you can try each person's view.</p>
      </div>
      <div>
        <h2 className="mb-3 text-lg font-bold">Who are you today?</h2>
        <ul className="divide-y overflow-hidden rounded-md border bg-sheet">
          {PEOPLE.map((p) => <li key={p.id}><button type="button" onClick={() => signIn(p.id)} className="flex w-full flex-wrap items-baseline justify-between gap-x-4 px-5 py-3.5 text-left hover:bg-plum-tint focus-visible:-outline-offset-2"><span><span className="font-bold">{p.name}</span><span className="block text-soft">{DOES[p.role]}</span></span><span className="text-sm text-soft">{p.title}</span></button></li>)}
        </ul>
      </div>
    </main>
  );
}
