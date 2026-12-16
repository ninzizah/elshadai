import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import { useBakeryMode } from "@/hooks/useBakeryMode";
import { formatCurrency, formatNumber } from "@/lib/format";
import { ShoppingCart, ChefHat, Wheat, BookOpen, AlertTriangle, ChevronRight, LayoutDashboard } from "lucide-react";

export const Route = createFileRoute("/_authenticated/bakery")({
  head: () => ({
    meta: [
      { title: "Bakery — Elshadai" },
      { name: "description", content: "Sell bread and pastries, record what you baked and keep an eye on ingredients." },
      { property: "og:title", content: "Bakery — Elshadai" },
      { property: "og:description", content: "Sell bread and pastries, record what you baked and keep an eye on ingredients." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BakeryHome,
});

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function BakeryHome() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const bakery = useBakeryMode();
  const currency = business?.currency ?? "RWF";
  const canSeeMoney = !me || me.isOwner || me.isManager;
  const deptId = bakery.bakeryDepartmentId;

  const todayIso = startOfToday().toISOString();
  const todayDate = todayIso.slice(0, 10);

  const sales = useQuery({
    queryKey: ["bakery-sales", todayIso, deptId],
    queryFn: async () => {
      let q = supabase.from("sales").select("id, total, profit, department_id").gte("created_at", todayIso);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  const lines = useQuery({
    queryKey: ["bakery-lines", todayIso],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sale_lines")
        .select("item_name, quantity, department_id")
        .gte("sold_at", todayIso);
      if (error) throw error;
      return data ?? [];
    },
  });

  const production = useQuery({
    queryKey: ["bakery-production", todayDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_records")
        .select("product_name, produced, wasted, department_id")
        .eq("production_date", todayDate);
      if (error) throw error;
      return data ?? [];
    },
  });

  const products = useQuery({
    queryKey: ["bakery-products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, unit, quantity, min_stock_level, product_type, is_active")
        .eq("is_active", true);
      if (error) throw error;
      return data ?? [];
    },
  });

  // In a mixed business only the bakery department counts; a pure bakery counts everything.
  const mine = <T extends { department_id: string | null }>(rows: T[]) =>
    deptId && bakery.isManager && (business?.business_types?.length ?? 0) > 1
      ? rows.filter((r) => r.department_id === deptId || r.department_id === null)
      : rows;

  const todaySales = mine(sales.data ?? []);
  const revenue = todaySales.reduce((s, x) => s + Number(x.total), 0);
  const profit = todaySales.reduce((s, x) => s + Number(x.profit), 0);
  const itemsSold = mine(lines.data ?? []).reduce((s, x) => s + Number(x.quantity), 0);

  const produced = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of mine(production.data ?? [])) m.set(r.product_name, (m.get(r.product_name) ?? 0) + Number(r.produced));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [production.data, deptId]);
  const producedTotal = produced.reduce((s, [, q]) => s + q, 0);

  const lowIngredients = (products.data ?? []).filter(
    (p) => p.product_type === "ingredient" && Number(p.quantity) <= Number(p.min_stock_level),
  );
  const lowProducts = (products.data ?? []).filter(
    (p) => p.product_type !== "ingredient" && Number(p.quantity) <= Number(p.min_stock_level),
  );

  const hour = new Date().getHours();
  const greetKey = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const firstName = (me?.name ?? "").split(" ")[0];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold">
          {t(`bakery.greet.${greetKey}`)}{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="text-sm text-muted-foreground">{t("bakery.subtitle")}</p>
      </header>

      {/* Two big things a bakery worker does */}
      <div className="grid grid-cols-2 gap-3">
        <Button asChild className="h-24 flex-col gap-2 text-base">
          <Link to="/sales">
            <ShoppingCart className="h-7 w-7" /> {t("bakery.sell")}
          </Link>
        </Button>
        <Button asChild variant="secondary" className="h-24 flex-col gap-2 text-base">
          <Link to="/production">
            <ChefHat className="h-7 w-7" /> {t("bakery.produce")}
          </Link>
        </Button>
      </div>

      {/* Today */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("bakery.today")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <div className="text-xs text-muted-foreground">{t("bakery.itemsSold")}</div>
            <div className="text-2xl font-bold">{formatNumber(itemsSold)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{t("bakery.salesTotal")}</div>
            <div className="text-2xl font-bold">{formatCurrency(revenue, currency)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{t("bakery.baked")}</div>
            <div className="text-2xl font-bold">{formatNumber(producedTotal)}</div>
          </div>
          {canSeeMoney && (
            <div>
              <div className="text-xs text-muted-foreground">{t("bakery.profit")}</div>
              <div className={"text-2xl font-bold " + (profit < 0 ? "text-destructive" : "text-primary")}>
                {formatCurrency(profit, currency)}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* What was baked today */}
      {produced.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("bakery.bakedToday")}</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {produced.slice(0, 8).map(([name, qty]) => (
              <div key={name} className="flex items-center justify-between py-2 text-sm">
                <span className="min-w-0 truncate">{name}</span>
                <span className="font-semibold">{formatNumber(qty)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Needs attention */}
      {(lowIngredients.length > 0 || lowProducts.length > 0) && (
        <Card className="border-warning/50">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-warning" /> {t("bakery.attention")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {lowIngredients.length > 0 && (
              <Link to="/ingredients" className="flex items-center justify-between rounded-md border p-3 text-sm hover:bg-accent">
                <span>
                  {t("bakery.lowIngredients", { count: lowIngredients.length })}
                  <span className="block text-xs text-muted-foreground">
                    {lowIngredients.slice(0, 3).map((p) => p.name).join(", ")}
                    {lowIngredients.length > 3 ? "…" : ""}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </Link>
            )}
            {lowProducts.length > 0 && (
              <Link to="/production" className="flex items-center justify-between rounded-md border p-3 text-sm hover:bg-accent">
                <span>
                  {t("bakery.lowProducts", { count: lowProducts.length })}
                  <span className="block text-xs text-muted-foreground">
                    {lowProducts.slice(0, 3).map((p) => p.name).join(", ")}
                    {lowProducts.length > 3 ? "…" : ""}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </Link>
            )}
          </CardContent>
        </Card>
      )}

      {/* Secondary shortcuts */}
      <div className="grid grid-cols-2 gap-3">
        <Button asChild variant="outline" className="h-14 justify-start gap-3">
          <Link to="/ingredients"><Wheat className="h-5 w-5" /> {t("nav.ingredients")}</Link>
        </Button>
        <Button asChild variant="outline" className="h-14 justify-start gap-3">
          <Link to="/recipes"><BookOpen className="h-5 w-5" /> {t("nav.recipes")}</Link>
        </Button>
        {canSeeMoney && (
          <Button asChild variant="ghost" className="col-span-2 h-12 justify-between">
            <Link to="/dashboard">
              <span className="flex items-center gap-3"><LayoutDashboard className="h-5 w-5" /> {t("bakery.fullDashboard")}</span>
              <ChevronRight className="h-4 w-4" />
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
