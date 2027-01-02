// Builds the nine unusual sample files and puts them in storage, as if a broker had sent them.
import { allowed, db, must, reply } from "../_shared/setup.ts";
import { build } from "./build.ts";
import { SAMPLES } from "./samples.ts";

const TYPE: Record<string, string> = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
Deno.serve(async (req) => {
  if (!(await allowed(req))) return reply({ error: "Not allowed" }, 401);
  try {
    let files = 0;
    for (const s of SAMPLES) {
      must(await db.from("submissions").upsert({ id: s.id, received_on: "2027-01-04" }, { onConflict: "id", ignoreDuplicates: true }));
      for (const [file_name, bytes] of Object.entries(await build(s))) {
        const mime_type = TYPE[file_name.split(".").at(-1)!], storage_path = `${s.id}/${file_name}`;
        must(await db.storage.from("submissions").upload(storage_path, bytes, { contentType: mime_type, upsert: true }));
        const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)))].map((x) => x.toString(16).padStart(2, "0")).join("");
        must(await db.from("documents").upsert({ submission_id: s.id, file_name, mime_type, storage_path, sha256 }, { onConflict: "submission_id,file_name" })); files++;
      }
    }
    return reply({ submissions: SAMPLES.length, files });
  } catch (e) { return reply({ error: e instanceof Error ? e.message : String(e) }, 500); }
});
