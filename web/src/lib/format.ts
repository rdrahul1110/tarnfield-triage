import type { Action, Outcome, Result, Role, Stage } from "./types";

export const usd = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("en-US");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const day = (d: string | null) => {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : (d ?? "Not given");
};
export const time = (iso: string) => `${day(iso)}, ${iso.slice(11, 16)}`;
export const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);

export const RESULT: Record<Result, string> = { fits: "Inside every limit", review: "Needs a senior look", outside: "Outside the limits", no_result: "Can't tell yet", stopped: "With Compliance" };
export const OUTCOME: Record<Outcome, string> = { fits: "Fine", review: "Senior look", outside: "Outside", unknown: "Not known yet" };
export const STAGE: Record<Stage, string> = { ready: "Ready to decide", needs_information: "Needs information", referred: "Referred", with_compliance: "With Compliance", blocked: "Blocked", quoted: "Quoted", declined: "Declined" };
export const DONE: Record<Action | "reopen", string> = { quote: "Quoted", decline: "Declined", refer: "Referred", reopen: "Reopened" };
export const ROLE: Record<Role, string> = { assistant: "assistant", underwriter: "underwriter", senior_underwriter: "senior underwriter", chief: "Chief Underwriting Officer", compliance: "Compliance" };

const FIELD: Record<string, string> = {
  business_name: "Legal name", owners: "Owners", description: "What they do", business_type: "Type of business", cover_wanted: "Cover wanted", start_date: "Cover starts", states: "States",
  total_insured_value: "Total insured value", alcohol_sold: "Sells alcohol", alcohol_share: "Alcohol share of sales", closing_time: "Latest closing time", broker_name: "Broker", broker_company: "Broker's firm",
  claims_report_date: "Claims history issued", claims_period_start: "Claims history starts", address: "Address", city: "City", state: "State", zip: "ZIP", insured_value: "Insured value", year_built: "Built",
  construction: "Construction", sprinklers: "Sprinklers", date_of_loss: "Date", line: "Cover", paid: "Paid", reserved: "Set aside", status: "Status",
};
export const field = (f: string) => FIELD[f] ?? cap(f.replaceAll("_", " "));
export const FIELD_ORDER = Object.keys(FIELD);
export function value(f: string, v: string | null): string {
  if (v === null || v === "") return "Not given";
  if (["insured_value", "total_insured_value", "paid", "reserved"].includes(f)) return Number.isFinite(Number(v)) ? usd(v) : v;
  if (f === "alcohol_share") return `${Math.round(Number(v) * 100)}%`;
  if (["start_date", "claims_report_date", "claims_period_start", "date_of_loss"].includes(f)) return day(v);
  if (["alcohol_sold", "business_type", "sprinklers"].includes(f)) return cap(v);
  return v;
}
// "schedule_of_locations.xlsx" reads better as "Schedule of locations"
export const docName = (d: string) => cap(d.replace(/\.\w+$/, "").replaceAll("_", " "));
