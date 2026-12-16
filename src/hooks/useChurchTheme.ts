import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export const CHURCH_PRESETS = ["forest", "olive", "sea"] as const;
export const CHURCH_ACCENTS = ["gold", "bronze", "sage", "burgundy", "slate"] as const;
export type ChurchBranding = { preset: string; accent: string; logo_path: string | null };
export type ThemePrefs = { theme_mode: "light" | "dark" | "system"; large_text: boolean; reduced_motion: boolean };

export const DEFAULT_BRANDING: ChurchBranding = { preset: "forest", accent: "gold", logo_path: null };
export const DEFAULT_PREFS: ThemePrefs = { theme_mode: "light", large_text: false, reduced_motion: false };

export function useChurchBranding(enabled: boolean) {
  return useQuery({
    queryKey: ["church-branding"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db.from("church_branding").select("preset, accent, logo_path").maybeSingle();
      if (error) throw error;
      const b: ChurchBranding = data ?? DEFAULT_BRANDING;
      let logoUrl: string | null = null;
      if (b.logo_path) {
        const s = await supabase.storage.from("church-logos").createSignedUrl(b.logo_path, 3600);
        logoUrl = s.data?.signedUrl ?? null;
      }
      return { ...b, logoUrl };
    },
  });
}

export function useThemePrefs(enabled: boolean) {
  return useQuery({
    queryKey: ["theme-prefs"],
    enabled,
    queryFn: async () => {
      const { data } = await db.from("user_preferences").select("theme_mode, large_text, reduced_motion").maybeSingle();
      return { ...DEFAULT_PREFS, ...(data ?? {}) } as ThemePrefs;
    },
  });
}

/** Puts the church theme on <html> so dialogs and menus (rendered outside the shell) share it. */
export function useApplyChurchTheme(active: boolean, b: ChurchBranding | undefined, p: ThemePrefs | undefined) {
  useEffect(() => {
    const el = document.documentElement;
    if (!active) return;
    const branding = b ?? DEFAULT_BRANDING;
    const prefs = p ?? DEFAULT_PREFS;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      el.classList.add("church");
      el.dataset.preset = branding.preset;
      el.dataset.accent = branding.accent;
      el.dataset.largeText = String(prefs.large_text);
      el.dataset.reducedMotion = String(prefs.reduced_motion);
      el.classList.toggle("dark", prefs.theme_mode === "dark" || (prefs.theme_mode === "system" && mq.matches));
    };
    apply();
    mq.addEventListener("change", apply);
    return () => {
      mq.removeEventListener("change", apply);
      el.classList.remove("church", "dark");
      delete el.dataset.preset; delete el.dataset.accent; delete el.dataset.largeText; delete el.dataset.reducedMotion;
    };
  }, [active, b?.preset, b?.accent, p?.theme_mode, p?.large_text, p?.reduced_motion]);
}
