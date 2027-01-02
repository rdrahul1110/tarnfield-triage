// What every agent shares: the shape of an AI call, and switching to the backup AI if the first one fails.
// deno-lint-ignore no-explicit-any
export type Any = any;
export type Llm = (contents: Any[]) => Promise<{ content: Any; inTok: number; outTok: number; model?: string }>;
export type Ai = { model: string; llm: Llm };
export type Log = (action: string, detail: Record<string, unknown>) => Promise<void>;

export async function withBackup<T>(choices: Ai[], log: Log, started: (model: string) => Promise<void>, job: (ai: Ai) => Promise<T>): Promise<{ out: T; model: string }> {
  for (const [i, ai] of choices.entries()) {
    await started(ai.model);
    try { return { out: await job(ai), model: ai.model }; }
    catch (e) {
      if (i === choices.length - 1) throw e;
      await log("switched_provider", { from: ai.model, reason: String(e instanceof Error ? e.message : e).slice(0, 200) });
    }
  }
  throw new Error("No AI provider finished the job");
}

export type ToolResult = { out: Record<string, unknown>; attach?: Any[]; done?: boolean };
// The loop: the AI picks a tool, the code runs it and answers, until a tool says the job is done.
export async function runLoop(llm: Llm, firstMessage: string, useTool: (name: string, args: Any) => Promise<ToolResult>, maxSteps: number) {
  const contents: Any[] = [{ role: "user", parts: [{ text: firstMessage }] }], models = new Set<string>();
  let inTok = 0, outTok = 0;
  for (let step = 1; step <= maxSteps; step++) {
    const r = await llm(contents);
    inTok += r.inTok; outTok += r.outTok; if (r.model) models.add(r.model);
    contents.push(r.content);
    const calls = (r.content?.parts ?? []).filter((p: Any) => p.functionCall).map((p: Any) => p.functionCall);
    if (!calls.length) { contents.push({ role: "user", parts: [{ text: "Use a tool. Call finish when the job is done." }] }); continue; }
    const replies: Any[] = [], attachments: Any[] = []; let done = false;
    for (const c of calls) {
      const t = await useTool(c.name, c.args ?? {});
      if (t.attach) attachments.push(...t.attach);
      // Once the job is done, nothing sent after it may change the result.
      if (t.done) { done = true; break; }
      replies.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name: c.name, response: t.out } });
    }
    if (done) return { steps: step, inTok, outTok, models: [...models] };
    contents.push({ role: "user", parts: [...replies, ...attachments] });
  }
  throw new Error(`Stopped after ${maxSteps} steps without finishing`);
}
export function base64(b: Uint8Array) { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); }
