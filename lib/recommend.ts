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

export function recommend(
  aqi: number | null,
  groups: Group[],
  profile?: ProfileOpts
): Tip[] {
  if (aqi == null) return [];

  const selected = groups.map((g) => String(g).toLowerCase());
  const has = (...names: string[]) =>
    selected.some((g) => names.some((name) => g.includes(name)));

  const children = has("child", "kid");
  const elderly = has("elder", "senior", "older");
  const sensitive = has("sensitive", "respiratory", "heart");
  const adults = has("adult");

  const vulnerable = children || elderly || sensitive;
  const commute = profile?.commute ?? "public";
  const hasPurifier = profile?.hasPurifier ?? false;

  const tips: Tip[] = [];

  // OUTDOOR GUIDANCE
  if (aqi <= 50) {
    tips.push({
      area: "Outdoors",
      text: vulnerable
        ? "Air quality is good. Normal outdoor activities are suitable for your household; children can play outside and older adults can enjoy walks."
        : "Normal outdoor activity is fine. Good conditions for walking, cycling, and outdoor exercise.",
      why: "The AQI is in the Good category.",
    });
  } else if (aqi <= 100) {
    tips.push({
      area: "Outdoors",
      text: children
        ? "Children can generally play outdoors, but choose parks and open spaces away from busy roads."
        : elderly
          ? "Older adults can generally continue normal activities. Prefer quieter walking routes away from heavy traffic."
          : sensitive
            ? "Most people can remain active. If anyone in your household notices coughing or irritation, reduce prolonged outdoor exertion."
            : "Most people can stay active. Choose parks or quieter side streets over main roads.",
      why: "Air quality is Moderate. Traffic corridors can have higher pollution than the city-wide AQI reading.",
    });
  } else if (aqi <= 150) {
    tips.push({
      area: "Outdoors",
      text: vulnerable
        ? "Reduce prolonged outdoor activity. Keep children's outdoor play and older adults' walks shorter, and avoid strenuous activity for sensitive household members."
        : "Shorten intense outdoor workouts and move cardio indoors.",
      why: "At this AQI, sensitive people may experience health effects. Strenuous activity increases the amount of polluted air inhaled.",
    });
  } else {
    tips.push({
      area: "Outdoors",
      text: "Avoid outdoor exercise and limit non-essential trips. If going outside is unavoidable, wear a well-fitting N95 or FFP2 mask.",
      why: "Very poor air quality can affect everyone, not only sensitive groups.",
      impact: "A properly fitted N95/FFP2 helps filter airborne particles.",
    });
  }

  // HOUSEHOLD-SPECIFIC GUIDANCE
  if (children) {
    tips.push({
      area: "Indoors",
      text:
        aqi > 100
          ? "Keep children indoors during high-pollution periods. Choose indoor games instead of outdoor sports."
          : "Keep children's play areas away from open windows facing busy roads.",
      why: "Children may be more exposed during outdoor play because they are physically active and breathe faster.",
    });
  }

  if (elderly) {
    tips.push({
      area: "Indoors",
      text:
        aqi > 100
          ? "Help older family members avoid outdoor exertion and unnecessary trips until air quality improves."
          : "Keep indoor spaces comfortable and ventilate when outdoor air is relatively clean.",
      why: "Older adults may be more sensitive to the effects of air pollution.",
    });
  }

  if (sensitive) {
    tips.push({
      area: "Indoors",
      text:
        aqi > 100
          ? "Sensitive household members should reduce exposure, keep prescribed medicines accessible, and follow their clinician's existing advice."
          : "Watch for symptoms such as coughing, wheezing, or irritation during periods of increased pollution.",
      why: "People with existing respiratory or heart sensitivities may react at lower pollution levels.",
    });
  }

  if (adults && !vulnerable) {
    tips.push({
      area: "Indoors",
      text:
        aqi > 100
          ? "Move workouts indoors and avoid activities that create extra indoor smoke or dust."
          : "Maintain normal routines and avoid adding unnecessary indoor smoke or dust.",
      why: "Reducing avoidable particle sources helps keep indoor air cleaner.",
    });
  }

  // INDOOR AIR / PURIFIER
  if (hasPurifier) {
    tips.push({
      area: "Indoors",
      text:
        aqi > 100
          ? "Close outside-facing windows during polluted periods and run your HEPA purifier in the room where your household spends the most time."
          : "Use your purifier in occupied rooms when needed, and ventilate briefly when outdoor air is clean.",
      why: "A HEPA purifier can reduce airborne particles in a suitable, properly sized room.",
    });
  } else {
    tips.push({
      area: "Indoors",
      text:
        aqi > 100
          ? "Keep windows closed during polluted periods, wet-mop floors, wipe surfaces with a damp cloth, and avoid incense, candles, and indoor smoking."
          : "Ventilate when outdoor air is cleaner. Wet-mop or damp-dust instead of stirring up dust.",
      why: "Reducing outdoor air entry during polluted periods and avoiding indoor particle sources can improve indoor air.",
    });
  }

  // COMMUTE
  if (commute === "car") {
    tips.push({
      area: "Commute",
      text:
        aqi > 150
          ? "Keep car windows closed and use recirculation in heavy traffic. Avoid unnecessary trips."
          : "Avoid idling in traffic. Keep windows closed near heavy traffic and consider carpooling.",
      why: "Vehicle exhaust and roadside pollution can increase exposure during commutes.",
    });
  } else if (commute === "walk_cycle") {
    tips.push({
      area: "Commute",
      text:
        aqi > 150
          ? "Avoid walking or cycling for non-essential trips. Prefer a closed vehicle or public transport."
          : aqi > 100
            ? "Choose a shorter route away from busy roads. Avoid strenuous cycling when pollution is elevated."
            : "Use quieter streets and avoid standing near idling vehicles or busy intersections.",
      why: "Breathing rate and proximity to traffic affect the amount of pollution inhaled.",
    });
  } else if (commute === "wfh") {
    tips.push({
      area: "Commute",
      text: "Working from home reduces your daily commute exposure. Combine essential errands into one trip during a cleaner period.",
      why: "Fewer trips mean less time exposed to roadside pollution.",
    });
  } else {
    tips.push({
      area: "Commute",
      text:
        aqi > 150
          ? "Prefer a closed bus or metro over open-air transport. Avoid waiting beside busy roads."
          : "Use public transport or shared rides where practical. Wait away from idling vehicles.",
      why: "Reducing time beside traffic can lower exposure to roadside emissions.",
    });
  }

  // ENERGY
  tips.push({
    area: "Energy",
    text: "Avoid burning wood, trash, or coal. Use cleaner heating and cooking methods, and switch off unused electrical appliances.",
    why: "Open burning releases fine particles and contributes to local air pollution.",
  });

  return tips;
}