import { useChurchBranding } from "@/hooks/useChurchTheme";
import { useBackgroundUrl, useChurchName, useFlatSlides, usePresentationSettings, useProjectionState } from "@/hooks/useProjection";
import { useServices, serviceName } from "@/hooks/useWorship";
import { useTranslation } from "react-i18next";
import { DEFAULT_PRESENTATION } from "@/lib/projector-presentation";
import type { StageContent } from "@/components/church/ProjectorStage";

/** Everything the congregation display shows right now, derived from the one live state row. */
export function useLiveStage() {
  const { t, i18n } = useTranslation();
  const state = useProjectionState();
  const st = state.data;
  const slides = useFlatSlides(st?.service_id ?? null);
  const settings = usePresentationSettings(state.businessId);
  const s = settings.data ?? DEFAULT_PRESENTATION;
  const bgUrl = useBackgroundUrl(s.bg_kind === "custom" ? s.bg_value : null);
  const branding = useChurchBranding(true);
  const name = useChurchName();
  const services = useServices();
  const svc = (services.data ?? []).find((x) => x.id === st?.service_id);

  const welcome: StageContent = { kind: "welcome", churchName: name.data ?? null, logoUrl: branding.data?.logoUrl ?? null, serviceTitle: svc ? serviceName(t, svc, i18n.language) : null };
  const idle: StageContent = st?.idle_mode === "black" ? { kind: "black" } : welcome;
  const cur = slides.find((x) => x.itemId === st?.item_id && x.step === st?.step);
  let content: StageContent = idle;
  if (st && !st.blank) {
    if (st.custom_text) content = { kind: "text", title: st.custom_title, text: st.custom_text };
    else if (cur) content = { kind: "text", text: cur.text };
  }
  return { state, st, slides, settings: s, customBgUrl: bgUrl.data ?? null, content, welcome };
}
