import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import en from "@/locales/en.json";
import fr from "@/locales/fr.json";
import rw from "@/locales/rw.json";
import sw from "@/locales/sw.json";

export const SUPPORTED_LANGS = ["en", "fr", "rw", "sw"] as const;
export type LangCode = (typeof SUPPORTED_LANGS)[number];

export const LANG_LABELS: Record<LangCode, string> = {
  en: "English",
  fr: "Français",
  rw: "Kinyarwanda",
  sw: "Kiswahili",
};

if (!i18n.isInitialized) {
  i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources: {
        en: { translation: en },
        fr: { translation: fr },
        rw: { translation: rw },
        sw: { translation: sw },
      },
      fallbackLng: "en",
      supportedLngs: SUPPORTED_LANGS as unknown as string[],
      interpolation: { escapeValue: false },
      // Re-render when organisation wording is swapped in.
      react: { bindI18nStore: "added" },
      detection: {
        order: ["localStorage", "navigator"],
        caches: ["localStorage"],
        lookupLocalStorage: "elshadai-lang",
      },
    });
}

const BASE: Record<LangCode, any> = { en, fr, rw, sw };
let appliedOrg = "business";

/**
 * Swap shared-screen wording for the organisation type (e.g. "Revenue" → "School income").
 * Overrides live under `orgTerms.<orgType>` in each locale; the business wording is the base.
 */
export function applyOrgTerms(org: string) {
  if (org === appliedOrg) return;
  appliedOrg = org;
  for (const lang of SUPPORTED_LANGS) {
    const merged = structuredClone(BASE[lang]);
    const terms: Record<string, string> = BASE[lang].orgTerms?.[org] ?? {};
    for (const [path, value] of Object.entries(terms)) {
      const parts = path.split(".");
      let node = merged;
      for (const part of parts.slice(0, -1)) node = node[part] ??= {};
      node[parts[parts.length - 1]] = value;
    }
    i18n.addResourceBundle(lang, "translation", merged, true, true);
  }
}

export default i18n;