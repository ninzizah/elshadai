import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { formatCurrency, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/admin/businesses")({
  head: () => ({ meta: [{ title: "Businesses — Admin" }] }),
  component: AdminBusinesses,
});

function AdminBusinesses() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [q, setQ] = useState("");

  const businesses = useQuery({
    queryKey: ["admin-businesses"],
    queryFn: async () => {
      const { data } = await supabase
        .from("businesses")
        .select("*")
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });
  const productCounts = useQuery({
    queryKey: ["admin-product-counts"],
    queryFn: async () => {
      const { data } = await supabase.from("products").select("business_id");
      const map = new Map<string, number>();
      (data ?? []).forEach((r: any) => map.set(r.business_id, (map.get(r.business_id) ?? 0) + 1));
      return map;
    },
  });
  const salesTotals = useQuery({
    queryKey: ["admin-sales-totals"],
    queryFn: async () => {
      const { data } = await supabase.from("sales").select("business_id, total");
      const count = new Map<string, number>();
      const rev = new Map<string, number>();
      (data ?? []).forEach((r: any) => {
        count.set(r.business_id, (count.get(r.business_id) ?? 0) + 1);
        rev.set(r.business_id, (rev.get(r.business_id) ?? 0) + Number(r.total));
      });
      return { count, rev };
    },
  });

  const filtered = useMemo(() => {
    const list = businesses.data ?? [];
    if (!q) return list;
    const term = q.toLowerCase();
    return list.filter((b: any) =>
      (b.name ?? "").toLowerCase().includes(term) ||
      (b.owner_name ?? "").toLowerCase().includes(term) ||
      (b.phone ?? "").toLowerCase().includes(term) ||
      (b.email ?? "").toLowerCase().includes(term),
    );
  }, [businesses.data, q]);

  async function toggleStatus(b: any) {
    const next = b.status === "suspended" ? "active" : "suspended";
    if (!confirm(next === "suspended" ? t("admin.confirmSuspend") : t("admin.confirmReactivate"))) return;
    const { error } = await supabase.from("businesses").update({ status: next }).eq("id", b.id);
    if (error) { toast.error(error.message); return; }
    const { data: sess } = await supabase.auth.getSession();
    if (sess.session) {
      await supabase.from("admin_actions").insert({
        admin_id: sess.session.user.id,
        target_user_id: b.owner_id,
        target_business_id: b.id,
        kind: next === "suspended" ? "business_suspended" : "business_reactivated",
        note: `Business ${b.name} ${next}`,
      });
    }
    toast.success(t("common.success"));
    qc.invalidateQueries({ queryKey: ["admin-businesses"] });
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t("admin.businesses")}</h1>
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input placeholder={t("common.search")} value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
      </div>
      <div className="grid gap-3">
        {filtered.map((b: any) => {
          const pc = productCounts.data?.get(b.id) ?? 0;
          const sc = salesTotals.data?.count.get(b.id) ?? 0;
          const rev = salesTotals.data?.rev.get(b.id) ?? 0;
          const suspended = b.status === "suspended";
          return (
            <Card key={b.id}>
              <CardContent className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="font-semibold">{b.name}</div>
                      {suspended && <Badge variant="destructive">{t("admin.suspended")}</Badge>}
                      {!suspended && <Badge variant="secondary">{t("admin.active")}</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {t("admin.owner")}: {b.owner_name} · {b.phone}{b.email ? ` · ${b.email}` : ""} · {b.country}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t("admin.createdAt")}: {new Date(b.created_at).toLocaleDateString()} · {t("admin.lastActive")}: {b.last_active_at ? new Date(b.last_active_at).toLocaleString() : t("admin.never")}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-sm">
                    <div className="text-center">
                      <div className="text-xs text-muted-foreground">{t("admin.productsCol")}</div>
                      <div className="font-medium">{formatNumber(pc)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-muted-foreground">{t("admin.salesCol")}</div>
                      <div className="font-medium">{formatNumber(sc)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-muted-foreground">{t("admin.revenueCol")}</div>
                      <div className="font-medium">{formatCurrency(rev, b.currency ?? "RWF")}</div>
                    </div>
                    <Button variant={suspended ? "default" : "outline"} size="sm" onClick={() => toggleStatus(b)}>
                      {suspended ? t("admin.reactivate") : t("admin.suspend")}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {filtered.length === 0 && <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{t("common.empty")}</CardContent></Card>}
      </div>
    </div>
  );
}