import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowLeft, ChevronLeft, ChevronRight, EyeOff, Eye, MonitorUp, Sun, Square } from "lucide-react";
import { ProjectorStage, type StageContent } from "@/components/church/ProjectorStage";
import { ProjectorSearch, type ProjPick } from "@/components/church/ProjectorSearch";
import { ProjectorAppearance } from "@/components/church/ProjectorAppearance";
import { useLiveStage } from "@/hooks/useLiveStage";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useChurchRoles, useServices, serviceName } from "@/hooks/useWorship";
import { db, sectionLabel } from "@/lib/church-worship";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/church-worship_/projector")({
  head: () => ({
    meta: [
      { title: "Projection control — Elshadai" },
      { name: "description", content: "Control which song lyrics the church projector shows." },
      { property: "og:title", content: "Projection control — Elshadai" },
      { property: "og:description", content: "Operator screen for church song projection." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Projector,
});

function Projector() {
  const { t, i18n } = useTranslation();
  const roles = useChurchRoles();
  const allowed = (roles.data ?? []).some((r) => r === "pastor" || r === "projection_operator");
  const services = useServices();
  const ready = (services.data ?? []).filter((s) => s.setlist_ready);
  const live = useLiveStage();
  const { state, st, slides } = live;
  const [preview, setPreview] = useState<ProjPick | null>(null);
  const cur = st?.custom_text ? -1 : slides.findIndex((s) => s.itemId === st?.item_id && s.step === st?.step);
  const next = slides[cur + 1];

  type Patch = { service_id?: string | null; item_id?: string | null; step?: number; blank?: boolean; idle_mode?: "welcome" | "black"; custom_title?: string | null; custom_text?: string | null };
  async function write(patch: Patch) {
    const row = { business_id: state.businessId, service_id: st?.service_id ?? null, item_id: st?.item_id ?? null, step: st?.step ?? 0, blank: st?.blank ?? true,
      idle_mode: st?.idle_mode ?? "welcome", custom_title: st?.custom_title ?? null, custom_text: st?.custom_text ?? null, ...patch };
    const { error } = await db.from("church_projection_state").upsert(row, { onConflict: "business_id" });
    if (error) toast.error(error.message);
    else state.refetch();
  }
  const show = (i: number) => { const s = slides[i]; if (s) write({ item_id: s.itemId, step: s.step, blank: false, custom_text: null, custom_title: null }); };
  const sendCustom = (p: ProjPick) => write({ custom_title: p.title, custom_text: p.text, blank: false });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); show(cur + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); show(cur - 1); }
      if (e.key.toLowerCase() === "b") write({ blank: !st?.blank });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (roles.isSuccess && !allowed) {
    return <div className="mx-auto max-w-xl space-y-4"><p className="text-lg">{t("worship.operatorOnly")}</p><Button asChild variant="outline"><Link to="/church-worship">{t("common.back")}</Link></Button></div>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost"><Link to="/church-worship"><ArrowLeft className="mr-2 h-4 w-4" />{t("worship.title")}</Link></Button>
        <Button asChild variant="outline"><a href="/church-worship/display" target="_blank" rel="noreferrer"><MonitorUp className="mr-2 h-4 w-4" />{t("worship.openDisplay")}</a></Button>
      </div>
      <h1 className="text-2xl font-bold">{t("worship.projector")}</h1>
      <p className="text-muted-foreground">{t("worship.projectorHint")}</p>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">{t("presentation.onScreen")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <ProjectorStage settings={live.settings} content={live.content} customBgUrl={live.customBgUrl} className="aspect-video w-full rounded-md border" testId="operator-live" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{t("presentation.whenIdle")}</span>
            <Button size="sm" variant={(st?.idle_mode ?? "welcome") === "welcome" ? "default" : "outline"} onClick={() => write({ idle_mode: "welcome" })}><Sun className="mr-1 h-4 w-4" />{t("presentation.welcomeScreen")}</Button>
            <Button size="sm" variant={st?.idle_mode === "black" ? "default" : "outline"} onClick={() => write({ idle_mode: "black" })}><Square className="mr-1 h-4 w-4" />{t("presentation.blackScreen")}</Button>
            {!st?.blank && (st?.custom_text || cur >= 0) && <Button size="sm" variant="secondary" onClick={() => write({ blank: true })}><EyeOff className="mr-1 h-4 w-4" />{t("worship.blank")}</Button>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">{t("presentation.findContent")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <ProjectorSearch onPreview={setPreview} onSend={sendCustom} />
          {preview && (
            <div className="space-y-2 border-t pt-3">
              <Label>{t("presentation.previewLabel")}</Label>
              <ProjectorStage settings={live.settings} content={{ kind: "text", title: preview.title, text: preview.text } as StageContent} customBgUrl={live.customBgUrl} className="aspect-video w-full rounded-md border" testId="content-preview" />
              <div className="flex gap-2">
                <Button onClick={() => { sendCustom(preview); setPreview(null); }}>{t("presentation.send")}</Button>
                <Button variant="ghost" onClick={() => setPreview(null)}>{t("common.cancel")}</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="space-y-2">
        <Label>{t("worship.chooseReady")}</Label>
        <Select value={st?.service_id ?? ""} onValueChange={(v) => write({ service_id: v, item_id: null, step: 0, blank: true, custom_text: null, custom_title: null })}>
          <SelectTrigger className="h-12"><SelectValue placeholder={t("worship.chooseReady")} /></SelectTrigger>
          <SelectContent>{ready.map((s) => <SelectItem key={s.id} value={s.id}>{serviceName(t, s, i18n.language)}</SelectItem>)}</SelectContent>
        </Select>
        {ready.length === 0 && <p className="text-sm text-muted-foreground">{t("worship.noReady")}</p>}
      </div>

      {st?.service_id && (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <Card className={cn(st.blank && "opacity-60")}>
              <CardHeader className="pb-2"><CardTitle className="text-base">{st.blank ? t("worship.screenBlank") : t("worship.nowShowing")}</CardTitle></CardHeader>
              <CardContent>
                {cur >= 0 ? (<><div className="text-sm text-muted-foreground">{slides[cur].songTitle} · {sectionLabel(t, slides[cur].label)}</div><p className="mt-2 whitespace-pre-wrap text-lg">{slides[cur].text}</p></>) : <p className="text-muted-foreground">—</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">{t("worship.next")}</CardTitle></CardHeader>
              <CardContent>
                {next ? (<><div className="text-sm text-muted-foreground">{next.songTitle} · {sectionLabel(t, next.label)}</div><p className="mt-2 whitespace-pre-wrap text-lg">{next.text}</p></>) : <p className="text-muted-foreground">{t("worship.end")}</p>}
              </CardContent>
            </Card>
          </div>

          <div className="sticky bottom-20 z-10 grid grid-cols-3 gap-2 rounded-lg border bg-card p-2 md:bottom-2">
            <Button size="lg" variant="outline" className="h-14" disabled={cur <= 0} onClick={() => show(cur - 1)}><ChevronLeft className="mr-1 h-6 w-6" />{t("worship.prev")}</Button>
            <Button size="lg" variant={st.blank ? "default" : "secondary"} className="h-14" onClick={() => write({ blank: !st.blank })}>
              {st.blank ? <><Eye className="mr-2 h-5 w-5" />{t("worship.showLyrics")}</> : <><EyeOff className="mr-2 h-5 w-5" />{t("worship.blank")}</>}
            </Button>
            <Button size="lg" className="h-14" disabled={cur >= slides.length - 1} onClick={() => show(cur + 1)}>{t("worship.nextBtn")}<ChevronRight className="ml-1 h-6 w-6" /></Button>
          </div>

          <ul className="space-y-2">
            {slides.map((s, i) => (
              <li key={`${s.itemId}-${s.step}`}>
                {(i === 0 || slides[i - 1].itemId !== s.itemId) && <div className="mb-1 mt-4 font-semibold">{s.songTitle}</div>}
                <button type="button" onClick={() => show(i)}
                  className={cn("w-full rounded-md border p-3 text-left", i === cur && "border-primary bg-primary/10")}>
                  <div className="text-sm text-muted-foreground">{sectionLabel(t, s.label)}</div>
                  <div className="line-clamp-2 whitespace-pre-wrap">{s.text}</div>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">{t("presentation.appearance")}</CardTitle></CardHeader>
        <CardContent><ProjectorAppearance businessId={state.businessId} saved={live.settings} welcome={live.welcome} /></CardContent>
      </Card>
    </div>
  );
}
