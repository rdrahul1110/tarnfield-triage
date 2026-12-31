// The only file that knows which AI provider we use. Swapping provider means changing this file.
import { SYSTEM, TOOLS, type Llm } from "./agent.ts";

export function gemini(key: string, model: string): Llm {
  return async (contents) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, tools: TOOLS, toolConfig: { functionCallingConfig: { mode: "ANY" } } }),
      });
      if (res.ok) {
        const j = await res.json();
        const content = j.candidates?.[0]?.content;
        if (!content?.parts) throw new Error(`The model returned no answer (${j.candidates?.[0]?.finishReason ?? j.promptFeedback?.blockReason ?? "unknown"})`);
        return { content, inTok: j.usageMetadata?.promptTokenCount ?? 0, outTok: (j.usageMetadata?.candidatesTokenCount ?? 0) + (j.usageMetadata?.thoughtsTokenCount ?? 0) };
      }
      const body = (await res.text()).slice(0, 400);
      if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise((r) => setTimeout(r, 4000 * 2 ** attempt)); continue; }
      throw new Error(`Gemini ${res.status}: ${body}`);
    }
  };
}
