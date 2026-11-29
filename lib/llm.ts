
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

export function resolveProvider(
  env: NodeJS.ProcessEnv = process.env
): LlmProvider {
  const explicit = normalizeProvider(env.LLM_PROVIDER);

  if (explicit) return explicit;
  if (env.GEMINI_API_KEY?.trim()) return "gemini";
  if (env.GROQ_API_KEY?.trim()) return "groq";
  if (env.XAI_API_KEY?.trim()) return "grok";

  return "gemini";
}

function getProviderConfig(
  provider: LlmProvider,
  env: NodeJS.ProcessEnv
) {
  if (provider === "gemini") {
    const apiKey = env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      throw new LlmConfigError("Gemini API key is not configured.");
    }

    return {
      apiKey,
      model: env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini,
    };
  }

  if (provider === "groq") {
    const apiKey = env.GROQ_API_KEY?.trim();

    if (!apiKey) {
      throw new LlmConfigError("Groq API key is not configured.");
    }

    return {
      apiKey,
      model: env.GROQ_MODEL?.trim() || DEFAULT_MODELS.groq,
    };
  }

  const apiKey = env.XAI_API_KEY?.trim();

  if (!apiKey) {
    throw new LlmConfigError("xAI Grok API key is not configured.");
  }

  return {
    apiKey,
    model: env.XAI_MODEL?.trim() || DEFAULT_MODELS.grok,
  };
}

function clientErrorMessage(
  provider: LlmProvider,
  status: number
): string {
  const label =
    provider === "gemini"
      ? "Gemini"
      : provider === "groq"
        ? "Groq"
        : "Grok";

  if (status === 429) {
    return `${label} rate limit reached. Please try again shortly.`;
  }

  if (status === 401 || status === 403) {
    return `${label} authentication failed. Check server configuration.`;
  }

  if (status === 400 || status === 404) {
    return `${label} model configuration error. Check server settings.`;
  }

  return `${label} is temporarily unavailable.`;
}

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  timeoutMs: number
): Promise<string> {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/` +
    `${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 700,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const detail = await response
      .json()
      .then((e) => String(e?.error?.message ?? ""))
      .catch(() => "");

    console.error(
      `Gemini error ${response.status} (model=${model}): ${detail}`
    );

    throw new LlmUpstreamError(
      "gemini",
      response.status,
      clientErrorMessage("gemini", response.status)
    );
  }

  const data = await response.json();

  const parts: Array<{ text?: string }> =
    data.candidates?.[0]?.content?.parts ?? [];

  const reply = parts
    .map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!reply) {
    const reason = String(
      data.candidates?.[0]?.finishReason ?? "EMPTY"
    );

    console.error(
      `Gemini returned empty response (finishReason=${reason})`
    );

    throw new LlmUpstreamError(
      "gemini",
      502,
      "Gemini returned an empty response."
    );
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
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: 700,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const detail = await response
      .json()
      .then((e) => String(e?.error?.message ?? ""))
      .catch(() => "");

    console.error(
      `${provider} error ${response.status} (model=${model}): ${detail}`
    );

    throw new LlmUpstreamError(
      provider,
      response.status,
      clientErrorMessage(provider, response.status)
    );
  }

  const data = await response.json();

  const reply = String(
    data.choices?.[0]?.message?.content ?? ""
  ).trim();

  if (!reply) {
    throw new LlmUpstreamError(
      provider,
      502,
      `${provider} returned an empty response.`
    );
  }

  return reply;
}

async function callProvider(
  provider: LlmProvider,
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  timeoutMs: number
): Promise<string> {
  if (provider === "gemini") {
    return callGemini(
      apiKey,
      model,
      systemPrompt,
      messages,
      timeoutMs
    );
  }

  if (provider === "groq") {
    return callOpenAiCompatible(
      "groq",
      "https://api.groq.com/openai/v1/chat/completions",
      apiKey,
      model,
      systemPrompt,
      messages,
      timeoutMs
    );
  }

  return callOpenAiCompatible(
    "grok",
    "https://api.x.ai/v1/chat/completions",
    apiKey,
    model,
    systemPrompt,
    messages,
    timeoutMs
  );
}

function isRetryable(error: unknown): boolean {
  if (error instanceof LlmConfigError) return false;

  if (error instanceof LlmUpstreamError) {
    return error.status === 429 || error.status >= 500;
  }

  if (error instanceof Error) {
    return (
      error.name === "TimeoutError" ||
      error.name === "AbortError" ||
      error.name === "TypeError"
    );
  }

  return false;
}

function getFallbackProviders(
  primary: LlmProvider,
  env: NodeJS.ProcessEnv
): LlmProvider[] {
  if (primary === "gemini") {
    return env.GROQ_API_KEY?.trim() ? ["groq"] : [];
  }

  if (primary === "groq") {
    return env.GEMINI_API_KEY?.trim() ? ["gemini"] : [];
  }

  const fallbacks: LlmProvider[] = [];

  if (env.GROQ_API_KEY?.trim()) fallbacks.push("groq");
  if (env.GEMINI_API_KEY?.trim()) fallbacks.push("gemini");

  return fallbacks;
}

export async function generateChatReply(
  systemPrompt: string,
  messages: ChatMessage[],
  options?: {
    provider?: LlmProvider;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
  }
): Promise<LlmResult> {
  const env = options?.env ?? process.env;
  const primary = options?.provider ?? resolveProvider(env);

  // Keep the total time within the route's existing timeout budget.
  const totalTimeout = options?.timeoutMs ?? 20000;
  const primaryTimeout = Math.min(
    12000,
    Math.max(5000, Math.floor(totalTimeout * 0.58))
  );
  const fallbackTimeout = Math.max(
    4000,
    totalTimeout - primaryTimeout - 500
  );

  const providers = [
    primary,
    ...getFallbackProviders(primary, env),
  ];

  let lastError: unknown;

  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i];
    const isFallback = i > 0;
    const timeout = isFallback ? fallbackTimeout : primaryTimeout;

    let config;

    try {
      config = getProviderConfig(provider, env);
    } catch (error) {
      if (!isFallback) throw error;
      console.error(`Fallback ${provider} is not configured.`);
      lastError = error;
      continue;
    }

    try {
      console.log(
        `Calling ${provider} (model=${config.model}, timeout=${timeout}ms)`
      );

      const reply = await callProvider(
        provider,
        config.apiKey,
        config.model,
        systemPrompt,
        messages,
        timeout
      );

      console.log(`LLM response successful: ${provider}`);

      return {
        reply,
        provider,
        model: config.model,
      };
    } catch (error) {
      lastError = error;

      console.error(
        `${provider} request failed:`,
        error instanceof Error ? error.message : "Unknown error"
      );

      const hasFallback = i < providers.length - 1;

      if (!hasFallback || !isRetryable(error)) {
        throw error;
      }

      console.warn(
        `${provider} failed. Trying ${providers[i + 1]} fallback.`
      );
    }
  }

  if (lastError instanceof Error) throw lastError;

  throw new Error("All configured AI providers failed.");
}
