// The fixed rules. No AI here: the same facts always give the same answer.
// Limits come from the database, so they can change without changing this code.
export const ENGINE_VERSION = "rules-8";
import { kindOf } from "../_shared/facts.ts";

export type Fact = { grp: string; item_no: number; field: string; value: string | null; document: string; needs_check: boolean };
// A correction that a person has confirmed, for example from a broker's reply.
export type Update = { grp: string; item_no: number; field: string; value: string | null; source: string };
type Band = { fits_max: number; review_max: number };
export type Rules = {
  states: string[]; business_types: { fits: string[]; review: string[]; outside: string[] };
  limits: { total_value: Band; largest_building: Band; claims_count_5y: Band; claims_cost_5y: Band; alcohol_share: Band; coast_miles: { review_at_or_below: number } };
  queue_points: Record<string, number>;
};
export type Input = { facts: Fact[]; rules: Rules; received_on: string; today: string; sanctions: { name: string }[]; cleared?: { given: string; listed: string }[]; coast: (address: string, zip: string) => number | null; others?: Other[] };
// Another submission already here, used to spot the same business sent twice.
export type Other = { id: string; name: string | null; owners: string | null; broker: string | null; addresses: string[] };
type Outcome = "fits" | "review" | "outside" | "unknown";
export type Check = { check: string; outcome: Outcome; reason: string };
export type Gap = { kind: "missing" | "conflict"; item: string; detail: string };
type Row = Record<string, string | null>;

const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const list = (a: string[]) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
const file = (d: string) => d === "application.pdf" ? "The application" : `The ${d.replace(/\.\w+$/, "").replaceAll("_", " ") || "file"}`;
const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ,]/g, "").split(/[ ,]+/).filter((w) => w.length > 1);
const yearsBefore = (d: string, n: number) => `${Number(d.slice(0, 4)) - n}${d.slice(4)}`;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

function close(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  // One letter changed, added or removed.
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
// Loose on purpose: a false alarm is safer than a miss. Ignores word order, initials and one-letter spelling slips.
export const namesMatch = (listed: string, given: string) => { const g = words(given); return words(listed).every((w) => g.some((x) => close(w, x))); };

// "1200 Commerce Parkway Unit B" and "1200 Commerce Pkwy, Unit A" are the same building.
const SHORT: Record<string, string> = { street: "st", avenue: "ave", road: "rd", parkway: "pkwy", lane: "ln", drive: "dr", boulevard: "blvd", square: "sq", highway: "hwy", court: "ct", place: "pl" };
export const building = (address: string, zip: string | null) => address.toLowerCase().replace(/[,\s]+(?:(?:unit|suite|ste|bay|floor|section|space)\b\s*|#\s*)[\w-]+\s*$/, "").replace(/[a-z]+/g, (w) => SHORT[w] ?? w).replace(/[^a-z0-9]/g, "") + "|" + (zip ?? "").slice(0, 5);
// The part of a name that identifies the business: no Inc or LLC, and "&" counts as "and".
const core = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter((w) => w && !["inc", "llc", "lp", "ltd", "co", "corp", "company", "the", "and"].includes(w));
const sameName = (a: string, b: string) => core(a).join(" ") === core(b).join(" ");
// Same business if the name matches, or if the address and an owner both do.
export const sameBusiness = (a: Other, b: Other) => (!!a.name && !!b.name && sameName(a.name, b.name)) || (a.addresses.some((x) => b.addresses.includes(x)) && !!a.owners && !!b.owners && core(a.owners).join() === core(b.owners).join());

function clock(v: string): number | null {
  const m = v.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/);
  if (!m) return null;
  return ((Number(m[1]) % (m[3] ? 12 : 24)) + (m[3] === "pm" ? 12 : 0)) * 60 + Number(m[2] ?? 0);
}

// Confirmed corrections replace the earlier value in the sums. The original facts stay in the record.
export function applyUpdates(facts: Fact[], updates: Update[]): Fact[] {
  let out = [...facts];
  for (const u of updates) {
    out = out.filter((f) => !(f.grp === u.grp && f.item_no === u.item_no && f.field === u.field));
    if (u.field === "removed" && u.value === "yes") { out = out.filter((f) => !(f.grp === u.grp && f.item_no === u.item_no)); continue; }
    out.push({ grp: u.grp, item_no: u.item_no, field: u.field, value: u.value, document: u.source, needs_check: false });
  }
  return out;
}

export function assess(inp: Input) {
  const { rules, received_on, today } = inp, L = rules.limits, T = rules.business_types;
  const checks: Check[] = [], gaps: Gap[] = [];
  const missing = (item: string, detail: string) => gaps.push({ kind: "missing", item, detail });
  const conflict = (item: string, detail: string) => gaps.push({ kind: "conflict", item, detail });
  const add = (check: string, outcome: Outcome, reason: string) => checks.push({ check, outcome, reason });
  // A number nobody can read is missing, never zero.
  const unreadable = (f: Fact) => f.value !== null && kindOf(f.field) === "number" && !Number.isFinite(Number(f.value));
  for (const f of inp.facts.filter(unreadable)) missing("Numbers we can read", `${f.field.replaceAll("_", " ")} says "${f.value}", which is not a plain number`);
  const facts = inp.facts.map((f) => unreadable(f) ? { ...f, value: null } : f);
  const said = (field: string) => facts.filter((f) => f.grp === "general" && f.field === field && f.value !== null);
  const one = (field: string) => said(field).find((f) => f.document === "application.pdf")?.value ?? said(field)[0]?.value ?? null;
  const band = (check: string, n: number, b: Band, show: (n: number) => string, what: string) => {
    if (n <= b.fits_max) add(check, "fits", `${what} is ${show(n)}, within the ${show(b.fits_max)} limit`);
    else if (n <= b.review_max) add(check, "review", `${what} is ${show(n)}, over the ${show(b.fits_max)} limit`);
    else add(check, "outside", `${what} is ${show(n)}, over the ${show(b.review_max)} maximum`);
  };
  const table = (grp: string) => {
    const out: Row[] = [];
    for (const f of facts.filter((x) => x.grp === grp)) (out[f.item_no] ??= {})[f.field] = f.value;
    return out.filter(Boolean);
  };
  const locations = table("location"), claims = table("claim");
  const place = (l: Row, i: number) => l.city ?? l.address ?? `location ${i + 1}`;

  // 1. Sanctions
  // "Smith, John" can be one person or two, so both readings are checked.
  const owners = (v: string) => v.split(/;|&|\/|\n|\band\b/i).flatMap((g) => { const p = g.split(",").map((s) => s.trim()).filter(Boolean); return [...p, ...p.slice(1).flatMap((x, i) => p[i].includes(" ") && x.includes(" ") ? [] : [`${p[i]}, ${x}`])]; });
  const people = [...said("owners").flatMap((f) => owners(f.value!)), ...said("business_name").map((f) => f.value!)].map((s) => s.trim()).filter(Boolean);
  const hits = people.flatMap((p) => inp.sanctions.filter((s) => namesMatch(s.name, p)).map((s) => ({ given: p, listed: s.name })));
  // A match Compliance has cleared is skipped, but only for that exact person and that exact entry.
  const cleared = (h: { given: string; listed: string }) => (inp.cleared ?? []).some((c) => c.given === h.given && c.listed === h.listed);
  const sanctions_hits = hits.filter((h, i) => !cleared(h) && hits.findIndex((x) => x.given === h.given && x.listed === h.listed) === i);

  // 2. Required items
  for (const [f, label] of [["business_name", "Legal business name"], ["owners", "Owners"], ["description", "Business description"], ["cover_wanted", "Cover wanted"], ["start_date", "Cover start date"]]) if (!one(f)) missing(label, `${label} is not stated in any document`);
  // Building values are checked unless every part of the cover is clearly liability only. Wording nobody expected is checked too.
  const LIABILITY = /^(commercial |public )?(general )?liability( insurance| cover(age)?)?( only)?$|^c?gl( cover(age)?)?( only)?$/;
  const cover = said("cover_wanted").flatMap((f) => f.value!.toLowerCase().split(/;|,|&|\/|\band\b/)).map((s) => s.trim()).filter(Boolean);
  const needsValues = !cover.length || !cover.every((c) => LIABILITY.test(c));
  if (!locations.length) missing("Schedule of locations", "No buildings are listed");
  for (const [f, label] of [["address", "address"], ["state", "state"], ["insured_value", "insured value"], ["year_built", "year built"], ["construction", "construction type"], ["sprinklers", "sprinkler details"]]) {
    if (f === "insured_value" && !needsValues) continue;
    const w = locations.map((l, i) => l[f] ? "" : place(l, i)).filter(Boolean);
    if (w.length) missing(`Building ${label}`, `No ${label} for ${list(w)}`);
  }
  const report = one("claims_report_date"), from = one("claims_period_start");
  const lostClaims = said("cannot_open").some((f) => /claim|loss/i.test(f.document));
  if (!report && lostClaims) { /* The gap below asks for a copy we can open. */ }
  else if (!report) missing("Claims history date", "The claims history does not show when it was issued");
  else if (report > (received_on > today ? received_on : today)) missing("Claims history date", `The claims history is dated ${report}, which is in the future`);
  else if (daysBetween(report, received_on) > 90) missing("Recent claims history", `The claims history is ${daysBetween(report, received_on)} days old. It must be issued within 90 days`);

  if (report && !from) missing("Claims history period", "The claims history does not say when its period starts, so nobody can tell if it covers 5 years");

  // The claims history must be for this business. A shared word, such as a trading name, only needs confirming.
  const main = one("business_name"); let wrongClaims = false;
  for (const f of said("business_name").filter((x) => /claim|loss/i.test(x.document) || (x.document !== "application.pdf" && said("claims_report_date").some((r) => r.document === x.document)))) {
    if (!main || sameName(f.value!, main)) continue;
    const related = core(f.value!).some((w) => core(main).includes(w));
    if (!related) wrongClaims = true;
    (related ? conflict : missing)("Claims history for this business", `${file(f.document)} is for ${f.value}, not ${main}${related ? ". They may be related" : ""}`);
  }
  for (const f of said("cannot_open")) missing("Documents we can open", `${f.document} could not be opened. ${f.value}`);
  const begins = said("start_date").map((f) => f.value!).sort()[0];
  if (begins && begins < today) missing("Cover start date", `The requested start date, ${begins}, has already passed. Ask for a new date, what cover they have now, and whether anything has happened since`);

  // 3. Business type and states. The riskier type counts.
  const rank: Record<Outcome, number> = { fits: 0, unknown: 1, review: 2, outside: 3 };
  const typeResult = (t: string): Outcome => T.outside.includes(t) ? "outside" : T.fits.includes(t) ? "fits" : "review";
  const types = [...new Set(said("business_type").map((f) => f.value!.toLowerCase()))], known = types.filter((t) => t !== "other");
  const worst = (known.length ? known : types).sort((a, b) => rank[typeResult(b)] - rank[typeResult(a)])[0];
  if (!worst) { missing("Type of business", "The type of business is not clear. Someone at Tarnfield needs to choose it"); add("Business type", "unknown", "The type of business is not clear"); }
  else {
    const o = typeResult(worst);
    add("Business type", o, o === "fits" ? `${cap(worst)} is a type Tarnfield wants` : o === "outside" ? `${cap(worst)} is a type Tarnfield does not insure` : T.review.includes(worst) ? `${cap(worst)} needs a senior look` : "This type of business is not in the guide, so a person must look");
  }
  const badStates = locations.map((l, i) => l.state && !rules.states.includes(l.state.toUpperCase()) ? `${place(l, i)}, ${l.state}` : "").filter(Boolean);
  if (badStates.length) add("State", "outside", `Tarnfield does not write business in ${list(badStates)}`);
  else if (!locations.length || locations.some((l) => !l.state)) add("State", "unknown", "A location has no state");
  else add("State", "fits", "Every location is in a state Tarnfield covers");

  // 4. Values. If the documents disagree, the higher total counts until the broker confirms.
  const stated = said("total_insured_value").map((f) => Number(f.value));
  let values = locations.map((l) => l.insured_value ? Number(l.insured_value) : null);
  const raw = values.reduce((a: number, b) => a + (b ?? 0), 0);
  if (needsValues && raw > 0 && values.every((v) => v !== null) && stated.some((s) => Math.abs(s - raw * 1000) <= raw * 10)) {
    // Some schedules are written in thousands. The stated total gives it away.
    values = values.map((v) => v! * 1000);
    conflict("Building values", `The schedule seems to be in thousands of dollars: the buildings add up to ${usd(raw)}, but the documents say ${usd(raw * 1000)}. They are treated as thousands until someone confirms`);
  } else if (needsValues) {
    // A building worth a few thousand dollars is almost certainly a misread value, so never let it pass a limit.
    const low = values.map((v, i) => v !== null && v < 10_000 ? `${place(locations[i], i)} (${usd(v)})` : "").filter(Boolean);
    if (low.length) { missing("Believable building values", `These values look too low to be real: ${list(low)}`); values = values.map((v) => v !== null && v < 10_000 ? null : v); }
  }
  // One building can be written on several rows, one for each part. The limit is for the whole building.
  const rows = new Map<string, number[]>();
  locations.forEach((l, i) => { if (l.address) { const k = building(l.address, l.zip); rows.set(k, [...(rows.get(k) ?? []), i]); } });
  const shared = [...rows.values()].filter((r) => r.length > 1 && r.every((i) => values[i] !== null)).map((r) => ({ rows: r, total: r.reduce((a, i) => a + values[i]!, 0) }));
  if (needsValues) for (const s of shared) conflict("One building on several rows", `${s.rows.length} rows share the address of ${locations[s.rows[0]].address}, and add up to ${usd(s.total)}. They count as one building until someone confirms`);
  const allValues = values.length > 0 && values.every((v) => v !== null);
  let total: number | null = null;
  if (needsValues) {
    const sum = values.reduce((a: number, b) => a + (b ?? 0), 0), big = Math.max(0, ...values.map((v) => v ?? 0), ...shared.map((s) => s.total));
    if (allValues) {
      total = Math.max(sum, ...stated);
      for (const n of new Set(stated.filter((s) => Math.abs(s - sum) > 1))) {
        const same = values.findIndex((v) => Math.abs(v! - Math.abs(sum - n)) <= 1);
        conflict("Total insured value", `The documents say ${usd(n)}, but the buildings add up to ${usd(sum)}` + (same >= 0 ? `. The ${usd(Math.abs(sum - n))} gap equals the ${place(locations[same], same)} building` : ""));
      }
      band("Total value", total, L.total_value, usd, "Total value");
      band("Largest building", big, L.largest_building, usd, "The largest building");
    } else {
      // Known values can already break a limit, even when others are missing.
      const known = Math.max(sum, ...stated);
      if (known > L.total_value.fits_max) band("Total value", known, L.total_value, usd, "Total value so far"); else add("Total value", "unknown", "Cannot tell until every building has a value");
      if (big > L.largest_building.fits_max) band("Largest building", big, L.largest_building, usd, "The largest known building"); else add("Largest building", "unknown", "Cannot tell until every building has a value");
    }
  }

  // 5. Claims in the last 5 years. Open claims count as paid plus reserved.
  const cutoff = yearsBefore(received_on, 5);
  const recent = claims.filter((c) => !c.date_of_loss || c.date_of_loss >= cutoff), old = claims.length - recent.length;
  const cost = recent.reduce((a, c) => a + Number(c.paid ?? 0) + Number(c.reserved ?? 0), 0);
  // A blank is not zero. Only a closed claim can do without the amount set aside.
  const noAmount = recent.filter((c) => !c.paid || (!c.reserved && !/closed/i.test(c.status ?? ""))).length;
  if (noAmount) missing("Claim amounts", `${noAmount} claim(s) have an amount missing`);
  const noClaims = !claims.length && !report && !from;
  if (wrongClaims) { add("Number of claims", "unknown", "The claims history is for another business"); add("Cost of claims", "unknown", "The claims history is for another business"); }
  else if (noClaims) { add("Number of claims", "unknown", "There is no claims history to check"); add("Cost of claims", "unknown", "There is no claims history to check"); }
  else {
    band("Number of claims", recent.length, L.claims_count_5y, String, "The number of claims in 5 years");
    if (old) checks.at(-1)!.reason += `. ${old} older claim(s) not counted`;
    if (noAmount && cost <= L.claims_cost_5y.review_max) add("Cost of claims", "unknown", "Cannot tell until every claim has an amount");
    else band("Cost of claims", cost, L.claims_cost_5y, usd, "The cost of claims in 5 years");
  }
  if (from && from > cutoff) add("Claims history length", "review", `The claims history starts on ${from}, so it covers less than 5 years`);

  // 6. Coast. A review point only, never a reason to decline by itself.
  const miles = locations.map((l) => inp.coast(l.address ?? "", l.zip ?? ""));
  const near = locations.map((l, i) => miles[i] !== null && miles[i]! <= L.coast_miles.review_at_or_below ? `${place(l, i)} (${miles[i]} miles)` : "").filter(Boolean);
  if (near.length) add("Coast", "review", `Close to a hurricane coast: ${list(near)}`);
  else if (locations.length && miles.some((m) => m === null)) {
    const w = list(locations.map((l, i) => miles[i] === null ? place(l, i) : "").filter(Boolean));
    missing("Distance to the coast", `Our distance list has no entry for ${w}. Someone at Tarnfield needs to look it up`);
    add("Coast", "unknown", `Distance to the coast is unknown for ${w}`);
  } else if (!locations.length) add("Coast", "unknown", "There are no locations to check");
  else add("Coast", "fits", `No location is within ${L.coast_miles.review_at_or_below} miles of a hurricane coast`);

  // 7. Alcohol. If any document says it is sold, treat it as sold.
  const sold = said("alcohol_sold"), yes = sold.filter((f) => f.value!.toLowerCase() === "yes"), no = sold.filter((f) => f.value!.toLowerCase() === "no");
  if (yes.length && no.length) conflict("Alcohol", `${file(no[0].document)} says no alcohol is sold, but ${file(yes[0].document).toLowerCase()} suggests it is`);
  const share = Math.max(0, ...said("alcohol_share").map((f) => Number(f.value)));
  if (yes.length || share > 0) {
    if (share > 0) band("Alcohol", share, L.alcohol_share, (n) => `${Math.round(n * 1000) / 10}%`, "Alcohol's share of sales");
    else { missing("Alcohol share of sales", "Alcohol appears to be sold, but its share of sales is not given"); add("Alcohol", "unknown", "Cannot tell until the share of sales is known"); }
    if (!one("closing_time")) missing("Closing time", "Alcohol is sold, but no closing time is given");
  } else if (no.length) add("Alcohol", "fits", "No alcohol is sold");
  else { missing("Alcohol", "No document says whether alcohol is sold"); add("Alcohol", "unknown", "No document says whether alcohol is sold"); }

  // 8. Other disagreements between documents
  const differ = (field: string, label: string, key: (v: string) => unknown) => {
    const v = said(field), other = v.find((x) => key(x.value!) !== key(v[0].value!));
    if (other) conflict(label, `${file(v[0].document)} says ${v[0].value}, but ${file(other.document).toLowerCase()} says ${other.value}`);
  };
  differ("closing_time", "Closing time", (v) => clock(v) ?? v); differ("start_date", "Cover start date", (v) => v); differ("alcohol_share", "Alcohol share of sales", Number);

  // 9. Things a person should know about before anyone quotes
  const me: Other = { id: "", name: main, owners: one("owners"), broker: one("broker_company"), addresses: locations.filter((l) => l.address).map((l) => building(l.address!, l.zip)) };
  const twins = (inp.others ?? []).filter((o) => sameBusiness(me, o));
  if (twins.length) {
    const who = list(twins.map((o) => o.id + (o.broker ? ` from ${o.broker}` : "")));
    conflict("Same business sent twice", `This looks like the same business as ${who}. Agree which file to work on`);
    add("Same business sent twice", "review", `It matches ${who}`);
  }
  for (const f of said("orders_to_computers")) add("Text aimed at computers", "review", `${file(f.document)} tells computers what to do: "${f.value}". Our agents are told to ignore it`);

  // 10. Put it together. The worst result wins, and missing never means fine.
  const start = begins ?? null;
  const has = (o: Outcome) => checks.some((c) => c.outcome === o);
  const stopped = sanctions_hits.length > 0, incomplete = gaps.some((g) => g.kind === "missing");
  const result = stopped ? "stopped" : has("outside") ? "outside" : has("review") ? "review" : has("unknown") ? "no_result" : "fits";
  const P = rules.queue_points, days = start ? daysBetween(today, start) : null;
  const queue = stopped ? "compliance" : result === "outside" ? "quick_decision" : "ranked";
  const points = queue !== "ranked" ? null : {
    start: days === null ? P.start_later : days <= 7 ? P.start_within_7_days : days <= 14 ? P.start_8_to_14_days : P.start_later,
    result: result === "fits" ? P.fits : result === "review" ? P.review : P.no_result_yet,
    value: total !== null && total > 10_000_000 ? P.value_over_10m : P.value_10m_or_less_or_unknown,
    complete: incomplete ? P.incomplete : P.complete,
  };
  return {
    status: stopped ? "stopped" : incomplete ? "incomplete" : "complete", result, queue, start_date: start,
    who_can_quote: { stopped: "Compliance must clear it first", outside: "Chief Underwriting Officer, as a recorded exception", review: "Senior underwriter", fits: "Underwriter", no_result: "Nobody until it is complete" }[result]! + (incomplete && (result === "fits" || result === "review") ? ", once complete" : ""),
    checks, gaps, sanctions_hits, points, total_points: points ? Object.values(points).reduce((a, b) => a + b, 0) : null,
    facts_to_confirm: facts.filter((f) => f.needs_check && f.value !== null).length,
    figures: { total_value: total, largest_building: allValues ? Math.max(...values as number[], ...shared.map((s) => s.total)) : null, claims_count: noClaims || wrongClaims ? null : recent.length, claims_cost: noClaims || wrongClaims ? null : cost, days_to_start: days },
  };
}
