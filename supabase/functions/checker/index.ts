// Runs the Checker agent and records what people do with its work. Nothing here sends a real email.
import { aiChoices, allowed, callRules, CORS, db, must, reply, signedIn } from "../_shared/setup.ts";
import { type Any, type Log, withBackup } from "../_shared/agent_loop.ts";
import { currentFacts } from "../_shared/current_facts.ts";
import { factLines, factProblems } from "../_shared/facts.ts";
import { compose, leftOut, type Job, JOBS, PROMPT_VERSION, runChecker, type Input } from "./agent.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const OPEN = ["draft", "sent"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  const inside = await allowed(req), who = inside ? null : await signedIn(req).catch(() => null);
  if (!inside && !who) return reply({ error: "Choose who you are first" }, 401);
  if (who?.role === "compliance") return reply({ error: "An assistant or underwriter works with the broker" }, 403);
  const b: Any = await req.json().catch(() => ({})), id = String(b.submission_id ?? "");
  try {
    const sub = must(await db.from("submissions").select("id, business_name").eq("id", id).maybeSingle());
    if (!sub) return reply({ error: "No such submission" }, 404);
    const latest = must(await db.from("current_queue").select("id, run_id, status, result, gaps").eq("submission_id", id).maybeSingle());
    if (!latest) return reply({ error: "The rules have not judged this file yet" }, 409);
    // A possible sanctions match is never discussed with the broker. Only Compliance may act on it.
    if (latest.result === "stopped") {
      await note(id, "system", "checker", "refused", { action: b.action, reason: "Possible sanctions match" });
      return reply({ error: "This file is with Compliance, so nobody may contact the broker about it" }, 409);
    }
    const person = who?.name ?? String(b.person ?? "").trim();
    const last = must(await db.from("decisions").select("action, person").eq("submission_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle());
    if (["quote", "decline"].includes(last?.action)) return reply({ error: `${last!.person} has already decided this file. Reopen it first` }, 409);
    if (b.action !== "check" && !person) return reply({ error: "Say which person is doing this" }, 400);

    if (b.action === "check") {
      const settled = must(await db.from("questions").select("topic").eq("submission_id", id).in("status", OPEN))!.map((q) => q.topic);
      const gaps = (latest.gaps as Any[]).filter((g) => !settled.includes(g.item));
      if (!gaps.length) return reply({ nothing_to_do: true, reason: latest.gaps.length ? "Every gap already has an open question" : "The rules found no gaps" });
      return await start(id, sub.business_name, latest, "gaps", { gaps });
    }
    if (b.action === "ask") {
      if (!String(b.text ?? "").trim()) return reply({ error: "Type a question first" }, 400);
      await note(id, "person", person, "typed_question", { text: b.text });
      return await start(id, sub.business_name, latest, "ask", { rough: String(b.text) }, { person });
    }
    if (b.action === "reply") {
      const text = String(b.text ?? "").trim();
      if (!text) return reply({ error: "The reply is empty" }, 400);
      const open = must(await db.from("questions").select("id, question, topic").eq("submission_id", id).eq("status", "sent").eq("who", "broker").order("created_at"))!;
      if (!open.length) return reply({ error: "No questions are waiting for the broker" }, 409);
      // Sending the same reply again retries it, instead of saving it twice.
      const earlier = must(await db.from("broker_replies").select("id, number, body").eq("submission_id", id).order("number", { ascending: false }))!;
      const again = earlier[0]?.body === text ? earlier[0] : null, n = again?.number ?? (earlier[0]?.number ?? 0) + 1;
      const r = again ?? must(await db.from("broker_replies").insert({ submission_id: id, number: n, body: text, added_by: person }).select("id").single())!;
      await note(id, "person", person, again ? "broker_reply_retried" : "broker_reply_added", { reply_id: r.id, number: n });
      return await start(id, sub.business_name, latest, "reply", { reply: text, open }, { reply_id: r.id, number: n });
    }
    if (b.action === "send") {
      const e = must(await db.from("emails").select("*").eq("id", b.email_id).eq("submission_id", id).maybeSingle());
      if (!e || e.status !== "draft") return reply({ error: "That draft is not waiting to be sent" }, 409);
      const body = String(b.body ?? e.body);
      // If a question was cut or reworded, the person says which. Only what the broker really got counts as asked.
      const asked = must(await db.from("questions").select("id, question").in("id", e.question_ids).eq("status", "draft"))!, gone = leftOut(body, asked), removed: string[] | null = Array.isArray(b.removed) ? b.removed.map(String) : null;
      if (gone.length && !removed) return reply({ error: "Some questions are no longer in the email. Say which were removed. The others count as reworded", not_found: gone }, 409);
      const sent = asked.filter((q) => !removed?.includes(q.id)).map((q) => q.id);
      must(await db.from("emails").update({ status: "sent", sent_body: body, sent_by: person, sent_at: new Date().toISOString() }).eq("id", e.id));
      must(await db.from("questions").update({ status: "sent" }).in("id", sent));
      if (removed?.length) must(await db.from("questions").update({ status: "closed", closed_by: person, closed_at: new Date().toISOString() }).in("id", asked.filter((q) => removed.includes(q.id)).map((q) => q.id)));
      await note(id, "person", person, "email_sent", { email_id: e.id, kind: e.kind, edited: body !== e.body, questions_removed: removed ?? [] });
      return reply({ sent: true, note: "Recorded as sent. This demo does not send real email" });
    }
    if (b.action === "decide_updates") {
      // Nothing is confirmed by default. The person must say yes or no.
      if (typeof b.accept !== "boolean") return reply({ error: "Say whether to accept or reject these changes" }, 400);
      const ids: string[] = b.update_ids ?? [], status = b.accept ? "confirmed" : "rejected";
      const done = must(await db.from("fact_updates").update({ status, decided_by: person, decided_at: new Date().toISOString() }).eq("submission_id", id).eq("status", "proposed").in("id", ids).select("grp, item_no, field, value"))!;
      if (!done.length) return reply({ error: "None of those changes are waiting for a decision" }, 409);
      await note(id, "person", person, `changes_${status}`, { changes: done });
      return reply({ [status]: done.length, rules: status === "confirmed" ? await callRules(id) : null });
    }
    if (b.action === "correct") {
      // A person fixes a fact directly, for example after looking something up.
      const rows = (b.changes ?? []).map((c: Any) => ({ submission_id: id, grp: c.grp, item_no: c.item_no ?? 0, field: c.field, value: c.value === null ? null : String(c.value), quote: c.why ?? null, source: `corrected by ${person}`, status: "confirmed", decided_by: person, decided_at: new Date().toISOString() }));
      if (!rows.length || rows.some((r: Any) => !r.quote)) return reply({ error: "Every correction needs a reason" }, 400);
      const now = await currentFacts(id, latest.run_id), wrong = rows.map((r: Any) => factProblems(r, now, true)).filter(Boolean);
      if (wrong.length) return reply({ error: wrong.join(". ") }, 400);
      must(await db.from("fact_updates").insert(rows));
      await note(id, "person", person, "facts_corrected", { changes: rows.map((r: Any) => ({ grp: r.grp, item_no: r.item_no, field: r.field, value: r.value, why: r.quote })) });
      return reply({ corrected: rows.length, rules: await callRules(id) });
    }
    if (b.action === "close_question" || b.action === "reopen_question") {
      if (!b.reason) return reply({ error: "Give a reason" }, 400);
      const to = b.action === "close_question" ? "closed" : "sent";
      const q = must(await db.from("questions").update({ status: to, closed_by: to === "closed" ? person : null, closed_at: to === "closed" ? new Date().toISOString() : null }).eq("id", b.question_id).eq("submission_id", id).select("id").maybeSingle());
      if (!q) return reply({ error: "No such question" }, 404);
      await note(id, "person", person, b.action, { question_id: q.id, reason: b.reason });
      return reply({ status: to });
    }
    return reply({ error: "Unknown action" }, 400);
  } catch (e) { return reply({ error: e instanceof Error ? e.message : String(e) }, 500); }
});

const note = async (submission_id: string, actor_type: string, actor: string, action: string, detail: Record<string, unknown>) => { must(await db.from("logbook").insert({ submission_id, actor_type, actor, action, detail })); };

async function start(id: string, business: string, latest: Any, job: Job, extra: Partial<Input>, ctx: Any = {}) {
  const run = must(await db.from("agent_runs").insert({ submission_id: id, agent: `checker_${job}`, model: "not chosen yet", prompt_version: PROMPT_VERSION }).select("id").single())!;
  EdgeRuntime.waitUntil(work(id, business, latest, job, extra, ctx, run.id));
  return reply({ run_id: run.id }, 202);
}

async function work(id: string, business: string, latest: Any, job: Job, extra: Partial<Input>, ctx: Any, run_id: string) {
  const log: Log = (action, detail) => note(id, "agent", "checker", action, { run_id, ...detail });
  try {
    const rows = must(await db.from("documents").select("*").eq("submission_id", id).order("file_name"))!;
    const docs = await Promise.all(rows.map(async (d) => { const f = await db.storage.from("submissions").download(d.storage_path); if (f.error) throw new Error(f.error.message); return { ...d, bytes: new Uint8Array(await f.data.arrayBuffer()) }; }));
    const facts = await currentFacts(id, latest.run_id);
    const broker = facts.find((f) => f.field === "broker_name" && f.value)?.value ?? null;
    const asked = must(await db.from("questions").select("question").eq("submission_id", id).eq("who", "broker").in("status", ["draft", "sent", "answered"]))!.map((q) => q.question);
    const input: Input = { job, docs, business, facts: factLines(facts), items: [...new Set(facts.filter((f) => f.grp !== "general").map((f) => `${f.grp} ${f.item_no}`))], asked: job === "reply" ? [] : asked, ...extra };
    const { out, model } = await withBackup(aiChoices(JOBS[job].system, JOBS[job].tools), log, async (model) => {
      must(await db.from("agent_runs").update({ model }).eq("id", run_id)); await log("started", { model, job, prompt: PROMPT_VERSION });
    }, (ai) => runChecker(input, ai.llm, log));

    const add = async (q: Any) => must(await db.from("questions").insert({ submission_id: id, run_id, ...q }).select("id, question").single())!;
    const ready: { id: string; question: string }[] = []; let kind = "first";
    if (job === "gaps") {
      for (const f of out.findings!) {
        const g = out.gaps.find((x: Any) => x.id === f.gap)!;
        const q = await add({ topic: g.item, who: f.who === "nobody" ? "assistant" : f.who, raised_by: "checker", question: f.question || `Please confirm: ${f.finding}`, finding: f.finding, document: f.document, quote: f.quote, status: "draft" });
        if (f.who === "broker") ready.push(q);
      }
    } else if (job === "ask") {
      const a = out.asked!;
      if (a.already_answered) await add({ topic: "Underwriter question", who: "broker", raised_by: ctx.person, question: extra.rough, finding: a.finding, document: a.document, quote: a.quote, answer: a.answer, status: "answered" });
      else { kind = "underwriter"; ready.push(await add({ topic: "Underwriter question", who: "broker", raised_by: ctx.person, question: a.question, finding: a.finding, document: a.document, quote: a.quote, status: "draft" })); }
    } else {
      kind = "follow_up";
      // The broker has replied, so a reminder that is still a draft no longer makes sense.
      must(await db.from("emails").update({ status: "discarded" }).eq("submission_id", id).eq("kind", "reminder").eq("status", "draft"));
      for (const a of out.reading!.answers) {
        const q = out.questions.find((x: Any) => x.ref === a.question)!;
        if (a.state === "promised") { must(await db.from("questions").update({ answer: a.answer, answer_quote: a.quote, reply_id: ctx.reply_id }).eq("id", q.id)); continue; } // Still open. The reminder rule takes over.
        if (a.state !== "not_answered") must(await db.from("questions").update({ answer: a.answer, answer_quote: a.quote, reply_id: ctx.reply_id, status: "answered" }).eq("id", q.id));
        if (a.updates?.length) must(await db.from("fact_updates").insert(a.updates.map((u: Any) => ({ submission_id: id, reply_id: ctx.reply_id, question_id: q.id, grp: u.grp, item_no: u.item_no, field: u.field, value: u.value, quote: u.quote, source: `broker_reply_${ctx.number}.txt`, status: "proposed" }))));
        if (a.state !== "answered") {
          // The old question makes way for one that asks only for what is left.
          if (a.state === "not_answered") must(await db.from("questions").update({ status: "replaced" }).eq("id", q.id));
          ready.push(await add({ topic: q.topic, who: "broker", raised_by: "checker", question: a.follow_up, parent_id: q.id, finding: a.state === "partly" ? `Partly answered: ${a.answer}` : "The reply did not answer this", status: "draft" }));
        }
      }
      must(await db.from("broker_replies").update({ new_points: out.reading!.new_points }).eq("id", ctx.reply_id));
    }
    if (ready.length && out.email) must(await db.from("emails").insert({ submission_id: id, run_id, kind, subject: out.email.subject, body: compose(broker, out.email.opening, ready.map((q) => q.question)), question_ids: ready.map((q) => q.id) }));
    must(await db.from("agent_runs").update({ status: "done", model: out.models.join(", ") || model, steps: out.steps, input_tokens: out.inTok, output_tokens: out.outTok, finished_at: new Date().toISOString() }).eq("id", run_id));
    await log("finished", { job, broker_questions: ready.length, steps: out.steps });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.from("agent_runs").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", run_id);
    await log("failed", { error });
  }
}
