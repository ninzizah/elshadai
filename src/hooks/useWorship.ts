import { useQuery } from "@tanstack/react-query";
import { db, type SetItem, type Song } from "@/lib/church-worship";

export type Svc = { id: string; service_date: string; service_type: string; title: string | null; setlist_ready: boolean };

export function useChurchRoles() {
  return useQuery({
    queryKey: ["my-church-roles"],
    queryFn: async () => { const { data, error } = await db.rpc("my_church_roles"); if (error) throw error; return (data ?? []) as string[]; },
  });
}

export function useSongs() {
  return useQuery({
    queryKey: ["church-songs"],
    queryFn: async () => {
      const { data, error } = await db.from("church_songs").select("id, title, song_key, tempo, versions").order("title");
      if (error) throw error;
      return (data ?? []) as Song[];
    },
  });
}

export function useServices() {
  return useQuery({
    queryKey: ["church-services-setlist"],
    queryFn: async () => {
      const { data, error } = await db.from("church_services").select("id, service_date, service_type, title, setlist_ready").order("service_date", { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []) as Svc[];
    },
  });
}

export function useSetItems(serviceId: string | null) {
  return useQuery({
    queryKey: ["church-setlist", serviceId],
    enabled: !!serviceId,
    queryFn: async () => {
      const { data, error } = await db.from("church_setlist_items").select("id, service_id, song_id, position, language").eq("service_id", serviceId).order("position");
      if (error) throw error;
      return (data ?? []) as SetItem[];
    },
  });
}

export function serviceName(t: (k: string) => string, s: Svc, lang: string) {
  return `${new Date(s.service_date + "T00:00:00").toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" })} · ${s.title || t(`church.services.types.${s.service_type}`)}`;
}
