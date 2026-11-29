import fs from "node:fs";
import path from "node:path";

/**
 * Logos for the header band. Drop the image files into public/logos/ to show them:
 *   public/logos/dict-r3.png, public/logos/bagong-pilipinas.png, public/logos/free-wifi.png
 * (.png, .webp, .jpg or .svg). Missing files are simply skipped.
 */
const LOGOS = [
  { name: "dict-r3", alt: "DICT Region 3" },
  { name: "bagong-pilipinas", alt: "Bagong Pilipinas" },
  { name: "free-wifi", alt: "Free Wi-Fi for All" },
] as const;
const EXTS = ["png", "webp", "jpg", "svg"];

function findLogo(name: string): string | null {
  for (const ext of EXTS) {
    if (fs.existsSync(path.join(process.cwd(), "public", "logos", `${name}.${ext}`))) return `/logos/${name}.${ext}`;
  }
  return null;
}

export function getLogos() {
  return LOGOS.map((l) => ({ ...l, src: findLogo(l.name) })).filter((l) => l.src !== null) as {
    name: string;
    alt: string;
    src: string;
  }[];
}

export function Logo({ src, alt }: { src: string; alt: string }) {
  // Plain <img>: small static files, no need for image optimisation.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className="block h-12 w-auto md:h-[68px]" />;
}
