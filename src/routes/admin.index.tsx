import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatNumber } from "@/lib/format";
import { Users, Store, Package, Receipt, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Admin overview — Elshadai" }] }),
  component: AdminOverview,
});

function AdminOverview() {
  const { t } = useTranslation();
  const stats = useQuery({
    queryKey: ["admin-overview"],
    queryFn: async () => {
      const { data } = await supabase.from("admin_overview_stats").select("*").maybeSingle();
      return data;
    },
  });

  const s = stats.data ?? {} as any;
  const cards = [
    { label: t("admin.totalUsers"), value: s.total_users ?? 0, icon: Users },
    { label: t("admin.totalBusinesses"), value: s.total_businesses ?? 0, icon: Store },
    { label: t("admin.activeBusinesses"), value: s.active_last_30d ?? 0, icon: TrendingUp },
    { label: t("admin.suspendedBusinesses"), value: s.suspended_businesses ?? 0, icon: Store },
    { label: t("admin.totalProducts"), value: s.total_products ?? 0, icon: Package },
    { label: t("admin.totalSales"), value: s.total_sales ?? 0, icon: Receipt },
    { label: t("admin.totalRevenue"), value: s.total_revenue ?? 0, icon: TrendingUp },
    { label: t("admin.newSignups7d"), value: s.new_businesses_7d ?? 0, icon: Users },
    { label: t("admin.newSignups30d"), value: s.new_businesses_30d ?? 0, icon: Users },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t("admin.overview")}</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Card key={c.label}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">{c.label}</CardTitle>
                <Icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent><div className="text-2xl font-bold">{formatNumber(Number(c.value))}</div></CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}