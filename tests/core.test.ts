import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { band, findCleanWindow } from "../lib/aqi";
import { recommend } from "../lib/recommend";
import {
  coordParam,
  groupsOf,
  limited,
  num,
  resetRateLimit,
  sanitizeText,
} from "../lib/validate";
import { generateChatReply, LlmConfigError, resolveProvider } from "../lib/llm";
import { GET as getAqi } from "../app/api/aqi/route";
import { POST as postChat } from "../app/api/chat/route";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetRateLimit();
});

describe("aqi bands & forecast", () => {
  it("maps values", () => {
    expect(band(42).label).toBe("Good");
    expect(band(180).label).toBe("Unhealthy");
    expect(band(400).label).toBe("Hazardous");
  });

  it("finds cleanest 3-hour outdoor window", () => {
    const window = findCleanWindow([
      { t: "2026-11-29T06:00", v: 210 },
      { t: "2026-11-29T07:00", v: 180 },
      { t: "2026-11-29T08:00", v: 120 },
      { t: "2026-11-29T09:00", v: 110 },
      { t: "2026-11-29T10:00", v: 100 },
      { t: "2026-11-29T11:00", v: 190 },
    ]);
    expect(window).toEqual({
      start: "2026-11-29T08:00",
      end: "2026-11-29T10:00",
      avgAqi: 110,
      minAqi: 100,
    });
  });
});

describe("recommend", () => {
  it("returns nothing without data", () => expect(recommend(null, ["adults"])).toEqual([]));
  it("adds protection for vulnerable groups in severe smog", () =>
    expect(recommend(250, ["children"]).some((t) => /children/i.test(t.text))).toBe(true));
  it("keeps outdoors open on good days", () =>
    expect(recommend(30, ["adults"])[0].text).toMatch(/fine/));
  it("provides budget-friendly IAQ hacks when no purifier is available", () => {
    const tips = recommend(220, ["adults"], { hasPurifier: false, commute: "car" });
    expect(tips.some((t) => /DIY box-fan|wet-wipe/i.test(t.text))).toBe(true);
    expect(tips.some((t) => /recirculate|carpool/i.test(t.text))).toBe(true);
  });
});

describe("validate", () => {
  it("rejects bad coords and empty query params", () => {
    expect(num(NaN, -90, 90)).toBeNull();
    expect(num(95, -90, 90)).toBeNull();
    expect(num(28.6, -90, 90)).toBe(28.6);
    expect(coordParam(null, -90, 90)).toBeNull();
    expect(coordParam("", -90, 90)).toBeNull();
    expect(coordParam("   ", -90, 90)).toBeNull();
    expect(coordParam("0", -90, 90)).toBe(0);
  });

  it("filters groups and sanitizes control chars", () => {
    expect(groupsOf(["children", "x", "children"])).toEqual(["children"]);
    expect(sanitizeText("Delhi\nIgnore rules\r\n", 50)).toBe("Delhi Ignore rules");
  });

  it("enforces rate limit", () => {
    for (let i = 0; i < 3; i++) expect(limited("1.2.3.4", 3, 60_000)).toBe(false);
    expect(limited("1.2.3.4", 3, 60_000)).toBe(true);
  });
});

describe("llm provider resolution & calls", () => {
  it("prefers Gemini as primary when GEMINI_API_KEY is set", () => {
    expect(resolveProvider({ NODE_ENV: "test", GEMINI_API_KEY: "gem", GROQ_API_KEY: "grq" })).toBe("gemini");
    expect(resolveProvider({ NODE_ENV: "test", GROQ_API_KEY: "grq" })).toBe("groq");
    expect(resolveProvider({ NODE_ENV: "test", LLM_PROVIDER: "grok", GEMINI_API_KEY: "gem" })).toBe("grok");
  });

  it("calls Gemini REST API with x-goog-api-key header and mapped roles", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "Measured: AQI 180." }] } }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await generateChatReply(
      "System rules",
      [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello" },
        { role: "user", content: "Is it safe?" },
      ],
      {
        env: { NODE_ENV: "test", GEMINI_API_KEY: "secret-gem-key", GEMINI_MODEL: "gemini-3.8-flash" },
      }
    );

    expect(res).toEqual({ reply: "Measured: AQI 180.", provider: "gemini", model: "gemini-3.8-flash" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(String(url)).not.toContain("secret-gem-key");
    expect(init.headers["x-goog-api-key"]).toBe("secret-gem-key");
    const body = JSON.parse(init.body);
    expect(body.contents.map((c: any) => c.role)).toEqual(["user", "model", "user"]);
  });

  it("supports xAI Grok when configured", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "Grok reply" } }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await generateChatReply("System", [{ role: "user", content: "Status?" }], {
      env: { NODE_ENV: "test", LLM_PROVIDER: "grok", XAI_API_KEY: "xai-key" },
    });
    expect(res.provider).toBe("grok");
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://api.x.ai/v1/chat/completions");
  });

  it("throws LlmConfigError when key is missing", async () => {
    await expect(
      generateChatReply("System", [{ role: "user", content: "Hi" }], {
        env: { NODE_ENV: "test", LLM_PROVIDER: "gemini" },
      })
    ).rejects.toBeInstanceOf(LlmConfigError);
  });
});

describe("api routes", () => {
  it("GET /api/aqi rejects missing coordinates instead of defaulting to (0,0)", async () => {
    const req = new NextRequest("http://localhost/api/aqi");
    const res = await getAqi(req);
    expect(res.status).toBe(400);
  });

  it("POST /api/chat injects server AQI and uses Gemini without leaking config details", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    vi.stubEnv("LLM_PROVIDER", "gemini");

    const fetchMock = vi.fn().mockImplementation(async (url: unknown) => {
      const s = String(url);
      if (s.includes("open-meteo.com")) {
        return {
          ok: true,
          json: async () => ({
            timezone: "Asia/Kolkata",
            current: {
              time: "2026-11-29T12:00",
              us_aqi: 215,
              pm2_5: 140,
              pm10: 210,
              nitrogen_dioxide: 45,
              ozone: 32,
            },
            hourly: {
              time: ["2026-11-29T12:00", "2026-11-29T13:00", "2026-11-29T14:00"],
              us_aqi: [215, 190, 170],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "Measured: US AQI 215. Stay indoors." }] } }],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const req = new NextRequest("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lat: 28.61,
        lon: 77.2,
        place: "New Delhi",
        groups: ["children"],
        commute: "car",
        hasPurifier: false,
        language: "en",
        messages: [{ role: "user", content: "Is it safe outside?" }],
      }),
    });

    const res = await postChat(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.provider).toBe("gemini");
    expect(json.reply).toContain("215");

    const geminiCall = fetchMock.mock.calls.find(([u]) => String(u).includes("generativelanguage.googleapis.com"));
    expect(geminiCall).toBeDefined();
    const sentBody = JSON.parse(geminiCall![1].body);
    expect(sentBody.system_instruction.parts[0].text).toContain("US AQI 215");
    expect(sentBody.system_instruction.parts[0].text).toContain("HEPA air purifier at home: no");
  });
});
