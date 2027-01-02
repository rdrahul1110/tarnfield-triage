// What a fact may look like. Used for what the Reader saves, what a broker answers, and what a person corrects.
export type Fact = { grp: string; item_no: number; field: string; value: string | null; document: string; needs_check: boolean };
// A correction that a person has confirmed, for example from a broker's reply.
export type Update = { grp: string; item_no: number; field: string; value: string | null; source: string };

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

export const DATE_FIELDS = new Set(["start_date", "date_of_loss", "claims_report_date", "claims_period_start"]);
export const NUMBER_FIELDS = new Set(["total_insured_value", "alcohol_share", "insured_value", "year_built", "paid", "reserved"]);
export const kindOf = (f: string) => DATE_FIELDS.has(f) ? "date" : NUMBER_FIELDS.has(f) ? "number" : "text";
export const FIELDS: Record<string, string[]> = {
  general: ["business_name", "owners", "description", "business_type", "start_date", "cover_wanted", "total_insured_value", "alcohol_sold", "alcohol_share", "closing_time", "claims_report_date", "claims_period_start"],
  location: ["address", "city", "state", "zip", "insured_value", "year_built", "construction", "sprinklers", "removed"], claim: ["date_of_loss", "description", "paid", "reserved", "status", "removed"],
};

export function badFormat(field: string, value: string): string | null {
  const k = kindOf(field);
  if (field === "closing_time" && !/^\d{1,2}(:\d{2})? ?(am|pm)$/i.test(value)) return "closing_time must look like 6:00 pm";
  if (k === "date" && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + "T00:00:00Z").toJSON()?.startsWith(value))) return `${field} must be a real date, written YYYY-MM-DD`;
  if (k === "number" && !/^-?\d+(\.\d+)?$/.test(value)) return `${field} must be a plain number, such as 7100000 or 0.18`;
  return null;
}

export type Change = { grp: string; item_no: number; field: string; value: string | null };
// Tidies a correction, then says what is wrong with it, if anything. Only a person may add a new building or claim.
export function factProblems(c: Change, facts: { grp: string; item_no: number }[], mayAdd = false): string | null {
  if (!FIELDS[c.grp]?.includes(c.field)) return `${c.field} is not a known field for ${c.grp}`;
  if (c.grp === "general") c.item_no = 0;
  else {
    const last = Math.max(0, ...facts.filter((f) => f.grp === c.grp).map((f) => f.item_no)), there = facts.some((f) => f.grp === c.grp && f.item_no === c.item_no);
    if (!there && !(mayAdd && c.item_no === last + 1)) return `There is no ${c.grp} ${c.item_no}`;
  }
  if (c.value === null) return null;
  if (kindOf(c.field) === "number") c.value = c.value.replace(/[$,\s]/g, "");
  if (c.field === "alcohol_share" && /^\d+(\.\d+)?%?$/.test(c.value) && (c.value.endsWith("%") || Number(c.value) > 1)) c.value = String(Number(c.value.replace("%", "")) / 100);
  return badFormat(c.field, c.value);
}

// The facts as short lines of text, for the agents to read.
export function factLines(facts: { grp: string; item_no: number; field: string; value: string | null; document: string }[]): string {
  const lines = new Map<string, string[]>();
  for (const f of facts) { const k = f.grp === "general" ? `general (${f.document})` : `${f.grp} ${f.item_no}`; lines.set(k, [...(lines.get(k) ?? []), `${f.field}=${f.value ?? "missing"}`]); }
  return [...lines].map(([k, v]) => `${k}: ${v.join("; ")}`).join("\n");
}
