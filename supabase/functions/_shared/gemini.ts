// Connects the agent to Google Gemini. This is the main model. It can also read page images, so scans work too.
// The agent speaks this format natively, so almost nothing needs translating here.
// Each question has a time limit, because the free service sometimes takes a long time to reply.
import type { Any, Llm } from "./agent_loop.ts";

export function gemini(key: string, model: string, system: string, tools: Any[]): Llm {
  return async (contents) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        signal: AbortSignal.timeout(60_000),
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, tools, toolConfig: { functionCallingConfig: { mode: "ANY" } } }),
      });
      if (res.ok) {
        const j = await res.json();
        const content = j.candidates?.[0]?.content; // Kept whole, because Gemini needs its own notes sent back.
        if (!content?.parts) throw new Error(`The model returned no answer (${j.candidates?.[0]?.finishReason ?? j.promptFeedback?.blockReason ?? "unknown"})`);
        return { content, inTok: j.usageMetadata?.promptTokenCount ?? 0, outTok: (j.usageMetadata?.candidatesTokenCount ?? 0) + (j.usageMetadata?.thoughtsTokenCount ?? 0), model: j.modelVersion ?? model };
      }
      const body = (await res.text()).slice(0, 400);
      if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise((r) => setTimeout(r, 4000 * 2 ** attempt)); continue; }
      throw new Error(`Gemini ${res.status}: ${body}`);
    }
  };
}
