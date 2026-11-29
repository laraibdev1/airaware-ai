import { NextRequest, NextResponse } from "next/server";
import { fetchAqi } from "@/lib/aqi";
import { coordParam } from "@/lib/validate";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const lat = coordParam(p.get("lat"), -90, 90);
  const lon = coordParam(p.get("lon"), -180, 180);
  if (lat == null || lon == null) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }
  const fresh = p.get("fresh") === "1";
  try {
    return NextResponse.json(await fetchAqi(lat, lon, { fresh }));
  } catch {
    return NextResponse.json({ error: "Air quality data is currently unavailable." }, { status: 502 });
  }
}
