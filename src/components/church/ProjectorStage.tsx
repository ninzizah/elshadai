import { useTranslation } from "react-i18next";
import {
  FONT_FAMILY, SCENIC_URL, SIZE_SCALE, SOLID_COLOR, TEXT_COLOR, type PresentationSettings,
} from "@/lib/projector-presentation";
import { cn } from "@/lib/utils";

export type StageContent =
  | { kind: "black" }
  | { kind: "welcome"; churchName: string | null; logoUrl: string | null; serviceTitle?: string | null }
  | { kind: "text"; title?: string | null; text: string };

/**
 * The congregation picture. Sized with container units so the same component renders the
 * full-screen projector and the small operator preview identically.
 */
export function ProjectorStage({ settings, content, customBgUrl, className, testId }: {
  settings: PresentationSettings; content: StageContent; customBgUrl?: string | null; className?: string; testId?: string;
}) {
  const { t, i18n } = useTranslation();
  const color = TEXT_COLOR[settings.text_color];
  let bg: React.CSSProperties = { backgroundColor: "#000" };
  let overlay = false;
  if (content.kind !== "black") {
    if (settings.bg_kind === "solid") bg = { backgroundColor: SOLID_COLOR[settings.bg_value as keyof typeof SOLID_COLOR] ?? "#000" };
    else {
      const url = settings.bg_kind === "scenic" ? SCENIC_URL[settings.bg_value as keyof typeof SCENIC_URL] : customBgUrl;
      bg = { backgroundColor: "#000", backgroundImage: url ? `url("${url}")` : undefined, backgroundSize: "cover", backgroundPosition: "center" };
      overlay = true; // darken photos so light text always stays readable
    }
  }
  const animate = settings.transition === "fade" ? "animate-in fade-in duration-700 motion-reduce:animate-none" : "";
  const align = settings.text_align === "left" ? "text-left items-start" : settings.text_align === "right" ? "text-right items-end" : "text-center items-center";

  let body: React.ReactNode = null;
  let key = "black";
  if (content.kind === "text") {
    const len = content.text.length;
    const base = len > 400 ? 3.2 : len > 220 ? 4.2 : len > 120 ? 5.2 : 6.2;
    key = `t:${content.title ?? ""}:${content.text}`;
    body = (
      <div className={cn("flex w-full flex-col gap-[1.5cqw]", align)}>
        {content.title && <div className="font-semibold opacity-80" style={{ fontSize: `${2.4 * SIZE_SCALE[settings.text_size]}cqw` }}>{content.title}</div>}
        <p className="whitespace-pre-wrap font-semibold leading-tight" style={{ fontSize: `${base * SIZE_SCALE[settings.text_size]}cqw` }} data-testid="projector-text">{content.text}</p>
      </div>
    );
  } else if (content.kind === "welcome") {
    key = "welcome";
    const date = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
    body = (
      <div className={cn("flex w-full flex-col gap-[1.6cqw]", align)} data-testid="projector-welcome">
        {content.logoUrl && <img src={content.logoUrl} alt="" className="max-h-[14cqw] max-w-[30cqw] object-contain" />}
        <div className="font-semibold leading-tight" style={{ fontSize: `${5.2 * SIZE_SCALE[settings.text_size]}cqw` }}>{content.churchName || t("presentation.defaultChurch")}</div>
        <div style={{ fontSize: `${3 * SIZE_SCALE[settings.text_size]}cqw` }}>{settings.welcome_message || t("presentation.defaultWelcome")}</div>
        {content.serviceTitle && <div className="opacity-85" style={{ fontSize: `${2.4 * SIZE_SCALE[settings.text_size]}cqw` }}>{content.serviceTitle}</div>}
        {settings.show_date && !content.serviceTitle && <div className="opacity-75" style={{ fontSize: `${2 * SIZE_SCALE[settings.text_size]}cqw` }}>{date}</div>}
        {settings.welcome_verse && <p className="mt-[1cqw] max-w-[80cqw] whitespace-pre-wrap italic opacity-90" style={{ fontSize: `${2.4 * SIZE_SCALE[settings.text_size]}cqw` }}>{settings.welcome_verse}</p>}
      </div>
    );
  }

  return (
    <div className={cn("relative overflow-hidden", className)} style={{ ...bg, color, fontFamily: FONT_FAMILY[settings.font], containerType: "inline-size" }} data-testid={testId}>
      {overlay && <div className="absolute inset-0" style={{ backgroundColor: "rgba(0,0,0,0.5)" }} />}
      <div key={key} className={cn("relative flex h-full w-full items-center p-[5cqw]", animate)}>{body}</div>
    </div>
  );
}
