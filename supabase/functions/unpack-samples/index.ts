// Unpacks a zip of submissions from file storage. It takes only the submission folders, never an answer key.
import { createClient } from "npm:@supabase/supabase-js@2";
import { unzipSync } from "npm:fflate@0.8.2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const WANTED = /(?:^|\/)submissions\/([ST]\d{2})\/([a-z_]+\.(pdf|xlsx))$/;

Deno.serve(async (req) => {
  const token = req.headers.get("x-run-token") ?? "";
  if (!token || (await db.rpc("check_run_token", { t: token })).data !== true) return new Response("Not allowed", { status: 401 });
  const { zip: zipName = "Tarnfield_sample_submissions.zip" } = await req.json().catch(() => ({}));
  const zip = await db.storage.from("submissions").download(String(zipName));
  if (zip.error) return new Response(zip.error.message, { status: 404 });
  const files = unzipSync(new Uint8Array(await zip.data.arrayBuffer()), { filter: (f) => WANTED.test(f.name) });
  const errors: string[] = [], ids = new Set<string>();
  for (const [name, bytes] of Object.entries(files)) {
    const [, submission_id, file_name, ext] = name.match(WANTED)!;
    if (!ids.has(submission_id)) {
      const r = await db.from("submissions").upsert({ id: submission_id, received_on: "2027-01-04" }, { onConflict: "id", ignoreDuplicates: true });
      if (r.error) errors.push(`${submission_id}: ${r.error.message}`);
      ids.add(submission_id);
    }
    const mime_type = ext === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const storage_path = `${submission_id}/${file_name}`;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
    const sha256 = [...digest].map((x) => x.toString(16).padStart(2, "0")).join("");
    for (const r of [
      await db.storage.from("submissions").upload(storage_path, bytes, { contentType: mime_type, upsert: true }),
      await db.from("documents").upsert({ submission_id, file_name, mime_type, storage_path, sha256 }, { onConflict: "submission_id,file_name" }),
    ]) if (r.error) errors.push(`${storage_path}: ${r.error.message}`);
  }
  return new Response(JSON.stringify({ submissions: ids.size, files: Object.keys(files).length, errors }), { headers: { "content-type": "application/json" } });
});
