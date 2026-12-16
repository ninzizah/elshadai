import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { toast } from "sonner";
import { formatCurrency, formatNumber } from "@/lib/format";
import { IngredientQuickAdd } from "@/components/ingredient-quick-add";
import { Plus, Search, AlertTriangle, PackageSearch } from "lucide-react";

export const Route = createFileRoute("/_authenticated/ingredients")({
  head: () => ({
    meta: [
      { title: "Ingredients & raw materials — Elshadai" },
      { name: "description", content: "See what you bought, what production used, what was wasted and what is still in store for every raw material." },
      { property: "og:title", content: "Ingredients & raw materials — Elshadai" },
      { property: "og:description", content: "Follow every litre and kilo: purchased, used, wasted, remaining." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: IngredientsPage,
});

type Ingredient = {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  min_stock_level: number;
  buying_price: number;
};

const WASTE_REASONS = ["damaged", "expired", "stolen", "other"] as const;

function IngredientsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const currency = business?.currency ?? "RWF";
  const canEdit = me ? me.isOwner || me.isManager : false;

  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [wasteQty, setWasteQty] = useState("");
  const [wasteReason, setWasteReason] = useState<(typeof WASTE_REASONS)[number]>("damaged");
  const [countQty, setCountQty] = useState("");
  const [busy, setBusy] = useState(false);

  const ingredients = useQuery({
    queryKey: ["ingredients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, unit, quantity, min_stock_level, buying_price")
        .eq("product_type", "ingredient")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []).map((p: any) => ({
        ...p,
        quantity: Number(p.quantity),
        min_stock_level: Number(p.min_stock_level),
        buying_price: Number(p.buying_price),
      })) as Ingredient[];
    },
  });

  const usage = useQuery({
    queryKey: ["ingredient-usage"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ingredient_consumption")
        .select("product_id, quantity, cost, output_name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const purchased = useQuery({
    queryKey: ["ingredient-purchases"],
    queryFn: async () => {
      const { data, error } = await supabase.from("inventory_purchase_items").select("product_id, quantity, line_total");
      if (error) throw error;
      return data ?? [];
    },
  });

  const wastage = useQuery({
    queryKey: ["ingredient-waste"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stock_adjustments").select("product_id, delta, reason");
      if (error) throw error;
      return data ?? [];
    },
  });

  type Stats = {
    purchased: number;
    purchaseValue: number;
    used: number;
    usedValue: number;
    waste: number;
    recount: number;
    byOutput: { name: string; quantity: number }[];
  };

  const stats = useMemo(() => {
    const map = new Map<string, Stats>();
    const get = (id: string) => {
      let s = map.get(id);
      if (!s) {
        s = { purchased: 0, purchaseValue: 0, used: 0, usedValue: 0, waste: 0, recount: 0, byOutput: [] };
        map.set(id, s);
      }
      return s;
    };
    for (const row of purchased.data ?? []) {
      const s = get(row.product_id as string);
      s.purchased += Number(row.quantity);
      s.purchaseValue += Number(row.line_total ?? 0);
    }
    for (const row of usage.data ?? []) {
      const s = get(row.product_id as string);
      const q = Number(row.quantity);
      s.used += q;
      s.usedValue += Number(row.cost ?? 0);
      const label = (row.output_name as string) || t("ingredients.otherUse");
      const hit = s.byOutput.find((o) => o.name === label);
      if (hit) hit.quantity += q;
      else s.byOutput.push({ name: label, quantity: q });
    }
    for (const row of wastage.data ?? []) {
      const s = get(row.product_id as string);
      const delta = Number(row.delta);
      if (row.reason === "recount") s.recount += delta;
      else if (delta < 0) s.waste += -delta;
    }
    for (const s of map.values()) s.byOutput.sort((a, b) => b.quantity - a.quantity);
    return map;
  }, [purchased.data, usage.data, wastage.data, t]);

  const emptyStats: Stats = { purchased: 0, purchaseValue: 0, used: 0, usedValue: 0, waste: 0, recount: 0, byOutput: [] };

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (ingredients.data ?? []).filter((i) => !term || i.name.toLowerCase().includes(term));
  }, [ingredients.data, search]);

  const current = (ingredients.data ?? []).find((i) => i.id === selected) ?? null;
  const currentStats = current ? stats.get(current.id) ?? emptyStats : emptyStats;
  /** What stock should be if every purchase, use and waste were recorded correctly. */
  const expected = current
    ? currentStats.purchased - currentStats.used - currentStats.waste + currentStats.recount
    : 0;
  const variance = current ? current.quantity - expected : 0;
  const hasHistory = currentStats.purchased > 0 || currentStats.used > 0 || currentStats.waste > 0;

  const totalValue = (ingredients.data ?? []).reduce((s, i) => s + i.quantity * i.buying_price, 0);
  const lowCount = (ingredients.data ?? []).filter((i) => i.min_stock_level > 0 && i.quantity <= i.min_stock_level).length;

  async function recordWaste() {
    if (!current) return;
    const q = Number(wasteQty || 0);
    if (q <= 0) {
      toast.error(t("ingredients.enterQuantity"));
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc("adjust_stock", {
        p_product_id: current.id,
        p_delta: -q,
        p_reason: wasteReason,
        p_note: t("ingredients.wasteNote"),
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(t("ingredients.wasteRecorded"));
      setWasteQty("");
      await qc.invalidateQueries();
    } finally {
      setBusy(false);
    }
  }

  async function recordCount() {
    if (!current) return;
    if (countQty === "") {
      toast.error(t("ingredients.enterQuantity"));
      return;
    }
    const delta = Number(countQty) - current.quantity;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("adjust_stock", {
        p_product_id: current.id,
        p_delta: delta,
        p_reason: "recount",
        p_note: t("ingredients.countNote"),
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(t("ingredients.countRecorded"));
      setCountQty("");
      await qc.invalidateQueries();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("ingredients.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("ingredients.subtitle")}</p>
        </div>
        {canEdit && (
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="mr-1 h-4 w-4" /> {t("ingredients.newIngredient")}
          </Button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{t("ingredients.count")}</div>
            <div className="mt-1 text-2xl font-semibold">{(ingredients.data ?? []).length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{t("ingredients.stockValue")}</div>
            <div className="mt-1 text-2xl font-semibold">{formatCurrency(totalValue, currency)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{t("ingredients.runningLow")}</div>
            <div className={`mt-1 text-2xl font-semibold ${lowCount ? "text-destructive" : ""}`}>{lowCount}</div>
          </CardContent>
        </Card>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder={t("ingredients.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {ingredients.isLoading ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <PackageSearch className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t("ingredients.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            {/* Desktop table */}
            <div className="hidden md:block">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-5 py-3">{t("ingredients.name")}</th>
                    <th className="px-5 py-3">{t("ingredients.inStock")}</th>
                    <th className="px-5 py-3">{t("ingredients.purchased")}</th>
                    <th className="px-5 py-3">{t("ingredients.usedInProduction")}</th>
                    <th className="px-5 py-3">{t("ingredients.waste")}</th>
                    <th className="px-5 py-3 text-right">{t("ingredients.value")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((i) => {
                    const s = stats.get(i.id) ?? emptyStats;
                    const low = i.min_stock_level > 0 && i.quantity <= i.min_stock_level;
                    return (
                      <tr
                        key={i.id}
                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                        onClick={() => setSelected(i.id)}
                      >
                        <td className="px-5 py-4">
                          <div className="font-medium">{i.name}</div>
                          {low && (
                            <Badge variant="destructive" className="mt-1">
                              {t("ingredients.low")}
                            </Badge>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          {formatNumber(i.quantity, 2)} {t(`inventory.units.${i.unit}`, { defaultValue: i.unit })}
                        </td>
                        <td className="px-5 py-4 text-muted-foreground">{formatNumber(s.purchased, 2)}</td>
                        <td className="px-5 py-4 text-muted-foreground">{formatNumber(s.used, 2)}</td>
                        <td className="px-5 py-4 text-muted-foreground">{formatNumber(s.waste, 2)}</td>
                        <td className="px-5 py-4 text-right font-medium">
                          {formatCurrency(i.quantity * i.buying_price, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="divide-y md:hidden">
              {rows.map((i) => {
                const s = stats.get(i.id) ?? emptyStats;
                const low = i.min_stock_level > 0 && i.quantity <= i.min_stock_level;
                return (
                  <button
                    key={i.id}
                    className="w-full space-y-2 p-4 text-left"
                    onClick={() => setSelected(i.id)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-medium">{i.name}</span>
                      <span className="shrink-0 text-sm">
                        {formatNumber(i.quantity, 2)} {t(`inventory.units.${i.unit}`, { defaultValue: i.unit })}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t("ingredients.purchased")} {formatNumber(s.purchased, 2)} · {t("ingredients.usedInProduction")}{" "}
                      {formatNumber(s.used, 2)} · {t("ingredients.waste")} {formatNumber(s.waste, 2)}
                    </div>
                    {low && <Badge variant="destructive">{t("ingredients.low")}</Badge>}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <IngredientQuickAdd open={addOpen} onOpenChange={setAddOpen} />

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {current && (
            <>
              <SheetHeader className="text-left">
                <SheetTitle>{current.name}</SheetTitle>
                <SheetDescription>{t("ingredients.detailHint")}</SheetDescription>
              </SheetHeader>

              <div className="mt-6 space-y-6">
                <div className="space-y-2 rounded-lg border p-4 text-sm">
                  <Row label={t("ingredients.purchased")} value={`${formatNumber(currentStats.purchased, 2)} ${current.unit}`} />
                  <Row label={t("ingredients.usedInProduction")} value={`${formatNumber(currentStats.used, 2)} ${current.unit}`} />
                  <Row label={t("ingredients.waste")} value={`${formatNumber(currentStats.waste, 2)} ${current.unit}`} />
                  {currentStats.recount !== 0 && (
                    <Row label={t("ingredients.countAdjustments")} value={`${formatNumber(currentStats.recount, 2)} ${current.unit}`} />
                  )}
                  <div className="border-t pt-2">
                    <Row label={t("ingredients.expected")} value={`${formatNumber(expected, 2)} ${current.unit}`} />
                    <Row label={t("ingredients.actual")} value={`${formatNumber(current.quantity, 2)} ${current.unit}`} strong />
                  </div>
                  {hasHistory && Math.abs(variance) > 0.001 && (
                    <div className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-destructive">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="font-medium">
                          {t("ingredients.varianceDetected", {
                            qty: formatNumber(Math.abs(variance), 2),
                            unit: current.unit,
                          })}
                        </div>
                        <p className="text-xs opacity-90">{t("ingredients.varianceHint")}</p>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-semibold">{t("ingredients.usedIn")}</h3>
                  {currentStats.byOutput.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("ingredients.noUsage")}</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {currentStats.byOutput.map((o) => (
                        <li key={o.name} className="flex items-center justify-between gap-3 rounded-md border p-3">
                          <span className="min-w-0 break-words">{o.name}</span>
                          <span className="shrink-0 text-muted-foreground">
                            {formatNumber(o.quantity, 2)} {t(`inventory.units.${current.unit}`, { defaultValue: current.unit })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {canEdit && (
                  <div className="space-y-4">
                    <div className="rounded-lg border p-4">
                      <h3 className="mb-3 text-sm font-semibold">{t("ingredients.recordWaste")}</h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label>{t("common.quantity")}</Label>
                          <Input type="number" step="0.001" value={wasteQty} onChange={(e) => setWasteQty(e.target.value)} />
                        </div>
                        <div>
                          <Label>{t("ingredients.reason")}</Label>
                          <select
                            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                            value={wasteReason}
                            onChange={(e) => setWasteReason(e.target.value as (typeof WASTE_REASONS)[number])}
                          >
                            {WASTE_REASONS.map((r) => (
                              <option key={r} value={r}>
                                {t(`inventory.reasons.${r}`, { defaultValue: r })}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <Button className="mt-3 w-full" variant="outline" onClick={recordWaste} disabled={busy}>
                        {t("ingredients.recordWaste")}
                      </Button>
                    </div>

                    <div className="rounded-lg border p-4">
                      <h3 className="mb-3 text-sm font-semibold">{t("ingredients.stockCount")}</h3>
                      <Label>{t("ingredients.countedQuantity")}</Label>
                      <Input type="number" step="0.001" value={countQty} onChange={(e) => setCountQty(e.target.value)} />
                      <p className="mt-1 text-xs text-muted-foreground">{t("ingredients.countHint")}</p>
                      <Button className="mt-3 w-full" variant="outline" onClick={recordCount} disabled={busy}>
                        {t("ingredients.saveCount")}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? "font-semibold" : ""}>{value}</span>
    </div>
  );
}
