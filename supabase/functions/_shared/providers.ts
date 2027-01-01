// Connects the agents to the two AI providers. Gemini is the main one and OpenRouter is the backup.
// Nothing else in the code knows which provider is used.
import type { Any, Llm } from "./agent_loop.ts";

// OpenRouter writes tool descriptions slightly differently from Gemini, so translate them.
function schema(s: Any): Any {
  if (Array.isArray(s) || s === null || typeof s !== "object") return s;
  const { nullable, type, ...rest } = s;
  const out: Any = {};
  if (typeof type === "string") out.type = nullable ? [type.toLowerCase(), "null"] : type.toLowerCase();
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined) continue;
    out[k] = k === "properties" ? Object.fromEntries(Object.entries(v as Any).map(([n, x]) => [n, schema(x)])) : schema(v);
  }
  return out;
}
const translate = (tools: Any[]) => tools[0].functionDeclarations.map((f: Any) => ({ type: "function", function: { name: f.name, description: f.description, parameters: schema(f.parameters) } }));

export function toMessages(contents: Any[], system: string): Any[] {
  const out: Any[] = [{ role: "system", content: system }];
  for (const c of contents) {
    if (c.raw) { out.push(c.raw); continue; }
    const user: Any[] = [];
    for (const p of c.parts) {
      if (p.functionResponse) out.push({ role: "tool", tool_call_id: p.functionResponse.id, content: JSON.stringify(p.functionResponse.response) });
      else if (p.inlineData) user.push({ type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } });
      else if (p.text) user.push({ type: "text", text: p.text });
    }
    if (user.length) out.push({ role: "user", content: user });
  }
  return out;
}

export function openrouter(key: string, models: string[], system: string, toolList: Any[]): Llm {
  const tools = translate(toolList);
  let current = 0; // Moves to the backup model for the rest of the run if the first one breaks.
  return async (contents) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key.trim()}`, "x-title": "Tarnfield triage" },
        body: JSON.stringify({ model: models[current], messages: toMessages(contents, system).map((m) => { if (!current) return m; const { reasoning_details: _, ...rest } = m; return rest; }), tools, tool_choice: "required", max_tokens: 16000, temperature: 0 }),
      });
      const j: Any = await res.json().catch(() => ({}));
      const message = j.choices?.[0]?.message;
      if (res.ok && message) {
        const parts = (message.tool_calls ?? []).map((t: Any) => {
          try { return { functionCall: { id: t.id, name: t.function.name, args: JSON.parse(t.function.arguments || "{}") } }; }
          catch { return { functionCall: { id: t.id, name: "unreadable_request", args: {} } }; }
        });
        // Send back only what the provider needs to continue the conversation.
        const raw = { role: "assistant", content: message.content ?? "", ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}), ...(message.reasoning_details ? { reasoning_details: message.reasoning_details } : {}) };
        return { content: { role: "model", raw, parts }, inTok: j.usage?.prompt_tokens ?? 0, outTok: j.usage?.completion_tokens ?? 0, model: j.model };
      }
      const code = j.error?.code ?? res.status;
      const why = `${j.error?.message ?? "no answer"} ${JSON.stringify(j.error?.metadata?.raw ?? "")}`.slice(0, 400);
      const dailyLimit = /per-day|daily/i.test(why);
      if (!dailyLimit && (code === 429 || code >= 500 || res.ok) && attempt < 2) {
        if (code >= 500 && current < models.length - 1) current++;
        await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
        continue;
      }
      throw new Error(`OpenRouter ${code}: ${why}`);
    }
  };
}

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
