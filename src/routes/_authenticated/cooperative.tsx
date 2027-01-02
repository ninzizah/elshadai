import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  Coins,
  Sprout,
  Factory,
  Landmark,
  Wallet,
  Boxes,
  CalendarCheck,
  BarChart3,
  Settings,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/cooperative")({
  head: () => ({
    meta: [
      { title: "Cooperative — Elshadai" },
      {
        name: "description",
        content:
          "Cooperative dashboard: members, shares, agriculture, dairy, production and cooperative finance.",
      },
      { property: "og:title", content: "Cooperative — Elshadai" },
      {
        property: "og:description",
        content:
          "Cooperative dashboard: members, shares, agriculture, dairy, production and cooperative finance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CooperativeHome,
});

type ModuleTile = {
  key: string;
  icon: typeof Users;
  /** Address of a working screen, or null while the module is not built yet. */
  to: string | null;
};

const MODULES: ModuleTile[] = [
  { key: "members", icon: Users, to: "/cooperative/members" },
  { key: "shares", icon: Coins, to: "/cooperative/shares" },
  { key: "agri", icon: Sprout, to: "/cooperative/agri" },
  { key: "production", icon: Factory, to: "/cooperative/production" },
  { key: "finance", icon: Landmark, to: "/finance" },
  { key: "payments", icon: Wallet, to: "/cooperative/payments" },
  { key: "stock", icon: Boxes, to: "/assets" },
  { key: "governance", icon: CalendarCheck, to: "/cooperative/governance" },
  { key: "reports", icon: BarChart3, to: "/reports" },
  { key: "settings", icon: Settings, to: "/settings" },
];

/** Real member counts from the database — never fabricated figures. */
function useMemberStats() {
  return useQuery({
    queryKey: ["coop-member-stats"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_members")
        .select("id, status, membership_date");
      if (error) throw error;
      const rows = data ?? [];
      const now = new Date();
      const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
      return {
        total: rows.length,
        active: rows.filter((r) => r.status === "active").length,
        newThisMonth: rows.filter((r) => r.membership_date >= monthStart).length,
      };
    },
  });
}

function CooperativeHome() {
  const { t } = useTranslation();
  const stats = useMemberStats();
  const cards = [
    { key: "statsTotal", value: stats.data?.total },
    { key: "statsActive", value: stats.data?.active },
    { key: "statsNewMonth", value: stats.data?.newThisMonth },
  ] as const;
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 pb-24">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("cooperative.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("cooperative.subtitle")}</p>
      </header>

      <div className="grid grid-cols-3 gap-3">
        {cards.map((s) => (
          <Card key={s.key}>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                {t(`cooperative.${s.key}`)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-bold">{s.value ?? "…"}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("cooperative.modulesTitle")}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((m) => {
            const Icon = m.icon;
            const body = (
              <Card
                className={
                  m.to ? "h-full transition-colors hover:bg-muted/50" : "h-full opacity-80"
                }
              >
                <CardHeader className="flex-row items-center gap-3 space-y-0 pb-2">
                  <Icon className="h-5 w-5 shrink-0 text-primary" />
                  <CardTitle className="text-base">{t(`cooperative.${m.key}`)}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-sm text-muted-foreground">{t(`cooperative.${m.key}Desc`)}</p>
                  <Badge variant={m.to ? "default" : "secondary"} className="text-[10px]">
                    {t(m.to ? "cooperative.ready" : "cooperative.soon")}
                  </Badge>
                </CardContent>
              </Card>
            );
            return m.to ? (
              <Link key={m.key} to={m.to}>
                {body}
              </Link>
            ) : (
              <div key={m.key}>{body}</div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
