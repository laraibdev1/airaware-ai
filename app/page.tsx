"use client";

import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  Bus,
  Clock,
  Home,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Sprout,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from "lucide-react";
import {
  band,
  COMMUTES,
  GROUPS,
  type AqiData,
  type CommuteMode,
  type Group,
  type Language,
} from "@/lib/aqi";
import { recommend, type Tip } from "@/lib/recommend";
import { Button, Card, CardTitle, cn, Input } from "@/components/ui";

type Loc = { name: string; lat: number; lon: number };
type Msg = { role: "user" | "assistant"; content: string; provider?: string };

const PROMPTS: Record<Language, string[]> = {
  en: [
    "Is it safe to go outside right now?",
    "How can I protect my children during smog?",
    "What budget-friendly indoor air hacks work without a purifier?",
    "How do I lower my commute emissions today?",
  ],
  hi: [
    "क्या अभी बाहर जाना सुरक्षित है?",
    "स्मॉग में बच्चों को कैसे बचाएं?",
    "बिना एयर प्यूरीफायर के घर की हवा कैसे साफ रखें?",
    "आज कम प्रदूषण वाला सफर कैसे चुनें?",
  ],
};

const LABEL: Record<Group, string> = {
  children: "Children",
  elderly: "Elderly",
  adults: "Adults",
  sensitive: "Sensitive people",
};

const COMMUTE_LABELS: Record<CommuteMode, string> = {
  walk_cycle: "Walk / Cycle",
  public: "Metro / Bus",
  car: "Car / Bike",
  wfh: "Home / Remote",
};

const ICON: Record<Tip["area"], typeof Wind> = {
  Outdoors: Wind,
  Commute: Bus,
  Indoors: Home,
  Energy: Zap,
};

const SCALE = [
  ["#7fb069", 50],
  ["#d9c25b", 50],
  ["#e09a4a", 50],
  ["#d9644a", 50],
  ["#b0507a", 100],
  ["#a04040", 200],
] as const;

// Badge label shown next to "Ask Aira".
// "groq" is mapped to Gemini so the badge never shows the old provider name.
const PROVIDER_NAME: Record<string, string> = {
  gemini: "Google Gemini",
  groq: "Google Gemini",
};

/** Formats Open-Meteo city-local ISO strings ("YYYY-MM-DDTHH:MM") without browser timezone drift. */
function fmtCityTime(t: string, opts: Intl.DateTimeFormatOptions): string {
  if (!t) return "";
  const normalized = t.length === 16 ? `${t}:00Z` : t.endsWith("Z") ? t : `${t}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return t;
  return d.toLocaleString([], { ...opts, timeZone: "UTC" });
}

function renderFormattedLines(text: string) {
  const lines = text.split(/\r?\n/);
  return lines.map((line, lineIdx) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={lineIdx} className="h-2" />;

    const isBullet = /^[-*•]\s+/.test(trimmed);
    const content = isBullet ? trimmed.replace(/^[-*•]\s+/, "") : line;
    const segments = content.split(/(\*\*[^*]+\*\*)/g);

    const rendered = segments.map((seg, i) => {
      if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4) {
        return (
          <strong key={i} className="font-semibold text-foreground">
            {seg.slice(2, -2)}
          </strong>
        );
      }
      return <Fragment key={i}>{seg}</Fragment>;
    });

    if (isBullet) {
      return (
        <div key={lineIdx} className="flex gap-2 pl-1">
          <span aria-hidden className="text-primary">•</span>
          <span>{rendered}</span>
        </div>
      );
    }
    return <p key={lineIdx}>{rendered}</p>;
  });
}

function Gauge({ aqi, tone, label }: { aqi: number; tone: string; label: string }) {
  const p = Math.min(Math.max(aqi, 0), 500) / 500;
  return (
    <div className="relative w-44 sm:w-48 shrink-0" role="img" aria-label={`US AQI ${aqi} out of 500, ${label}`}>
      <svg viewBox="0 0 200 110" className="w-full">
        <path
          d="M20 100 A80 80 0 0 1 180 100"
          pathLength="1"
          fill="none"
          stroke="hsl(150 10% 16%)"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M20 100 A80 80 0 0 1 180 100"
          pathLength="1"
          fill="none"
          stroke={tone}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${p} 1`}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="text-4xl sm:text-5xl font-semibold leading-none" style={{ color: tone }}>
          {aqi}
        </div>
        <div className="text-xs text-muted-foreground mt-1">US AQI (0–500)</div>
      </div>
    </div>
  );
}

function ScaleBar({ aqi }: { aqi: number }) {
  return (
    <div className="relative pt-3">
      <div className="flex h-2 overflow-hidden rounded-full" aria-hidden>
        {SCALE.map(([c, w]) => (
          <div key={c} style={{ background: c, width: `${w / 5}%`, opacity: 0.85 }} />
        ))}
      </div>
      <div
        className="absolute top-0 -translate-x-1/2 h-0 w-0 border-x-[5px] border-x-transparent border-t-[7px] border-t-foreground"
        style={{ left: `${Math.min(Math.max(aqi, 0), 500) / 5}%` }}
        aria-hidden
      />
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>0</span>
        <span>100</span>
        <span>200</span>
        <span>300</span>
        <span>500</span>
      </div>
    </div>
  );
}

function Trend({ h, tone }: { h: AqiData["history"]; tone: string }) {
  const gradId = useId();
  if (h.length < 2) return <p className="text-sm text-muted-foreground">No history available.</p>;
  const max = Math.max(...h.map((p) => p.v), 100) * 1.1;
  const X = (i: number) => (i / (h.length - 1)) * 300;
  const Y = (v: number) => 70 - (v / max) * 66;
  const line = h.map((p, i) => `${X(i)},${Y(p.v)}`).join(" ");
  const peak = h.reduce((a, b) => (b.v > a.v ? b : a));

  return (
    <figure>
      <svg
        role="img"
        aria-label={`AQI over ${h.length} hours: from ${h[0].v} to ${h[h.length - 1].v}, peak ${peak.v}`}
        viewBox="0 0 300 74"
        className="w-full h-28"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={tone} stopOpacity=".28" />
            <stop offset="1" stopColor={tone} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[50, 100, 150, 200, 300]
          .filter((v) => v < max)
          .map((v) => (
            <line
              key={v}
              x1="0"
              x2="300"
              y1={Y(v)}
              y2={Y(v)}
              stroke="hsl(150 10% 20%)"
              strokeDasharray="2 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        <polygon points={`0,74 ${line} 300,74`} fill={`url(#${gradId})`} />
        <polyline
          points={line}
          fill="none"
          stroke={tone}
          strokeWidth="1.8"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      </svg>
      <figcaption className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>{fmtCityTime(h[0].t, { weekday: "short", hour: "numeric" })}</span>
        <span>Peak {Math.round(peak.v)}</span>
        <span>{fmtCityTime(h[h.length - 1].t, { weekday: "short", hour: "numeric" })}</span>
      </figcaption>
    </figure>
  );
}

export default function Page() {
  const [loc, setLoc] = useState<Loc | null>(null);
  const [data, setData] = useState<AqiData | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const [q, setQ] = useState("");
  const [found, setFound] = useState<Loc[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);

  const [groups, setGroups] = useState<Group[]>(["adults"]);
  const [commute, setCommute] = useState<CommuteMode>("public");
  const [hasPurifier, setHasPurifier] = useState(false);
  const [language, setLanguage] = useState<Language>("en");

  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatErr, setChatErr] = useState("");
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingIdx(null);
  }, []);

  const toggleSpeak = (idx: number, text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speakingIdx === idx) {
      stopSpeech();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ""));
    utterance.lang = language === "hi" ? "hi-IN" : "en-US";
    utterance.onend = () => setSpeakingIdx(null);
    utterance.onerror = () => setSpeakingIdx(null);
    setSpeakingIdx(idx);
    window.speechSynthesis.speak(utterance);
  };

  const load = useCallback(
    async (l: Loc, opts?: { fresh?: boolean; keepChat?: boolean }) => {
      if (!opts?.keepChat) {
        setMsgs([]);
        setChatErr("");
        stopSpeech();
      }
      setLoc(l);
      setBusy(true);
      setErr("");
      try {
        const qs = `lat=${l.lat}&lon=${l.lon}${opts?.fresh ? "&fresh=1" : ""}`;
        const r = await fetch(`/api/aqi?${qs}`);
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Could not load air quality.");
        setData(j);
      } catch (e: unknown) {
        setData(null);
        setErr(e instanceof Error ? e.message : "Could not load air quality.");
      } finally {
        setBusy(false);
      }
    },
    [stopSpeech]
  );

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchBusy) return;
    setErr("");
    setSearchBusy(true);
    try {
      const r = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setFound([]);
        return setErr(j.error || "City search failed.");
      }
      setFound(j.results ?? []);
      if (!j.results?.length) setErr("No matching city found.");
    } catch {
      setErr("City search is unavailable right now.");
    } finally {
      setSearchBusy(false);
    }
  };

  const detect = () => {
    if (!navigator.geolocation) {
      setErr("Geolocation is not supported. Search for a city instead.");
      return;
    }
    setGeoBusy(true);
    setErr("");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGeoBusy(false);
        const lat = Number(p.coords.latitude.toFixed(4));
        const lon = Number(p.coords.longitude.toFixed(4));
        setFound([]);
        load({ name: `Your location (${lat.toFixed(2)}, ${lon.toFixed(2)})`, lat, lon });
      },
      () => {
        setGeoBusy(false);
        setErr("Location permission denied. Search for a city instead.");
      },
      { timeout: 10000 }
    );
  };

  const ask = async (text: string) => {
    if (!loc || !text.trim() || chatBusy) return;
    const next: Msg[] = [...msgs, { role: "user", content: text.trim().slice(0, 1000) }];
    setMsgs(next);
    setInput("");
    setChatBusy(true);
    setChatErr("");
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: loc.lat,
          lon: loc.lon,
          place: loc.name,
          groups,
          commute,
          hasPurifier,
          language,
          messages: next.map(({ role, content }) => ({ role, content })),
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Assistant failed.");
      setMsgs([...next, { role: "assistant", content: j.reply, provider: j.provider }]);
    } catch (e: unknown) {
      setChatErr(e instanceof Error ? e.message : "Assistant failed.");
    } finally {
      setChatBusy(false);
      setTimeout(() => endRef.current?.scrollIntoView({ block: "end" }), 50);
    }
  };

  const b = data?.aqi != null ? band(data.aqi) : null;
  const tips = recommend(data?.aqi ?? null, groups, { commute, hasPurifier });
  const latestProvider = [...msgs].reverse().find((m) => m.provider)?.provider;
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

  return (
    <div className="min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-6 sm:py-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
              <Sprout size={22} aria-hidden />
            </div>
            <div>
              <h1 className="text-xl font-semibold leading-tight">AirAware AI</h1>
              <p className="text-sm text-muted-foreground">
                Smog-aware family routines grounded in live urban air quality data.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2" role="group" aria-label="Assistant language">
            {(["en", "hi"] as const).map((lang) => (
              <Button
                key={lang}
                variant="chip"
                pressed={language === lang}
                onClick={() => setLanguage(lang)}
              >
                {lang === "en" ? "English" : "हिन्दी"}
              </Button>
            ))}
          </div>
        </header>

        <Card aria-label="Choose location" className="space-y-3 p-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            <form onSubmit={search} role="search" className="flex flex-1 min-w-0 sm:min-w-[260px] gap-2">
              <label htmlFor="city" className="sr-only">
                City
              </label>
              <Input
                id="city"
                autoComplete="off"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                maxLength={80}
                placeholder="Search a city, e.g. Delhi, Patna, Lahore"
              />
              <Button type="submit" disabled={searchBusy || q.trim().length < 2}>
                {searchBusy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Search size={16} aria-hidden />}
                <span>Search</span>
              </Button>
            </form>
            <Button variant="outline" onClick={detect} disabled={geoBusy} className="w-full sm:w-auto">
              {geoBusy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <MapPin size={16} aria-hidden />}
              <span>{geoBusy ? "Locating…" : "Use my location"}</span>
            </Button>
          </div>

          {found.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Matching cities">
              {found.map((c) => (
                <li key={`${c.name}-${c.lat}-${c.lon}`}>
                  <Button
                    variant="chip"
                    onClick={() => {
                      setFound([]);
                      load(c);
                    }}
                  >
                    {c.name}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {err && (
            <p role="alert" className="text-sm text-orange-300">
              {err}
            </p>
          )}
        </Card>

        {!loc && (
          <Card className="py-12 sm:py-14 text-center">
            <Wind className="mx-auto text-primary" aria-hidden />
            <p className="mt-3 font-medium">Where are you breathing today?</p>
            <p className="mt-1 text-sm text-muted-foreground max-w-md mx-auto">
              Search a city or share your location to inspect live pollutants, the cleanest outdoor window, and tailored guidance.
            </p>
          </Card>
        )}

        {loc && (
          <div className="grid gap-6 lg:grid-cols-5">
            <div className="space-y-6 lg:col-span-3">
              {data?.aqi != null && data.aqi >= 151 && b && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-3 rounded-lg border border-orange-400/40 bg-orange-950/30 p-4 text-sm text-orange-100"
                >
                  <AlertTriangle size={18} className="mt-0.5 shrink-0 text-orange-300" aria-hidden />
                  <div>
                    <p className="font-semibold">
                      High Pollution Alert · {b.label} (US AQI {data.aqi})
                    </p>
                    <p className="mt-0.5 text-xs text-orange-200/90">
                      Limit outdoor exertion, keep windows closed during evening smog peaks, and wear a well-fitted N95/FFP2 mask outdoors.
                    </p>
                  </div>
                </div>
              )}

              <Card aria-label="Air quality now" aria-busy={busy}>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 min-w-0">
                    <MapPin size={16} className="shrink-0 text-primary" aria-hidden />
                    <span className="truncate">{loc.name}</span>
                  </CardTitle>
                  <Button
                    variant="ghost"
                    onClick={() => load(loc, { fresh: true, keepChat: true })}
                    aria-label="Refresh air quality"
                  >
                    <RefreshCw size={16} className={busy ? "animate-spin" : ""} />
                  </Button>
                </div>

                {data && data.aqi != null && b ? (
                  <>
                    <div className="mt-4 flex flex-wrap items-center gap-6">
                      <Gauge aqi={data.aqi} tone={b.tone} label={b.label} />
                      <div className="flex-1 min-w-[200px] space-y-3">
                        <span
                          className="inline-block rounded-full px-3 py-1 text-sm font-medium"
                          style={{ background: `${b.tone}26`, color: b.tone }}
                        >
                          {b.label}
                        </span>
                        <dl className="grid grid-cols-2 gap-2.5 text-sm">
                          <div className="rounded-md bg-muted p-2.5">
                            <dt className="text-xs text-muted-foreground">PM2.5</dt>
                            <dd className="text-base sm:text-lg font-semibold">
                              {data.pm25 ?? "n/a"}
                              <span className="ml-1 text-xs font-normal text-muted-foreground">µg/m³</span>
                            </dd>
                          </div>
                          <div className="rounded-md bg-muted p-2.5">
                            <dt className="text-xs text-muted-foreground">PM10</dt>
                            <dd className="text-base sm:text-lg font-semibold">
                              {data.pm10 ?? "n/a"}
                              <span className="ml-1 text-xs font-normal text-muted-foreground">µg/m³</span>
                            </dd>
                          </div>
                          <div className="rounded-md bg-muted p-2.5">
                            <dt className="text-xs text-muted-foreground">NO₂</dt>
                            <dd className="text-base font-semibold">
                              {data.no2 ?? "n/a"}
                              <span className="ml-1 text-xs font-normal text-muted-foreground">µg/m³</span>
                            </dd>
                          </div>
                          <div className="rounded-md bg-muted p-2.5">
                            <dt className="text-xs text-muted-foreground">Ozone (O₃)</dt>
                            <dd className="text-base font-semibold">
                              {data.o3 ?? "n/a"}
                              <span className="ml-1 text-xs font-normal text-muted-foreground">µg/m³</span>
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </div>

                    <div className="mt-5">
                      <ScaleBar aqi={data.aqi} />
                    </div>

                    {data.cleanWindow && (
                      <div className="mt-4 flex items-start gap-3 rounded-md border bg-muted/40 p-3 text-sm">
                        <Clock size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
                        <div>
                          <p className="font-medium">
                            Cleanest upcoming 3h window:{" "}
                            {fmtCityTime(data.cleanWindow.start, { weekday: "short", hour: "numeric", minute: "2-digit" })}
                            {" – "}
                            {fmtCityTime(data.cleanWindow.end, { hour: "numeric", minute: "2-digit" })}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Forecast average US AQI ~{data.cleanWindow.avgAqi} ({band(data.cleanWindow.avgAqi).label}). Plan essential errands or brief ventilation then.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="mt-5">
                      <p className="mb-1 text-sm text-muted-foreground">Last 48 hours</p>
                      <Trend h={data.history} tone={b.tone} />
                    </div>

                    <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
                      Source: {data.source}. Updated{" "}
                      {fmtCityTime(data.time, { weekday: "short", hour: "numeric", minute: "2-digit" })} (
                      {data.timezone || "local"}). Modelled data, not a street-level sensor.
                    </p>
                  </>
                ) : busy ? (
                  <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="animate-spin" size={16} />
                    Loading air quality…
                  </p>
                ) : (
                  <p className="mt-4 text-sm text-orange-300">
                    Live air quality is unavailable for this location right now.
                  </p>
                )}
              </Card>

              <Card aria-label="Daily recommendations">
                <CardTitle>Today’s routine</CardTitle>

                <div className="mt-3 space-y-4">
                  <fieldset>
                    <legend className="mb-2 text-sm text-muted-foreground">Who is in your household?</legend>
                    <div className="flex flex-wrap gap-2">
                      {GROUPS.map((g) => {
                        const on = groups.includes(g);
                        return (
                          <Button
                            key={g}
                            variant="chip"
                            pressed={on}
                            onClick={() =>
                              setGroups(on ? groups.filter((x) => x !== g) : [...groups, g])
                            }
                          >
                            {LABEL[g]}
                          </Button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <fieldset>
                    <legend className="mb-2 text-sm text-muted-foreground">Primary commute</legend>
                    <div className="flex flex-wrap gap-2">
                      {COMMUTES.map((mode) => (
                        <Button
                          key={mode}
                          variant="chip"
                          pressed={commute === mode}
                          onClick={() => setCommute(mode)}
                        >
                          {COMMUTE_LABELS[mode]}
                        </Button>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset>
                    <legend className="mb-2 text-sm text-muted-foreground">Indoor air setup</legend>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="chip"
                        pressed={hasPurifier}
                        onClick={() => setHasPurifier(true)}
                      >
                        Have HEPA purifier
                      </Button>
                      <Button
                        variant="chip"
                        pressed={!hasPurifier}
                        onClick={() => setHasPurifier(false)}
                      >
                        No purifier (budget hacks)
                      </Button>
                    </div>
                  </fieldset>
                </div>

                {tips.length === 0 ? (
                  <p className="mt-4 text-sm text-muted-foreground">
                    Recommendations appear once a live reading is available.
                  </p>
                ) : (
                  <ul className="mt-5 space-y-3">
                    {tips.map((t, i) => {
                      const I = ICON[t.area];
                      return (
                        <li key={i} className="flex gap-3 rounded-md border bg-muted/40 p-3">
                          <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary/15 text-primary">
                            <I size={16} aria-hidden />
                          </div>
                          <div>
                            <p className="text-sm">
                              <span className="font-semibold">{t.area}.</span> {t.text}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">Why: {t.why}</p>
                            {t.impact && (
                              <p className="mt-1 text-xs text-primary/90">{t.impact}</p>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <p className="mt-4 flex gap-2 text-xs text-muted-foreground">
                  <ShieldAlert size={14} aria-hidden className="mt-0.5 shrink-0" />
                  General precautions, not medical advice. If you or a family member has a health condition, follow your doctor’s guidance.
                </p>
              </Card>
            </div>

            <Card
              aria-label="Ask Aira"
              className="flex h-[480px] sm:h-[580px] lg:h-[620px] flex-col lg:col-span-2 lg:sticky lg:top-6"
            >
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Sparkles size={16} className="text-primary" aria-hidden />
                  Ask Aira
                </CardTitle>
                {latestProvider && (
                  <span className="rounded-full border px-2.5 py-0.5 text-[11px] text-muted-foreground">
                    {PROVIDER_NAME[latestProvider.toLowerCase()] ?? latestProvider}
                  </span>
                )}
              </div>

              <div role="log" aria-live="polite" className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
                {msgs.length === 0 && (
                  <div>
                    <p className="mb-3 text-sm text-muted-foreground">
                      Answers use the live reading for {loc.name} and your household profile.
                    </p>
                    <div className="flex flex-col items-start gap-2">
                      {PROMPTS[language].map((p) => (
                        <Button
                          key={p}
                          variant="chip"
                          className="h-auto whitespace-normal py-2 text-left"
                          onClick={() => ask(p)}
                        >
                          {p}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {msgs.map((m, i) => (
                  <div
                    key={i}
                    className={cn(
                      "rounded-lg p-3 text-sm leading-relaxed space-y-1",
                      m.role === "user" ? "ml-4 sm:ml-8 bg-primary/15" : "mr-2 sm:mr-4 border bg-muted/60"
                    )}
                  >
                    {m.role === "assistant" ? (
                      <>
                        <div className="space-y-1">{renderFormattedLines(m.content)}</div>
                        {canSpeak && (
                          <div className="pt-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => toggleSpeak(i, m.content)}
                              aria-label={speakingIdx === i ? "Stop reading aloud" : "Read response aloud"}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              {speakingIdx === i ? <VolumeX size={13} aria-hidden /> : <Volume2 size={13} aria-hidden />}
                              <span>{speakingIdx === i ? "Stop" : "Listen"}</span>
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    )}
                  </div>
                ))}

                {chatBusy && (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="animate-spin" size={14} />
                    Aira is thinking…
                  </p>
                )}
                {chatErr && (
                  <p role="alert" className="text-sm text-orange-300">
                    {chatErr}
                  </p>
                )}
                <div ref={endRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  ask(input);
                }}
                className="mt-3 flex gap-2"
              >
                <label htmlFor="msg" className="sr-only">
                  Your question
                </label>
                <Input
                  id="msg"
                  autoComplete="off"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  maxLength={1000}
                  placeholder={language === "hi" ? "आज की हवा के बारे में पूछें" : "Ask about today’s air"}
                />
                <Button
                  type="submit"
                  disabled={chatBusy || !input.trim()}
                  aria-label="Send"
                  className="px-3.5"
                >
                  <Send size={16} />
                </Button>
              </form>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}