export type LlmProvider = "gemini" | "groq" | "grok";

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type LlmResult = {
  reply: string;
  provider: LlmProvider;
  model: string;
};

export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

export class LlmUpstreamError extends Error {
  status: number;
  provider: LlmProvider;

  constructor(provider: LlmProvider, status: number, message: string) {
    super(message);
    this.name = "LlmUpstreamError";
    this.provider = provider;
    this.status = status;
  }
}

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  gemini: "gemini-3.8-flash",
  groq: "llama-3.3-70b-versatile",
  grok: "grok-3-mini",
};

function normalizeProvider(raw: string | undefined): LlmProvider | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "gemini" || v === "google") return "gemini";
  if (v === "groq") return "groq";
  if (v === "grok" || v === "xai") return "grok";
  return null;
}

/**
 * Resolves the active LLM provider.
 * - Explicit `LLM_PROVIDER` ("gemini" | "groq" | "grok") is always respected.
 * - When unset, Google Gemini is primary if `GEMINI_API_KEY` is configured;
 *   otherwise falls back to `GROQ_API_KEY` or `XAI_API_KEY` so existing setups continue working.
 */
export function resolveProvider(env: NodeJS.ProcessEnv = process.env): LlmProvider {
  const explicit = normalizeProvider(env.LLM_PROVIDER);
  if (explicit) return explicit;
  if (env.GEMINI_API_KEY?.trim()) return "gemini";
  if (env.GROQ_API_KEY?.trim()) return "groq";
  if (env.XAI_API_KEY?.trim()) return "grok";
  return "gemini";
}

function getProviderConfig(provider: LlmProvider, env: NodeJS.ProcessEnv) {
  if (provider === "gemini") {
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) throw new LlmConfigError("Gemini API key is not configured.");
    return { apiKey, model: env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini };
  }
  if (provider === "groq") {
    const apiKey = env.GROQ_API_KEY?.trim();
    if (!apiKey) throw new LlmConfigError("Groq API key is not configured.");
    return { apiKey, model: env.GROQ_MODEL?.trim() || DEFAULT_MODELS.groq };
  }
  const apiKey = env.XAI_API_KEY?.trim();
  if (!apiKey) throw new LlmConfigError("xAI Grok API key is not configured.");
  return { apiKey, model: env.XAI_MODEL?.trim() || DEFAULT_MODELS.grok };
}

function clientErrorMessage(provider: LlmProvider, status: number): string {
  const label = provider === "gemini" ? "Gemini" : provider === "groq" ? "Groq" : "Grok";
  if (status === 429) return `${label} rate limit reached. Please wait a moment and try again.`;
  if (status === 401 || status === 403) return `${label} authentication failed. Please check server configuration.`;
  if (status === 400 || status === 404) return `${label} model configuration error. Please check server settings.`;
  return "The AI assistant is temporarily unavailable. Please try again.";
}

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  timeoutMs: number
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 900,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!r.ok) {
    const detail = await r.json().then((e) => String(e?.error?.message ?? "")).catch(() => "");
    console.error(`Gemini error ${r.status} (model=${model}): ${detail}`);
    throw new LlmUpstreamError("gemini", r.status, clientErrorMessage("gemini", r.status));
  }

  const j = await r.json();
  const parts: Array<{ text?: string }> = j.candidates?.[0]?.content?.parts ?? [];
  const reply = parts.map((p) => p.text ?? "").join("").trim();
  if (!reply) {
    const reason = String(j.candidates?.[0]?.finishReason ?? "EMPTY");
    console.error(`Gemini returned empty response (finishReason=${reason})`);
    throw new LlmUpstreamError("gemini", 502, "The assistant could not generate a response for that query.");
  }
  return reply;
}

async function callOpenAiCompatible(
  provider: "groq" | "grok",
  endpoint: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  timeoutMs: number
): Promise<string> {
  const r = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: 900,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!r.ok) {
    const detail = await r.json().then((e) => String(e?.error?.message ?? "")).catch(() => "");
    console.error(`${provider} error ${r.status} (model=${model}): ${detail}`);
    throw new LlmUpstreamError(provider, r.status, clientErrorMessage(provider, r.status));
  }

  const j = await r.json();
  const reply = String(j.choices?.[0]?.message?.content ?? "").trim();
  if (!reply) {
    throw new LlmUpstreamError(provider, 502, "The assistant returned an empty response.");
  }
  return reply;
}

/**
 * Sends chat messages to the configured LLM provider (Google Gemini primary, Groq/Grok supported).
 */
export async function generateChatReply(
  systemPrompt: string,
  messages: ChatMessage[],
  options?: { provider?: LlmProvider; env?: NodeJS.ProcessEnv; timeoutMs?: number }
): Promise<LlmResult> {
  const env = options?.env ?? process.env;
  const provider = options?.provider ?? resolveProvider(env);
  const timeoutMs = options?.timeoutMs ?? 20000;
  const { apiKey, model } = getProviderConfig(provider, env);

  const reply =
    provider === "gemini"
      ? await callGemini(apiKey, model, systemPrompt, messages, timeoutMs)
      : provider === "groq"
      ? await callOpenAiCompatible(
          "groq",
          "https://api.groq.com/openai/v1/chat/completions",
          apiKey,
          model,
          systemPrompt,
          messages,
          timeoutMs
        )
      : await callOpenAiCompatible(
          "grok",
          "https://api.x.ai/v1/chat/completions",
          apiKey,
          model,
          systemPrompt,
          messages,
          timeoutMs
        );

  return { reply, provider, model };
}
