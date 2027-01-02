import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { PEOPLE, useStore } from "@/lib/store";
import { PersonPicker } from "./PersonPicker";

const Nav = ({ to, on, children }: { to: "/" | "/records" | "/policy"; on: boolean; children: ReactNode }) => <Link to={to} className={`border-b-2 py-4 font-semibold ${on ? "border-plum text-plum" : "border-transparent text-soft hover:text-ink"}`}>{children}</Link>;

export function Shell({ children }: { children: ReactNode }) {
  const { ready, person, signIn, reset } = useStore(), path = useRouterState({ select: (s) => s.location.pathname });
  if (!ready) return <div className="min-h-screen" />;
  if (!person) return <PersonPicker />;
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sheet focus:p-3">Skip to the page</a>
      <header className="sticky top-0 z-20 border-b bg-sheet">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-7 px-4 sm:px-6">
          <Link to="/" className="py-3.5 text-lg font-extrabold tracking-tight">Tarnfield</Link>
          <nav className="order-3 flex w-full gap-6 sm:order-none sm:w-auto" aria-label="Main">
            <Nav to="/" on={path === "/" || path.startsWith("/file")}>Work list</Nav>
            {(person.role === "compliance" || person.role === "chief") && <Nav to="/records" on={path.startsWith("/records")}>Records</Nav>}
            <Nav to="/policy" on={path === "/policy"}>Policy system</Nav>
          </nav>
          <label className="ml-auto flex items-center gap-2 py-2"><span className="sr-only">You are</span>
            <select value={person.id} onChange={(e) => signIn(e.target.value || null)} className="max-w-[46vw] rounded border bg-sheet px-2 py-1.5 font-semibold">
              {PEOPLE.map((p) => <option key={p.id} value={p.id}>{p.name}, {p.title}</option>)}<option value="">Sign out</option>
            </select>
          </label>
        </div>
      </header>
      <div className="bg-plum-tint"><p className="mx-auto flex max-w-[1320px] flex-wrap gap-x-4 px-4 py-1.5 text-sm text-plum-deep sm:px-6"><span>Sample data. Today is 4 January 2027 here, and no email is really sent.</span><button type="button" onClick={reset} className="font-semibold underline underline-offset-2">Start the demo again</button></p></div>
      <main id="main" className="mx-auto max-w-[1320px] px-4 py-7 sm:px-6">{children}</main>
    </div>
  );
}
