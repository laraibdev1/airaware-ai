export const bands = [
  { max: 50, label: "Good", tone: "#7fb069" },
  { max: 100, label: "Moderate", tone: "#d9c25b" },
  { max: 150, label: "Unhealthy for sensitive groups", tone: "#e09a4a" },
  { max: 200, label: "Unhealthy", tone: "#d9644a" },
  { max: 300, label: "Very unhealthy", tone: "#b0507a" },
  { max: Infinity, label: "Hazardous", tone: "#a04040" },
];

export const band = (aqi: number) => bands.find((b) => aqi <= b.max) ?? bands[bands.length - 1];

export type HourlyPoint = { t: string; v: number };

export type CleanWindow = {
  start: string;
  end: string;
  avgAqi: number;
  minAqi: number;
};

export type AqiData = {
  aqi: number | null;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  so2: number | null;
  co: number | null;
  time: string;
  timezone: string;
  history: HourlyPoint[];
  forecast: HourlyPoint[];
  cleanWindow: CleanWindow | null;
  source: string;
};

export type Group = "children" | "elderly" | "adults" | "sensitive";
export const GROUPS: Group[] = ["children", "elderly", "adults", "sensitive"];

export type CommuteMode = "walk_cycle" | "public" | "car" | "wfh";
export const COMMUTES: CommuteMode[] = ["walk_cycle", "public", "car", "wfh"];

export type Language = "en" | "hi";
export const LANGUAGES: Language[] = ["en", "hi"];

/**
 * Finds the cleanest contiguous outdoor window (default 3-hour span) in the next 24h forecast.
 */
export function findCleanWindow(forecast: HourlyPoint[], spanHours = 3): CleanWindow | null {
  const upcoming = forecast.slice(0, 24);
  if (upcoming.length === 0) return null;
  const span = Math.min(spanHours, upcoming.length);
  if (span === 1) {
    const best = upcoming.reduce((a, b) => (b.v < a.v ? b : a));
    return { start: best.t, end: best.t, avgAqi: Math.round(best.v), minAqi: Math.round(best.v) };
  }

  let bestIdx = 0;
  let bestAvg = Infinity;
  let bestMin = Infinity;

  for (let i = 0; i <= upcoming.length - span; i++) {
    const slice = upcoming.slice(i, i + span);
    const avg = slice.reduce((sum, p) => sum + p.v, 0) / span;
    if (avg < bestAvg) {
      bestAvg = avg;
      bestMin = Math.min(...slice.map((p) => p.v));
      bestIdx = i;
    }
  }

  return {
    start: upcoming[bestIdx].t,
    end: upcoming[bestIdx + span - 1].t,
    avgAqi: Math.round(bestAvg),
    minAqi: Math.round(bestMin),
  };
}

// Open-Meteo Air Quality API, US AQI scale, gases & particulates in µg/m³.
// No key required for non-commercial use; optional commercial key uses customer host.
export async function fetchAqi(lat: number, lon: number, opts?: { fresh?: boolean }): Promise<AqiData> {
  const key = process.env.AIR_QUALITY_API_KEY?.trim();
  const host = key ? "customer-air-quality-api.open-meteo.com" : "air-quality-api.open-meteo.com";
  const u = new URL(`https://${host}/v1/air-quality`);
  u.searchParams.set("latitude", String(lat));
  u.searchParams.set("longitude", String(lon));
  u.searchParams.set(
    "current",
    "us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide"
  );
  u.searchParams.set("hourly", "us_aqi");
  u.searchParams.set("past_days", "2");
  u.searchParams.set("forecast_days", "2");
  u.searchParams.set("timezone", "auto");
  if (key) u.searchParams.set("apikey", key);

  const fetchInit: RequestInit & { next?: { revalidate: number } } = {
    signal: AbortSignal.timeout(8000),
    ...(opts?.fresh ? { cache: "no-store" } : { next: { revalidate: 300 } }),
  };

  const r = await fetch(u, fetchInit);
  if (!r.ok) throw new Error(`Air quality provider returned ${r.status}`);
  const j = await r.json();

  const currentTime = typeof j.current?.time === "string" ? j.current.time : "";
  const times: string[] = Array.isArray(j.hourly?.time) ? j.hourly.time : [];
  const vals: (number | null)[] = Array.isArray(j.hourly?.us_aqi) ? j.hourly.us_aqi : [];

  const history: HourlyPoint[] = [];
  const forecast: HourlyPoint[] = [];

  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    const v = vals[i];
    if (typeof t !== "string" || typeof v !== "number" || !Number.isFinite(v)) continue;
    if (!currentTime || t <= currentTime) {
      history.push({ t, v });
    } else if (forecast.length < 24) {
      forecast.push({ t, v });
    }
  }

  return {
    aqi: j.current?.us_aqi ?? null,
    pm25: j.current?.pm2_5 ?? null,
    pm10: j.current?.pm10 ?? null,
    no2: j.current?.nitrogen_dioxide ?? null,
    o3: j.current?.ozone ?? null,
    so2: j.current?.sulphur_dioxide ?? null,
    co: j.current?.carbon_monoxide ?? null,
    time: currentTime,
    timezone: j.timezone ?? "",
    history: history.slice(-48),
    forecast,
    cleanWindow: findCleanWindow(forecast),
    source: "Open-Meteo Air Quality API (CAMS model data), US AQI scale",
  };
}
