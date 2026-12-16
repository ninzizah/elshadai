import mountains from "@/assets/projector-mountains.jpg";
import sunrise from "@/assets/projector-sunrise.jpg";
import water from "@/assets/projector-water.jpg";
import field from "@/assets/projector-field.jpg";

export type PresentationSettings = {
  font: "sans" | "serif" | "classic" | "system";
  text_size: "sm" | "md" | "lg" | "xl";
  text_align: "left" | "center" | "right";
  text_color: "white" | "ivory" | "gold" | "black";
  bg_kind: "solid" | "scenic" | "custom";
  bg_value: string;
  transition: "fade" | "cut" | "none";
  welcome_message: string | null;
  welcome_verse: string | null;
  show_date: boolean;
};

export const DEFAULT_PRESENTATION: PresentationSettings = {
  font: "sans", text_size: "md", text_align: "center", text_color: "white",
  bg_kind: "solid", bg_value: "black", transition: "fade",
  welcome_message: null, welcome_verse: null, show_date: true,
};

export const FONTS = ["sans", "serif", "classic", "system"] as const;
export const SIZES = ["sm", "md", "lg", "xl"] as const;
export const ALIGNS = ["left", "center", "right"] as const;
export const TRANSITIONS = ["fade", "cut", "none"] as const;
export const SOLIDS = ["black", "forest", "navy", "burgundy", "ivory"] as const;
export const SCENICS = ["mountains", "sunrise", "water", "field"] as const;

// Projector output is a fixed, theme-independent surface (it must look the same on any projector),
// so these are deliberate literal colours chosen for high contrast.
export const FONT_FAMILY: Record<PresentationSettings["font"], string> = {
  sans: "Karla, system-ui, sans-serif",
  serif: "'Cormorant Garamond', Georgia, serif",
  classic: "Georgia, 'Times New Roman', serif",
  system: "system-ui, Arial, sans-serif",
};
export const SIZE_SCALE: Record<PresentationSettings["text_size"], number> = { sm: 0.8, md: 1, lg: 1.2, xl: 1.4 };
export const TEXT_COLOR: Record<PresentationSettings["text_color"], string> = {
  white: "#ffffff", ivory: "#f6f1e4", gold: "#f1d58a", black: "#141414",
};
export const SOLID_COLOR: Record<(typeof SOLIDS)[number], string> = {
  black: "#000000", forest: "#14271d", navy: "#0f1a33", burgundy: "#3a1018", ivory: "#f6f1e4",
};
export const SCENIC_URL: Record<(typeof SCENICS)[number], string> = { mountains, sunrise, water, field };

/** Text colours that stay readable on a given background (dark text only on ivory). */
export function allowedTextColors(s: Pick<PresentationSettings, "bg_kind" | "bg_value">): PresentationSettings["text_color"][] {
  return s.bg_kind === "solid" && s.bg_value === "ivory" ? ["black"] : ["white", "ivory", "gold"];
}

/** Keeps a draft within the readable combinations the backend also enforces. */
export function normalise(s: PresentationSettings): PresentationSettings {
  const ok = allowedTextColors(s);
  return ok.includes(s.text_color) ? s : { ...s, text_color: ok[0] };
}
