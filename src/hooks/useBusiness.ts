import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect } from "react";
import i18n, { applyOrgTerms } from "@/lib/i18n";
import { orgTypeOf } from "@/lib/org-types";

export function useSession() {
  return useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
    staleTime: 30_000,
  });
}

export function useBusiness() {
  const q = useQuery({
    queryKey: ["business"],
    queryFn: async () => {
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return null;
      const { data, error } = await supabase
        .from("businesses")
        .select("*")
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    staleTime: 60_000,
  });

  // The person's own saved language wins; the business language is only a fallback.
  const pref = useQuery({
    queryKey: ["my-language"],
    queryFn: async () => {
      const { data: s } = await supabase.auth.getSession();
      if (!s.session) return null;
      const { data } = await (supabase as any)
        .from("user_preferences")
        .select("language")
        .eq("user_id", s.session.user.id)
        .maybeSingle();
      return (data?.language as string | undefined) ?? null;
    },
    staleTime: 60_000,
  });
  const lang = pref.isLoading ? null : (pref.data ?? q.data?.language ?? null);
  useEffect(() => {
    if (lang && i18n.language !== lang) i18n.changeLanguage(lang);
  }, [lang]);

  const org = orgTypeOf(q.data as { org_type?: string } | null | undefined);
  useEffect(() => {
    if (q.data) applyOrgTerms(org);
  }, [org, q.data]);

  return q;
}
/**
 * The signed-in person's organisation type. Owners read it from their business;
 * staff cannot read the business row, so the backend reports it for them.
 * Only selects menus and wording — every permission is still checked by the backend.
 */
export function useOrgType() {
  const { data: business, isLoading } = useBusiness();
  const rpc = useQuery({
    queryKey: ["current-org-type"],
    enabled: !isLoading && !business,
    queryFn: async () => {
      const { data: s } = await supabase.auth.getSession();
      if (!s.session) return null;
      return ((await (supabase as any).rpc("current_org_type")).data as string | null) ?? null;
    },
    staleTime: 300_000,
  });
  const raw = business ? (business as { org_type?: string }).org_type : rpc.data;
  const known = !!business || (rpc.isSuccess && !!rpc.data);
  const org = orgTypeOf({ org_type: raw ?? null });
  useEffect(() => {
    if (!business && known) applyOrgTerms(org);
  }, [business, known, org]);
  return { org, known };
}
