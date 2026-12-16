import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Upload, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ProjectorStage, type StageContent } from "@/components/church/ProjectorStage";
import { useBackgroundUrl } from "@/hooks/useProjection";
import { db } from "@/lib/church-worship";
import { uploadProjectorBackground } from "@/lib/church-background.functions";
import {
  ALIGNS, DEFAULT_PRESENTATION, FONT_FAMILY, FONTS, SCENIC_URL, SCENICS, SIZES, SOLID_COLOR, SOLIDS, TEXT_COLOR, TRANSITIONS,
  allowedTextColors, normalise, type PresentationSettings,
} from "@/lib/projector-presentation";
import { cn } from "@/lib/utils";

function Choice<T extends string>({ label, value, options, onChange, render }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; render: (v: T) => React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <Button key={o} type="button" role="radio" aria-checked={value === o} size="sm" variant={value === o ? "default" : "outline"} onClick={() => onChange(o)}>{render(o)}</Button>
        ))}
      </div>
    </div>
  );
}

/** Display Appearance: edit a draft, see it in the preview, then apply for the whole church. */
export function ProjectorAppearance({ businessId, saved, welcome }: { businessId: string | undefined; saved: PresentationSettings; welcome: StageContent }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const upload = useServerFn(uploadProjectorBackground);
  const [d, setD] = useState<PresentationSettings>(saved);
  const [sample, setSample] = useState<"lyrics" | "welcome">("lyrics");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setD(saved); }, [saved]);
  const bgUrl = useBackgroundUrl(d.bg_kind === "custom" ? d.bg_value : null);
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);
  const set = (p: Partial<PresentationSettings>) => setD((x) => normalise({ ...x, ...p }));

  async function apply() {
    setBusy(true);
    const row = { business_id: businessId, ...d, welcome_message: d.welcome_message?.trim() || null, welcome_verse: d.welcome_verse?.trim() || null };
    const { error } = await db.from("church_presentation_settings").upsert(row, { onConflict: "business_id" });
    setBusy(false);
    if (error) return toast.error(t("presentation.saveFailed"));
    toast.success(t("presentation.applied"));
    qc.invalidateQueries({ queryKey: ["church-presentation", businessId] });
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast.error(t("presentation.bgTooLarge"));
    setBusy(true);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const { path } = await upload({ data: { base64: btoa(bin) } });
      set({ bg_kind: "custom", bg_value: path });
      toast.success(t("presentation.bgUploaded"));
    } catch (e) {
      const m = (e as Error).message;
      toast.error(m.includes("BAD_TYPE") ? t("presentation.bgBadType") : m.includes("TOO_LARGE") ? t("presentation.bgTooLarge") : m.includes("NOT_ALLOWED") ? t("worship.operatorOnly") : t("presentation.saveFailed"));
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  const preview: StageContent = sample === "welcome" ? welcome : { kind: "text", text: t("presentation.sampleLyrics") };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label>{t("presentation.livePreview")}</Label>
          <div className="flex gap-1">
            <Button size="sm" variant={sample === "lyrics" ? "default" : "outline"} onClick={() => setSample("lyrics")}>{t("presentation.sampleLyricsLabel")}</Button>
            <Button size="sm" variant={sample === "welcome" ? "default" : "outline"} onClick={() => setSample("welcome")}>{t("presentation.welcomeScreen")}</Button>
          </div>
        </div>
        <ProjectorStage settings={d} content={preview} customBgUrl={bgUrl.data} className="aspect-video w-full rounded-md border" testId="appearance-preview" />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Choice label={t("presentation.font")} value={d.font} options={FONTS} onChange={(v) => set({ font: v })} render={(v) => <span style={{ fontFamily: FONT_FAMILY[v] }}>{t(`presentation.fonts.${v}`)}</span>} />
        <Choice label={t("presentation.size")} value={d.text_size} options={SIZES} onChange={(v) => set({ text_size: v })} render={(v) => t(`presentation.sizes.${v}`)} />
        <Choice label={t("presentation.align")} value={d.text_align} options={ALIGNS} onChange={(v) => set({ text_align: v })} render={(v) => t(`presentation.aligns.${v}`)} />
        <Choice label={t("presentation.transition")} value={d.transition} options={TRANSITIONS} onChange={(v) => set({ transition: v })} render={(v) => t(`presentation.transitions.${v}`)} />
      </div>

      <div className="space-y-2">
        <Label>{t("presentation.background")}</Label>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {SOLIDS.map((c) => (
            <button key={c} type="button" aria-label={t(`presentation.solids.${c}`)} aria-pressed={d.bg_kind === "solid" && d.bg_value === c}
              onClick={() => set({ bg_kind: "solid", bg_value: c })}
              className={cn("relative h-14 rounded-md border-2", d.bg_kind === "solid" && d.bg_value === c ? "border-primary" : "border-border")}
              style={{ backgroundColor: SOLID_COLOR[c] }}>
              <span className="absolute bottom-1 left-1 rounded bg-background/80 px-1 text-[10px] text-foreground">{t(`presentation.solids.${c}`)}</span>
            </button>
          ))}
          {SCENICS.map((c) => (
            <button key={c} type="button" aria-label={t(`presentation.scenics.${c}`)} aria-pressed={d.bg_kind === "scenic" && d.bg_value === c}
              onClick={() => set({ bg_kind: "scenic", bg_value: c })}
              className={cn("relative h-14 overflow-hidden rounded-md border-2 bg-cover bg-center", d.bg_kind === "scenic" && d.bg_value === c ? "border-primary" : "border-border")}
              style={{ backgroundImage: `url("${SCENIC_URL[c]}")` }}>
              <span className="absolute bottom-1 left-1 rounded bg-background/80 px-1 text-[10px] text-foreground">{t(`presentation.scenics.${c}`)}</span>
            </button>
          ))}
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
            className={cn("flex h-14 flex-col items-center justify-center rounded-md border-2 border-dashed text-xs", d.bg_kind === "custom" ? "border-primary" : "border-border")}>
            {d.bg_kind === "custom" ? <Check className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
            {t("presentation.uploadBg")}
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} data-testid="bg-file" />
        <p className="text-xs text-muted-foreground">{t("presentation.uploadHint")}</p>
      </div>

      <Choice label={t("presentation.textColor")} value={d.text_color} options={allowedTextColors(d)} onChange={(v) => set({ text_color: v })}
        render={(v) => <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-full border" style={{ backgroundColor: TEXT_COLOR[v] }} />{t(`presentation.colors.${v}`)}</span>} />
      <p className="text-xs text-muted-foreground">{t("presentation.contrastNote")}</p>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="wm">{t("presentation.welcomeMessage")}</Label>
          <Input id="wm" maxLength={200} value={d.welcome_message ?? ""} onChange={(e) => set({ welcome_message: e.target.value })} placeholder={t("presentation.defaultWelcome")} />
        </div>
        <div className="flex items-center gap-3 pt-6">
          <Switch id="sd" checked={d.show_date} onCheckedChange={(v) => set({ show_date: v })} />
          <Label htmlFor="sd">{t("presentation.showDate")}</Label>
        </div>
        <div className="space-y-1 md:col-span-2">
          <Label htmlFor="wv">{t("presentation.welcomeVerse")}</Label>
          <Textarea id="wv" maxLength={400} rows={2} value={d.welcome_verse ?? ""} onChange={(e) => set({ welcome_verse: e.target.value })} placeholder={t("presentation.welcomeVerseHint")} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button onClick={apply} disabled={!dirty || busy}>{t("presentation.apply")}</Button>
        <Button variant="outline" onClick={() => setD(saved)} disabled={!dirty || busy}>{t("presentation.discard")}</Button>
        <Button variant="ghost" onClick={() => setD({ ...DEFAULT_PRESENTATION })} disabled={busy}>{t("presentation.defaults")}</Button>
      </div>
    </div>
  );
}
