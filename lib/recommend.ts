import type { CommuteMode, Group } from "./aqi";

export type Tip = {
  area: "Outdoors" | "Commute" | "Indoors" | "Energy";
  text: string;
  why: string;
  impact?: string;
};

export type ProfileOpts = {
  commute?: CommuteMode;
  hasPurifier?: boolean;
};

/** Rule-based guidance keyed to US AQI bands and household profile. General precautions only, not medical advice. */
export function recommend(aqi: number | null, groups: Group[], profile?: ProfileOpts): Tip[] {
  if (aqi == null) return [];
  const vulnerable = groups.some((g) => g !== "adults");
  const commute = profile?.commute ?? "public";
  const hasPurifier = profile?.hasPurifier ?? false;
  const t: Tip[] = [];

  if (aqi <= 50) {
    t.push({
      area: "Outdoors",
      text: "Normal outdoor activity is fine. Good day for walking or cycling to school and work.",
      why: "Air quality is in the lowest-risk band.",
    });
    t.push({
      area: "Indoors",
      text: "Open windows for 10–15 minutes to refresh indoor air.",
      why: "Outdoor air is cleaner than typical indoor air today.",
    });
  } else if (aqi <= 100) {
    t.push({
      area: "Outdoors",
      text: "Most people can stay active. Choose parks or quieter side streets over main roads.",
      why: "Traffic corridors add local particulates and NO₂ on top of the city reading.",
      impact: "Est. ~20–40% lower roadside PM2.5 exposure off main arterials.",
    });
    t.push({
      area: "Indoors",
      text: "Ventilate briefly around midday, away from morning and evening rush hours.",
      why: "Roadside levels peak during commute hours.",
    });
  } else if (aqi <= 150) {
    t.push({
      area: "Outdoors",
      text: vulnerable
        ? "Keep outdoor play and walks short for your household, and aim for the cleanest forecast window."
        : "Shorten intense outdoor workouts and move cardio indoors.",
      why: "Faster breathing draws fine particles deeper into the lungs.",
    });
    t.push({
      area: "Indoors",
      text: hasPurifier
        ? "Close windows in the evening and run your HEPA purifier on medium-high in the main living room."
        : "Close windows in the evening, wet-mop floors instead of dry sweeping, and run kitchen/bath exhaust fans when cooking.",
      why: "Evening temperature inversions trap pollutants near ground level and indoor dust adds to smog.",
      impact: hasPurifier
        ? "Est. ~50–80% indoor PM2.5 reduction in a closed room."
        : "Est. lowers resuspended dust without requiring a purifier.",
    });
  } else {
    t.push({
      area: "Outdoors",
      text: "Avoid outdoor exercise. Limit non-essential trips, and wear a snug N95/FFP2 mask outside.",
      why: "At this level, even healthy adults can experience airway irritation.",
      impact: "Est. 90%+ particle filtration when an N95/FFP2 seals properly.",
    });
    t.push({
      area: "Indoors",
      text: hasPurifier
        ? "Seal window gaps, keep your HEPA purifier running continuously, and avoid frying, incense, and candles."
        : "Seal door/window gaps with damp cloths or tape, wet-wipe surfaces, avoid incense/candles, and consider a DIY box-fan MERV-13 filter.",
      why: "Indoor smoke and cooking particles compound outdoor smog that leaks inside.",
    });
    if (vulnerable) {
      t.push({
        area: "Indoors",
        text: "Keep children, older relatives, and sensitive people indoors; follow their doctor's guidance for any respiratory or heart condition.",
        why: "These groups are affected earlier and more strongly by fine particulates.",
      });
    }
  }

  if (commute === "car") {
    t.push({
      area: "Commute",
      text:
        aqi > 150
          ? "Set car ventilation to recirculate in heavy traffic, and carpool or switch to metro/bus for regular trips."
          : "Carpool or switch short solo car trips to metro, bus, walking, or cycling.",
      why: "Tailpipe exhaust drives urban PM2.5 and NO₂ spikes.",
      impact: "Est. ~50–75% lower per-person commute emissions via transit or carpooling.",
    });
  } else if (commute === "walk_cycle") {
    t.push({
      area: "Commute",
      text:
        aqi > 150
          ? "Switch to metro or closed bus today instead of cycling or long walks, and wear an N95/FFP2 mask."
          : "Take shaded, low-traffic lanes and avoid idling intersections.",
      why: "Heavy breathing near traffic multiplies inhaled pollutant dose.",
    });
  } else if (commute === "wfh") {
    t.push({
      area: "Commute",
      text: "Combine errands into a single off-peak trip during the cleanest window to reduce both exposure and local emissions.",
      why: "Fewer cold-start vehicle trips lower neighborhood emissions.",
    });
  } else {
    t.push({
      area: "Commute",
      text:
        aqi > 150
          ? "Prefer metro or closed bus over open-air rides, and wear an N95/FFP2 mask in transit hubs."
          : "Public transit and shared rides keep per-person urban emissions low.",
      why: "Fewer private vehicles on the road lowers local exhaust buildup.",
      impact: "Est. ~50–75% lower per-passenger emissions vs. driving alone.",
    });
  }

  t.push({
    area: "Energy",
    text: "Avoid burning wood, trash, or coal for warmth. Layer clothing, draught-proof doors, and use efficient electric heating.",
    why: "Open biomass and waste burning is a major winter source of PM2.5.",
  });

  return t;
}
