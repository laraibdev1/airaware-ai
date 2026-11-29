import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) {
    return NextResponse.json({ error: "Enter at least 2 characters" }, { status: 400 });
  }
  try {
    const r = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?count=5&name=${encodeURIComponent(q)}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!r.ok) {
      return NextResponse.json({ error: "City search is unavailable." }, { status: 502 });
    }
    const j = await r.json();
    const results = (j.results ?? []).map((c: any) => ({
      name: [c.name, c.admin1, c.country].filter(Boolean).join(", "),
      lat: c.latitude,
      lon: c.longitude,
    }));
    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ error: "City search is unavailable." }, { status: 502 });
  }
}
