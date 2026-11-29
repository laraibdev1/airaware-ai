# AirAware AI – Urban Air Quality Assistant

Built for **Google for Developers × Hack2skill PromptWars Challenge 06**, AirAware AI turns live urban air-quality telemetry into practical, family-specific smog protection plans, low-emission routines, and budget-friendly indoor air quality (IAQ) guidance.

## Stack
- **Framework:** Next.js 15 (App Router), React 19, TypeScript (`strict`), Tailwind CSS, Lucide Icons
- **Primary AI Provider:** Google Gemini API (`gemini-3.8-flash` via `generativelanguage.googleapis.com`, configurable via `LLM_PROVIDER`)
- **Configurable Alternative Providers:** Groq (`api.groq.com`) and xAI Grok (`api.x.ai`)
- **Live Air Quality & Geocoding:** Open-Meteo Air Quality API (US AQI, PM2.5, PM10, NO₂, O₃, 48h history, 24h forecast) & Open-Meteo Geocoding API
- **Testing:** Vitest

## Features
- **Live Urban Telemetry:** US AQI gauge (0–500), severity alerts (AQI ≥ 151), PM2.5, PM10, NO₂, O₃ readings, and 48-hour historical trend chart.
- **Cleanest Outdoor Window:** Analyzes the next 24 hours of Open-Meteo forecast data to identify the lowest-AQI 3-hour window for essential errands or brief ventilation.
- **Household & Lifestyle Profiling:** Adapts daily guidance and AI responses for household groups (`Children`, `Elderly`, `Adults`, `Sensitive people`), commute mode (`Walk / Cycle`, `Metro / Bus`, `Car / Bike`, `Home / Remote`), and air purifier access (including zero/low-cost IAQ hacks when no purifier is available).
- **Grounded AI Assistant (`POST /api/chat`):** Re-fetches measured AQI and forecast data server-side before calling Gemini (or Groq/Grok), preventing hallucinated readings.
- **Accessibility & Multilingual Support:** English and Hindi (`हिन्दी`) prompt/response toggle, browser read-aloud (`speechSynthesis`), skip-to-content navigation, and mobile-friendly touch targets.

## Local Setup
```bash
cp .env.example .env.local   # add GEMINI_API_KEY (or GROQ_API_KEY / XAI_API_KEY)
npm install
npm run dev
```

Run checks:
```bash
npx tsc --noEmit
npm test
npm run build
```

## Environment Variables
All keys are read **server-side only** (never exposed to browser bundles):
- `LLM_PROVIDER` (optional): `gemini` (default/primary), `groq`, or `grok`. When omitted, Gemini is selected first if `GEMINI_API_KEY` is present, falling back to `GROQ_API_KEY` or `XAI_API_KEY` if configured.
- `GEMINI_API_KEY` (required for primary Gemini mode) · `GEMINI_MODEL` (default `gemini-3.8-flash`)
- `GROQ_API_KEY` (optional) · `GROQ_MODEL` (default `llama-3.3-70b-versatile`)
- `XAI_API_KEY` (optional) · `XAI_MODEL` (default `grok-3-mini`)
- `AIR_QUALITY_API_KEY` (optional; leave empty for the free Open-Meteo public endpoint)

## Architecture & Security
- Browser calls `/api/geocode`, `/api/aqi`, `/api/chat`, and `/api/health`.
- `/api/chat` validates coordinates, messages, and profile fields, sanitizes place strings, applies per-IP rate limiting (in-memory; use Upstash/Redis for multi-instance production), re-fetches live AQI server-side, and calls the configured LLM provider without exposing secrets or internal env variable names in responses.
- [next.config.mjs](next.config.mjs) sets `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, and `Permissions-Policy` headers.

## Deploy (Vercel)
1. Push the repository to GitHub.
2. Import the project in Vercel.
3. Add `GEMINI_API_KEY` (and `LLM_PROVIDER=gemini`) in **Project Settings → Environment Variables**.
4. Deploy and verify `/api/health`.
