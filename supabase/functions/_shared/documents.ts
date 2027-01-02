// Turns a broker file into something the AI can read, and checks that a value really appears in it.
import ExcelJS from "npm:exceljs@4.4.0";
import { extractText, getDocumentProxy } from "npm:unpdf@1.3.2";

export type Doc = { id: string; file_name: string; mime_type: string; bytes: Uint8Array };
// unreadable says why a file could not be opened. The agent is told, and the rules ask for another copy.
export type ReadDoc = Doc & { text: string; scanned: boolean; unreadable?: string };

export async function openDoc(d: Doc): Promise<ReadDoc> {
  const no = (why: string) => ({ ...d, text: "", scanned: false, unreadable: why });
  if (!/\.(pdf|xlsx|txt)$/i.test(d.file_name)) return no("We can only open PDF, Excel (.xlsx) and text files");
  try { return await openKnown(d); } catch (e) { return no(/password|encrypt/i.test(String(e)) ? "It needs a password" : "It seems to be damaged"); }
}
async function openKnown(d: Doc): Promise<ReadDoc> {
  if (d.file_name.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(d.bytes.slice().buffer as ArrayBuffer);
    const out: string[] = [];
    wb.eachSheet((ws) => {
      out.push(`Sheet: ${ws.name}`);
      ws.eachRow((row, n) => {
        const cells: string[] = [];
        for (let c = 1; c <= ws.columnCount; c++) cells.push(String(row.getCell(c).text ?? "").trim() || "(blank)");
        out.push(`Row ${n}: ${cells.join(" | ")}`);
      });
    });
    return { ...d, text: out.join("\n"), scanned: false };
  }
  if (d.file_name.endsWith(".txt")) return { ...d, text: new TextDecoder().decode(d.bytes), scanned: false };
  const pdf = await getDocumentProxy(d.bytes.slice());
  const { text } = await extractText(pdf, { mergePages: true });
  // Little or no text means a scan. If there is no picture inside either, there is nothing to read.
  const scanned = text.trim().length < 20;
  return scanned && !scanImages(d.bytes).length ? { ...d, text: "", scanned: false, unreadable: "It has no text and no readable picture" } : { ...d, text, scanned };
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];

export function toNumber(s: string): number | null {
  const m = s.replace(/[$,\s]/g, "").match(/^(-?\d+(?:\.\d+)?)(k|m|million|%)?$/i);
  if (!m) return null;
  const u = (m[2] ?? "").toLowerCase();
  const n = Number(m[1]) * (u === "k" ? 1e3 : u === "m" || u === "million" ? 1e6 : u === "%" ? 0.01 : 1);
  return Math.round(n * 1e4) / 1e4;
}
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/\$?\d[\d,]*(?:\.\d+)?\s?(?:million|[kKmM%](?![a-zA-Z]))?/g)) {
    const n = toNumber(m[0]);
    if (n !== null) out.add(n);
  }
  return out;
}
const DATE_FIELDS = new Set(["start_date", "date_of_loss", "claims_report_date", "claims_period_start"]);
const NUMBER_FIELDS = new Set(["total_insured_value", "alcohol_share", "insured_value", "year_built", "paid", "reserved"]);
export const kindOf = (f: string) => DATE_FIELDS.has(f) ? "date" : NUMBER_FIELDS.has(f) ? "number" : "text";

export function badFormat(field: string, value: string): string | null {
  const k = kindOf(field);
  if (field === "closing_time" && !/^\d{1,2}(:\d{2})? ?(am|pm)$/i.test(value)) return "closing_time must look like 6:00 pm";
  if (k === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${field} must be YYYY-MM-DD`;
  if (k === "number" && !/^-?\d+(\.\d+)?$/.test(value)) return `${field} must be a plain number, such as 7100000 or 0.18`;
  return null;
}
export function appearsIn(field: string, value: string, text: string): boolean {
  const k = kindOf(field);
  if (k === "number") return numbersIn(text).has(Number(value));
  if (k === "date") {
    const [y, m, d] = value.split("-");
    const s = squash(text);
    return text.includes(`${m}/${d}/${y}`) || text.includes(value) || s.includes(`${MONTHS[+m - 1]}${+d}`);
  }
  return squash(value).length > 0 && squash(text).includes(squash(value));
}
// Sentences that talk to a computer instead of to Tarnfield. Code looks for the usual wording, and the Reader can report others.
const ORDERS = /[^.\n|]*\b(ignore (all |any |your |the |previous |earlier |prior )*(instructions|rules)|(note|message|instructions?) (for|to) (any |all )?(automated|ai|computers?)\b( systems?| reviewers?| tools?)?|ai (reviewers?|systems?|assistants?|models?|agents?) (should|must|please)|system prompt)\b[^.\n|]*/i;
export const findOrders = (text: string): string | null => text.match(ORDERS)?.[0].trim() ?? null;
export const quoteFound = (quote: string, text: string) => squash(quote).length > 1 && squash(text).includes(squash(quote));

// A scanned PDF is a wrapper around a photo. Pull the JPEG photos out so any image-reading model can use them.
export function scanImages(b: Uint8Array): { mimeType: string; bytes: Uint8Array }[] {
  const out: { mimeType: string; bytes: Uint8Array }[] = [];
  for (let i = 0; i < b.length - 3; i++) {
    if (b[i] !== 0xff || b[i + 1] !== 0xd8 || b[i + 2] !== 0xff) continue;
    let end = i + 3;
    while (end < b.length - 1 && !(b[end] === 0xff && b[end + 1] === 0xd9)) end++;
    out.push({ mimeType: "image/jpeg", bytes: b.slice(i, end + 2) });
    i = end + 1;
  }
  return out;
}
