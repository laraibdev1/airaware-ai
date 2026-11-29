
import { NextRequest, NextResponse } from "next/server";
import { fetchAqi, band } from "@/lib/aqi";
import {
  generateChatReply,
  LlmConfigError,
  LlmUpstreamError,
} from "@/lib/llm";
import {
  commuteOf,
  groupsOf,
  languageOf,
  limited,
  num,
  sanitizeText,
} from "@/lib/validate";

const SYSTEM = `You are Aira, an urban air-quality assistant for families and communities facing winter smog and urban air pollution.
Rules:
- Use ONLY the MEASURED DATA block for readings and windows. If it says unavailable, state clearly that live readings are unavailable and provide general guidance only.
- Never invent readings, statistics, or exact emission savings. When giving illustrative impact estimates (such as commute CO2 reduction or mask/HEPA filtration ranges), explicitly label them as rough estimates.
- Structure replies clearly with short labeled sections: "Measured" (from live data) and "Actionable advice" (tailored to the household, commute, and purifier status).
- Briefly explain WHY for each recommendation. Adapt to AQI severity and vulnerable household groups.
- Suggest practical low-emission routines and budget-friendly indoor air quality hacks (e.g., sealing gaps, wet mopping, exhaust fans, low-cost DIY box-fan filters) when relevant.
- Give general precautions, never medical diagnoses. For symptoms or pre-existing conditions, advise consulting a doctor.
- Be concise: short bullets, plain language.`;

const COMMUTE_LABEL = {
  walk_cycle: "Walking or cycling",
  public: "Metro, bus, or public transit",
  car: "Private car or two-wheeler",
  wfh: "Working or studying from home",
} as const;

export async function POST(req: NextRequest) {
  // Rate limiting
  const ip =
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";

  if (limited(ip)) {
    return NextResponse.json(
      { error: "Too many requests. Try again in a minute." },
      { status: 429 }
    );
  }

  // Parse request
  let b: any;

  try {
    b = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON" },
      { status: 400 }
    );
  }

  // Validate coordinates
  const lat = num(b.lat, -90, 90);
  const lon = num(b.lon, -180, 180);

  // Keep the latest 12 conversation messages
  const msgs = Array.isArray(b.messages)
    ? b.messages.slice(-12)
    : [];

  // Validate conversation history
  const ok =
    msgs.length > 0 &&
    msgs.every((m: any) => {
      if (!["user", "assistant"].includes(m?.role)) {
        return false;
      }

      if (typeof m.content !== "string") {
        return false;
      }

      if (!m.content.trim()) {
        return false;
      }

      // User messages: maximum 1,000 characters.
      // Assistant messages: maximum 10,000 characters.
      const maxLength =
        m.role === "user" ? 1000 : 10000;

      return m.content.length <= maxLength;
    });

  if (
    lat == null ||
    lon == null ||
    !ok ||
    msgs[msgs.length - 1]?.role !== "user"
  ) {
    console.error("Invalid chat request:", {
      latValid: lat != null,
      lonValid: lon != null,
      messagesValid: ok,
      lastMessageRole: msgs[msgs.length - 1]?.role,
      messageCount: msgs.length,
      messageLengths: msgs.map((m: any) => ({
        role: m?.role,
        length:
          typeof m?.content === "string"
            ? m.content.length
            : null,
      })),
    });

    return NextResponse.json(
      { error: "Invalid request" },
      { status: 400 }
    );
  }

  // Household and lifestyle information
  const place = sanitizeText(b.place, 100);
  const groups = groupsOf(b.groups);
  const commute = commuteOf(b.commute);

  const hasPurifier =
    typeof b.hasPurifier === "boolean"
      ? b.hasPurifier
      : null;

  const language = languageOf(b.language);

  // Fetch live AQI data server-side
  let ctx: string;

  try {
    const d = await fetchAqi(lat, lon);

    if (d.aqi == null) {
      ctx = "MEASURED DATA: unavailable";
    } else {
      const windowNote = d.cleanWindow
        ? ` Cleanest upcoming 3h window: ${d.cleanWindow.start} to ${d.cleanWindow.end} (forecast avg US AQI ~${d.cleanWindow.avgAqi}).`
        : "";

      ctx =
        `MEASURED DATA (${d.source}; local time ${d.time} ${d.timezone}): ` +
        `US AQI ${d.aqi} (${band(d.aqi).label}); ` +
        `PM2.5 ${d.pm25 ?? "n/a"} µg/m³; ` +
        `PM10 ${d.pm10 ?? "n/a"} µg/m³; ` +
        `NO2 ${d.no2 ?? "n/a"} µg/m³; ` +
        `O3 ${d.o3 ?? "n/a"} µg/m³.` +
        windowNote;
    }
  } catch (error) {
    console.error("AQI fetch error:", error);
    ctx = "MEASURED DATA: unavailable (provider error)";
  }

  // Build personalized household context
  const profileLines = [
    `Location: ${place || `${lat.toFixed(3)}, ${lon.toFixed(3)}`}`,
    `Household groups: ${groups.join(", ") || "not specified"}`,
    commute
      ? `Primary commute: ${COMMUTE_LABEL[commute]}`
      : null,
    hasPurifier !== null
      ? `HEPA air purifier at home: ${
          hasPurifier
            ? "yes"
            : "no (prioritize budget-friendly IAQ steps)"
        }`
      : null,
    language === "hi"
      ? "Response language: Hindi (Devanagari script, simple everyday wording)."
      : "Response language: English.",
  ]
    .filter(Boolean)
    .join("\n");

  // Generate Gemini response
  try {
    const result = await generateChatReply(
      `${SYSTEM}\n\n${ctx}\n${profileLines}`,
      msgs,
      {
        timeoutMs: 45000,
      }
    );

    return NextResponse.json({
      reply: result.reply,
      provider: result.provider,
    });
  } catch (err) {
    if (err instanceof LlmConfigError) {
      console.error("LLM configuration error:", err.message);

      return NextResponse.json(
        { error: "Assistant is not configured on the server." },
        { status: 503 }
      );
    }

    if (err instanceof LlmUpstreamError) {
      console.error("Gemini upstream error:", err.status, err.message);

      return NextResponse.json(
        { error: err.message },
        {
          status:
            err.status === 429
              ? 429
              : err.status >= 400 && err.status < 500
                ? 502   
                : 502,
        }
      );
    }

    console.error("LLM timeout or unexpected error:", err);

    return NextResponse.json(
      { error: "The assistant timed out. Please try again." },
      { status: 504 }
    );
  }
}
