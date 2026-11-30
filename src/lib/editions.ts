// The two editions BWA is built in. Plain data with no imports, so vite.config.ts can read it too.

export type Edition = "telkom" | "umum";

export interface EditionBrand {
  /** Shown in Settings, under Tentang. */
  label: string;
  /** The window and browser tab title. */
  title: string;
  /** Printed under "Build With Agent x" on the home page; null leaves the title on its own. */
  school: string | null;
  logo: string;
  hero: string;
  /** Empty when the picture is only decoration. */
  heroAlt: string;
  /** Listed in Settings, under Tentang ("Build by"). */
  builders: string[];
}

// Paths are served from editions/<edition>/, which vite.config.ts uses as the public folder, so one edition's
// files never end up in the other's build.
export const EDITIONS: Record<Edition, EditionBrand> = {
  telkom: {
    label: "SMK Telkom Purwokerto",
    title: "Build With Agent x SMK Telkom Purwokerto",
    school: "SMK Telkom Purwokerto",
    logo: "/brand/logo.png",
    hero: "/brand/gedung.webp",
    heroAlt: "Gedung SMK Telkom Purwokerto",
    builders: ["Ariqo Banyusila Abrar", "Kenevan Fairuz Sava", "Satria Mahendra Kusuma"],
  },
  umum: {
    label: "Umum",
    title: "Build With Agent",
    school: null,
    logo: "/brand/logo.svg",
    hero: "/brand/hero.svg",
    heroAlt: "",
    builders: ["Ariqo Banyusila Abrar", "Dapur Kode"],
  },
};

/** Reads BWA_EDITION. Unset means the school edition; anything unknown is an error rather than a silent fallback. */
export function toEdition(value: string | undefined): Edition {
  if (!value || value === "telkom") return "telkom";
  if (value === "umum") return "umum";
  throw new Error(`BWA_EDITION="${value}" tidak dikenal. Pakai "telkom" atau "umum".`);
}
