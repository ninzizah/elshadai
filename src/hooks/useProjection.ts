import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSetItems, useSongs } from "@/hooks/useWorship";
import { db, slidesFor } from "@/lib/church-worship";
import { DEFAULT_PRESENTATION, type PresentationSettings } from "@/lib/projector-presentation";

export type ProjState = { business_id: string; service_id: string | null; item_id: string | null; step: number; blank: boolean; idle_mode?: "welcome" | "black"; custom_title?: string | null; custom_text?: string | null; updated_at: string };
export type FlatSlide = { itemId: string; step: number; label: string; text: string; songTitle: string };

/** Live projection state for the signed-in church, kept current through the backend's realtime feed. */
export function useProjectionState() {
  const qc = useQueryClient();
  // Staff cannot read the businesses row, so ask the backend which church this person belongs to.
  const me = useQuery({
    queryKey: ["current-business-id"],
    queryFn: async () => { const { data, error } = await db.rpc("current_business_id"); if (error) throw error; return data as string | null; },
    staleTime: 300_000,
  });
  const bid = me.data ?? undefined;
  const q = useQuery({
    queryKey: ["church-projection", bid],
    enabled: !!bid,
    queryFn: async () => {
      const { data, error } = await db.from("church_projection_state").select("*").eq("business_id", bid).maybeSingle();
      if (error) throw error;
      return (data ?? null) as ProjState | null;
    },
  });
  useEffect(() => {
    if (!bid) return;
    const ch = db.channel(`projection-${bid}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "church_projection_state", filter: `business_id=eq.${bid}` },
        (p: any) => qc.setQueryData(["church-projection", bid], p.new && p.new.business_id ? p.new : null))
      .subscribe((status: string) => { if (status === "SUBSCRIBED") qc.invalidateQueries({ queryKey: ["church-projection", bid] }); });
    return () => { db.removeChannel(ch); };
  }, [bid, qc]);
  return { ...q, businessId: bid };
}

export function useFlatSlides(serviceId: string | null) {
  const items = useSetItems(serviceId);
  const songs = useSongs();
  return useMemo<FlatSlide[]>(() => {
    const byId = new Map((songs.data ?? []).map((s) => [s.id, s]));
    const out: FlatSlide[] = [];
    for (const it of items.data ?? []) {
      const s = byId.get(it.song_id);
      if (!s) continue;
      slidesFor(s.versions?.[it.language]).forEach((sl, step) => out.push({ itemId: it.id, step, label: sl.label, text: sl.text, songTitle: s.title }));
    }
    return out;
  }, [items.data, songs.data]);
}

/** This church's projector appearance (shared by operator and display), live-updated. */
export function usePresentationSettings(businessId: string | undefined) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["church-presentation", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await db.from("church_presentation_settings").select("*").eq("business_id", businessId).maybeSingle();
      if (error) throw error;
      return { ...DEFAULT_PRESENTATION, ...(data ?? {}) } as PresentationSettings;
    },
  });
  useEffect(() => {
    if (!businessId) return;
    const ch = db.channel(`presentation-${businessId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "church_presentation_settings", filter: `business_id=eq.${businessId}` },
        () => qc.invalidateQueries({ queryKey: ["church-presentation", businessId] }))
      .subscribe();
    return () => { db.removeChannel(ch); };
  }, [businessId, qc]);
  return q;
}

/** Short-lived private link to a custom background; only this church's members can create it. */
export function useBackgroundUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ["church-bg-url", path],
    enabled: !!path,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data } = await db.storage.from("church-backgrounds").createSignedUrl(path, 3600);
      return (data?.signedUrl ?? null) as string | null;
    },
  });
}

export function useChurchName() {
  return useQuery({
    queryKey: ["church-display-name"],
    staleTime: 600_000,
    queryFn: async () => { const { data } = await db.rpc("church_display_name"); return (data ?? null) as string | null; },
  });
}
