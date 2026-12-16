import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/admin/activity")({
  head: () => ({ meta: [{ title: "Activity — Admin" }] }),
  component: AdminActivity,
});

function AdminActivity() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<string>("all");

  const activity = useQuery({
    queryKey: ["admin-activity"],
    queryFn: async () => (await supabase.from("activity_log").select("*").order("created_at", { ascending: false }).limit(500)).data ?? [],
  });
  const adminActions = useQuery({
    queryKey: ["admin-admin-actions"],
    queryFn: async () => (await supabase.from("admin_actions").select("*").order("created_at", { ascending: false }).limit(500)).data ?? [],
  });
  const businesses = useQuery({
    queryKey: ["admin-activity-businesses"],
    queryFn: async () => (await supabase.from("businesses").select("id, name")).data ?? [],
  });

  const bizMap = useMemo(() => {
    const m = new Map<string, string>();
    (businesses.data ?? []).forEach((b: any) => m.set(b.id, b.name));
    return m;
  }, [businesses.data]);

  const merged = useMemo(() => {
    const a = (activity.data ?? []).map((r: any) => ({
      id: `a-${r.id}`, at: r.created_at, kind: r.kind, description: r.description, biz: bizMap.get(r.business_id) ?? "—", source: "activity",
    }));
    const b = (adminActions.data ?? []).map((r: any) => ({
      id: `x-${r.id}`, at: r.created_at, kind: `admin:${r.kind}`, description: r.note ?? r.kind, biz: bizMap.get(r.target_business_id) ?? "—", source: "admin",
    }));
    const all = [...a, ...b].sort((x, y) => (x.at < y.at ? 1 : -1));
    if (kind === "all") return all;
    return all.filter((r) => r.kind === kind || (kind === "admin" && r.source === "admin"));
  }, [activity.data, adminActions.data, bizMap, kind]);

  const kinds = useMemo(() => {
    const set = new Set<string>();
    (activity.data ?? []).forEach((r: any) => set.add(r.kind));
    return Array.from(set).sort();
  }, [activity.data]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("admin.activity")}</h1>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("common.all")}</SelectItem>
            <SelectItem value="admin">Admin actions</SelectItem>
            {kinds.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        {merged.map((r) => (
          <Card key={r.id}>
            <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge variant={r.source === "admin" ? "default" : "secondary"}>{r.kind}</Badge>
                  <span className="truncate">{r.description}</span>
                </div>
                <div className="text-xs text-muted-foreground">{r.biz}</div>
              </div>
              <div className="text-xs text-muted-foreground">{new Date(r.at).toLocaleString()}</div>
            </CardContent>
          </Card>
        ))}
        {merged.length === 0 && <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{t("common.empty")}</CardContent></Card>}
      </div>
    </div>
  );
}