import "./globals.css";
export const metadata = { title: "Aira – Urban Air Quality Assistant", description: "Smog-aware daily routines for families, grounded in measured air quality data." };
export default function R({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}