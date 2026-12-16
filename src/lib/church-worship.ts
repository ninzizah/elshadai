import { supabase } from "@/integrations/supabase/client";

export const db = supabase as any;
export const SONG_LANGS = ["en", "fr", "rw", "sw"] as const;
export type SongLang = (typeof SONG_LANGS)[number];
export const SECTION_TYPES = ["verse", "chorus", "bridge", "pre_chorus", "intro", "outro", "tag"] as const;

export type Section = { type: string; text: string };
export type Version = { sections: Section[]; order: number[] };
export type Song = { id: string; title: string; song_key: string | null; tempo: number | null; versions: Partial<Record<SongLang, Version>> };
export type SetItem = { id: string; service_id: string; song_id: string; position: number; language: SongLang };
export type Slide = { label: string; text: string };

/** Sections in play order (falls back to written order). Missing indexes are skipped. */
export function slidesFor(v: Version | undefined): Slide[] {
  if (!v) return [];
  const order = v.order?.length ? v.order : v.sections.map((_, i) => i);
  const counts: Record<string, number> = {};
  const labelOf = (i: number) => {
    const s = v.sections[i];
    const sameType = v.sections.filter((x) => x.type === s.type).length;
    const n = v.sections.slice(0, i + 1).filter((x) => x.type === s.type).length;
    return sameType > 1 ? `${s.type}:${n}` : s.type;
  };
  void counts;
  return order.filter((i) => v.sections[i]?.text?.trim()).map((i) => ({ label: labelOf(i), text: v.sections[i].text }));
}

/** Human label for "verse:2" style keys. */
export function sectionLabel(t: (k: string) => string, key: string) {
  const [type, n] = key.split(":");
  return `${t(`worship.sections.${type}`)}${n ? ` ${n}` : ""}`;
}
