import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Maximize, X } from "lucide-react";
import { ProjectorStage } from "@/components/church/ProjectorStage";
import { useLiveStage } from "@/hooks/useLiveStage";

export const Route = createFileRoute("/_authenticated/church-worship_/display")({
  head: () => ({
    meta: [
      { title: "Projector display — Elshadai" },
      { name: "description", content: "Full-screen lyrics display for the church projector." },
      { property: "og:title", content: "Projector display — Elshadai" },
      { property: "og:description", content: "Large, readable song lyrics and welcome screen for the congregation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Display,
});

// Congregation output only: no search or operator controls live here.
function Display() {
  const { t } = useTranslation();
  const live = useLiveStage();
  return (
    <div className="group fixed inset-0 z-[100]" data-testid="projector-display">
      <ProjectorStage settings={live.settings} content={live.content} customBgUrl={live.customBgUrl} className="h-full w-full" />
      <div className="absolute right-3 top-3 flex gap-2 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <button type="button" aria-label={t("worship.fullscreen")} className="rounded bg-white/10 p-3" onClick={() => document.documentElement.requestFullscreen?.()}><Maximize className="h-5 w-5" /></button>
        <Link to="/church-worship" aria-label={t("common.close")} className="rounded bg-white/10 p-3"><X className="h-5 w-5" /></Link>
      </div>
    </div>
  );
}
