import "./globals.css";
import { IBM_Plex_Sans } from "next/font/google";

const f = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata = {
  title: "AirAware AI – Urban Air Quality Assistant",
  description:
    "Smog-aware daily routines for families, grounded in live urban air quality data and powered by Google Gemini.",
};

export default function R({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={f.className}>{children}</body>
    </html>
  );
}
