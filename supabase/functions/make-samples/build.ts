// Turns the plain sample data into real PDF and Excel files, like the ones a broker would send.
import { PDFDocument, StandardFonts } from "npm:pdf-lib@1.17.1";
import ExcelJS from "npm:exceljs@4.4.0";
import type { Sample } from "./samples.ts";

const usd = (n: number) => "$" + n.toLocaleString("en-US");
async function pdf(title: string, lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), page = doc.addPage([612, 792]), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText(title, { x: 50, y: 730, size: 16, font: bold });
  lines.forEach((l, i) => page.drawText(l, { x: 50, y: 695 - i * 20, size: 10, font }));
  return await doc.save();
}
const wrap = (s: string, n = 95) => s.split(" ").reduce<string[]>((a, w) => { const l = a.at(-1)!; if ((l + " " + w).length > n) a.push(w); else a[a.length - 1] = l ? `${l} ${w}` : w; return a; }, [""]);

export async function build(s: Sample): Promise<Record<string, Uint8Array>> {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet("Locations");
  sheet.addRow(["Loc", "Address", "City", "State", "ZIP", "Insured value", "Year built", "Construction", "Sprinklers", ...(s.extraCell ? ["Remarks"] : [])]);
  s.buildings.forEach((b, i) => sheet.addRow([i + 1, ...b, ...(s.extraCell && i === 0 ? [s.extraCell] : [])]));
  const files: Record<string, Uint8Array> = {
    "application.pdf": await pdf("Commercial insurance application", [`Legal business name: ${s.business}`, `Owners: ${s.owner}`, `What the business does: ${s.does}`, "Cover wanted: Commercial property and general liability", `Requested start date: ${s.start}`, `Total insured value: ${usd(s.buildings.reduce((a, b) => a + b[4], 0))}`, "Is alcohol sold? No", `Latest closing time: ${s.closes}`, `Broker: ${s.broker.join(", ")}`]),
    "schedule.xlsx": new Uint8Array(await book.xlsx.writeBuffer() as ArrayBuffer),
  };
  const text = new TextEncoder();
  if (s.cannotOpen) { files["cover_note.docx"] = text.encode("A Word file. This system does not open Word files."); files["loss_run.pdf"] = text.encode("This is not a real PDF. It stands in for a damaged file."); return files; }
  files["cover_email.pdf"] = await pdf("New submission", [`From: ${s.broker.join(", ")}`, "Received: 01/04/2027", ...wrap(s.note)]);
  files["loss_run.pdf"] = await pdf("Loss run", [`Insured: ${s.lossRunFor ?? s.business}`, "Report date: 12/18/2026", "Period covered: 01/01/2020 to 12/18/2026", "Date of loss | Cover | Description | Paid | Reserved | Status",
    ...(s.claims.length ? s.claims.map((c) => [c[0], c[1], c[2], usd(c[3]), usd(c[4]), c[5]].join(" | ")) : ["No losses reported for this period."])]);
  return files;
}
