import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ImagePlus, RotateCcw, Church as ChurchIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useChurchRoles } from "@/hooks/useWorship";
import {
  CHURCH_ACCENTS, CHURCH_PRESETS, DEFAULT_BRANDING, DEFAULT_PREFS,
  useChurchBranding, useThemePrefs, type ThemePrefs,
} from "@/hooks/useChurchTheme";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { uploadChurchLogo } from "@/lib/church-logo.functions";

export const Route = createFileRoute("/_authenticated/church-appearance")({
  head: () => ({
    meta: [
      { title: "Design & appearance — Elshadai" },
      { name: "description", content: "Choose your church's theme, logo and accent colour, and your personal display preferences." },
      { property: "og:title", content: "Design & appearance — Elshadai" },
      { property: "og:description", content: "Church branding and personal display settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Appearance,
});

const db = supabase as any;
const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" };
// Swatch colours shown in the picker; the real values live in styles.css.
const ACCENT_SWATCH: Record<string, string> = {
  gold: "oklch(0.72 0.09 85)", bronze: "oklch(0.66 0.09 60)", sage: "oklch(0.74 0.06 140)",
  burgundy: "oklch(0.70 0.08 20)", slate: "oklch(0.74 0.03 240)",
};

function Appearance() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const roles = useChurchRoles();
  const isPastor = (roles.data ?? []).includes("pastor");
  const branding = useChurchBranding(true);
  const prefs = useThemePrefs(true);
  const [preset, setPreset] = useState(DEFAULT_BRANDING.preset);
  const [accent, setAccent] = useState(DEFAULT_BRANDING.accent);
  const [busy, setBusy] = useState(false);
  const uploadLogoFn = useServerFn(uploadChurchLogo);

  useEffect(() => {
    if (branding.data) { setPreset(branding.data.preset); setAccent(branding.data.accent); }
  }, [branding.data?.preset, branding.data?.accent]);

  const dirty = branding.data && (preset !== branding.data.preset || accent !== branding.data.accent);

  async function saveBranding(patch: Record<string, unknown>) {
    setBusy(true);
    const { error } = await db.from("church_branding").upsert({ business_id: business!.id, preset, accent, logo_path: branding.data?.logo_path ?? null, updated_at: new Date().toISOString(), ...patch }, { onConflict: "business_id" });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("appearance.saved"));
    qc.invalidateQueries({ queryKey: ["church-branding"] });
  }

  async function uploadLogo(file: File) {
    if (!LOGO_TYPES[file.type]) return toast.error(t("appearance.logoType"));
    if (file.size > 2 * 1024 * 1024) return toast.error(t("appearance.logoSize"));
    setBusy(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      await uploadLogoFn({ data: { base64: btoa(bin) } });
      toast.success(t("appearance.saved"));
      qc.invalidateQueries({ queryKey: ["church-branding"] });
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      toast.error(m.includes("TOO_LARGE") ? t("appearance.logoSize") : m.includes("BAD_TYPE") || m.includes("UNSAFE_SVG") ? t("appearance.logoType") : m.includes("NOT_ALLOWED") ? t("appearance.pastorOnly") : m);
    } finally { setBusy(false); }
  }

  async function savePrefs(patch: Partial<ThemePrefs>) {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    // Make sure the row exists without touching the saved language, then change only these fields.
    await db.from("user_preferences").upsert({ user_id: u.user.id, language: i18n.language }, { onConflict: "user_id", ignoreDuplicates: true });
    const err = (await db.from("user_preferences").update(patch).eq("user_id", u.user.id)).error;
    if (err) return toast.error(err.message);
    qc.invalidateQueries({ queryKey: ["theme-prefs"] });
  }

  const p = prefs.data ?? DEFAULT_PREFS;

  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <header className="space-y-1 border-b pb-5">
        <h1 className="text-3xl">{t("appearance.title")}</h1>
        <p className="text-muted-foreground">{t("appearance.subtitle")}</p>
      </header>

      <section className="space-y-5">
        <div>
          <h2 className="text-2xl">{t("appearance.churchTitle")}</h2>
          <p className="text-sm text-muted-foreground">{isPastor ? t("appearance.churchHint") : t("appearance.pastorOnly")}</p>
        </div>

        <div className="space-y-2">
          <Label>{t("appearance.preset")}</Label>
          <div className="grid gap-3 sm:grid-cols-3">
            {CHURCH_PRESETS.map((k) => (
              <button key={k} type="button" disabled={!isPastor} onClick={() => setPreset(k)}
                className={cn("church rounded-md border p-3 text-left disabled:cursor-not-allowed", preset === k && "ring-2 ring-primary")}
                data-preset={k} data-accent={accent}>
                <div className="flex h-10 overflow-hidden rounded-sm border">
                  <span className="w-1/3 bg-sidebar" /><span className="w-1/3 bg-background" /><span className="w-1/3 bg-accent" />
                </div>
                <div className="mt-2 flex items-center justify-between text-sm font-medium text-foreground">
                  {t(`appearance.presets.${k}`)} {preset === k && <Check className="h-4 w-4" />}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label>{t("appearance.accent")}</Label>
          <div className="flex flex-wrap gap-3">
            {CHURCH_ACCENTS.map((k) => (
              <button key={k} type="button" disabled={!isPastor} onClick={() => setAccent(k)} aria-label={t(`appearance.accents.${k}`)} aria-pressed={accent === k}
                className={cn("flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm disabled:cursor-not-allowed", accent === k && "border-primary ring-1 ring-primary")}>
                <span className="h-5 w-5 rounded-full border" style={{ background: ACCENT_SWATCH[k] }} />{t(`appearance.accents.${k}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("appearance.accentHint")}</p>
        </div>

        <div className="space-y-2">
          <Label>{t("appearance.preview")}</Label>
          <div className={cn("church overflow-hidden rounded-md border", document?.documentElement.classList.contains("dark") && "dark")} data-preset={preset} data-accent={accent} data-testid="appearance-preview">
            <div className="flex">
              <div className="w-28 shrink-0 space-y-2 bg-sidebar p-3 text-xs text-sidebar-foreground">
                <div className="flex items-center gap-1 font-semibold">
                  {branding.data?.logoUrl ? <img src={branding.data.logoUrl} alt="" className="h-5 w-5 object-contain" /> : <ChurchIcon className="h-4 w-4 text-sidebar-primary" />}
                  <span className="truncate">{business?.name}</span>
                </div>
                <div className="rounded-sm bg-sidebar-accent px-2 py-1">{t("church.home")}</div>
                <div className="px-2">{t("worship.nav")}</div>
              </div>
              <div className="flex-1 space-y-3 bg-background p-4 text-foreground">
                <div className="font-display text-xl font-semibold">{t("appearance.previewHeading")}</div>
                <p className="text-sm text-muted-foreground">{t("appearance.previewText")}</p>
                <div className="flex gap-2">
                  <span className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground">{t("common.save")}</span>
                  <span className="rounded-md bg-accent px-3 py-1.5 text-sm text-accent-foreground">{t("worship.nav")}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {isPastor && (
          <div className="flex flex-wrap gap-2">
            <Button disabled={!dirty || busy} onClick={() => saveBranding({})}>{t("appearance.apply")}</Button>
            <Button variant="outline" asChild disabled={busy}>
              <label className="cursor-pointer">
                <ImagePlus className="mr-2 h-4 w-4" />{branding.data?.logo_path ? t("appearance.changeLogo") : t("appearance.uploadLogo")}
                <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadLogo(f); }} />
              </label>
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => { setPreset("forest"); setAccent("gold"); saveBranding({ preset: "forest", accent: "gold" }); }}>
              <RotateCcw className="mr-2 h-4 w-4" />{t("appearance.restore")}
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-5 border-t pt-8">
        <div>
          <h2 className="text-2xl">{t("appearance.personalTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("appearance.personalHint")}</p>
        </div>
        <div className="space-y-2">
          <Label>{t("appearance.mode")}</Label>
          <div className="grid grid-cols-3 gap-2">
            {(["light", "dark", "system"] as const).map((m) => (
              <Button key={m} variant={p.theme_mode === m ? "default" : "outline"} onClick={() => savePrefs({ theme_mode: m })}>{t(`appearance.modes.${m}`)}</Button>
            ))}
          </div>
        </div>
        <label className="flex min-h-11 items-center justify-between gap-3 rounded-md border px-3">
          <span>{t("appearance.largeText")}</span>
          <Switch checked={p.large_text} onCheckedChange={(v) => savePrefs({ large_text: v })} />
        </label>
        <label className="flex min-h-11 items-center justify-between gap-3 rounded-md border px-3">
          <span>{t("appearance.reducedMotion")}</span>
          <Switch checked={p.reduced_motion} onCheckedChange={(v) => savePrefs({ reduced_motion: v })} />
        </label>
      </section>
    </div>
  );
}
