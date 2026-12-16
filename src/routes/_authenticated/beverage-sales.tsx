import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useActiveDepartments, useMe } from "@/hooks/useDepartments";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { formatCurrency, formatNumber } from "@/lib/format";
import { formatVolume, toMl } from "@/lib/beverages";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { CupSoda, Minus, Plus, Trash2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/beverage-sales")({
  head: () => ({
    meta: [
      { title: "Beverage sales — Elshadai" },
      { name: "description", content: "Fast cashier screen for selling tea, coffee, juice and other drinks by serving size, with automatic cost and profit." },
      { property: "og:title", content: "Beverage sales — Elshadai" },
      { property: "og:description", content: "Tap a cup size to sell a drink; volume, cost and profit are calculated automatically." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BeverageSalesPage,
});

const NONE = "__none__";

type Recipe = { id: string; name: string; is_active: boolean };
type ServingSize = { id: string; recipe_id: string | null; name: string; volume: number; unit: string; price: number; is_active: boolean };
type Batch = { id: string; recipe_id: string | null; remaining_quantity: number; unit: string };
type Line = { servingId: string; count: number };

function BeverageSalesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const { data: departments } = useActiveDepartments();
  const { data: accounts } = useActivePaymentAccounts();
  const currency = business?.currency ?? "RWF";
  const isManager = me ? me.isOwner || me.isManager : false;

  const recipes = useQuery({
    queryKey: ["bev-recipes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("recipes").select("id, name, is_active").order("name");
      if (error) throw error;
      return (data ?? []) as Recipe[];
    },
  });
  const servings = useQuery({
    queryKey: ["bev-servings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("serving_sizes")
        .select("id, recipe_id, name, volume, unit, price, is_active")
        .order("volume");
      if (error) throw error;
      return (data ?? []) as ServingSize[];
    },
  });
  const batches = useQuery({
    queryKey: ["bev-batches"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_batches")
        .select("id, recipe_id, remaining_quantity, unit")
        .gt("remaining_quantity", 0);
      if (error) throw error;
      return (data ?? []) as Batch[];
    },
  });
  const customers = useQuery({
    queryKey: ["customers-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("id, name").order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
  const definitions = useQuery({
    queryKey: ["bev-definitions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("beverages")
        .select("id, recipe_id, name, is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; recipe_id: string; name: string; is_active: boolean }[];
    },
  });
  const todaySales = useQuery({
    queryKey: ["bev-sales-today"],
    queryFn: async () => {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const { data, error } = await supabase
        .from("restaurant_sales")
        .select("id, item_name, quantity, total, profit, volume, sold_at")
        .not("serving_size_id", "is", null)
        .gte("sold_at", start.toISOString())
        .order("sold_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as { id: string; item_name: string; quantity: number; total: number; profit: number; volume: number; sold_at: string }[];
    },
  });

  const [lines, setLines] = useState<Line[]>([]);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [accountId, setAccountId] = useState<string>(NONE);
  const [customerId, setCustomerId] = useState<string>(NONE);
  const [departmentId, setDepartmentId] = useState<string>(NONE);
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");

  const servingById = useMemo(() => new Map((servings.data ?? []).map((s) => [s.id, s])), [servings.data]);
  const remainingByRecipe = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of batches.data ?? []) {
      if (!b.recipe_id) continue;
      m.set(b.recipe_id, (m.get(b.recipe_id) ?? 0) + toMl(b.remaining_quantity, b.unit));
    }
    return m;
  }, [batches.data]);

  const cards = useMemo(() => {
    const defs = definitions.data ?? [];
    // Beverage definitions drive the till when they exist; otherwise fall back to recipes.
    const list = defs.length
      ? defs.filter((b) => b.is_active).map((b) => ({ id: b.recipe_id, name: b.name }))
      : (recipes.data ?? []).filter((r) => r.is_active).map((r) => ({ id: r.id, name: r.name }));
    return list
      .map((r) => ({
        recipe: r,
        sizes: (servings.data ?? []).filter((s) => s.recipe_id === r.id && s.is_active),
        remainingMl: remainingByRecipe.get(r.id) ?? 0,
      }))
      .filter((c) => c.sizes.length > 0);
  }, [recipes.data, definitions.data, servings.data, remainingByRecipe]);

  const cartTotal = lines.reduce((s, l) => s + (servingById.get(l.servingId)?.price ?? 0) * l.count, 0);
  const cartVolume = lines.reduce((s, l) => {
    const ss = servingById.get(l.servingId);
    return s + (ss ? toMl(ss.volume, ss.unit) * l.count : 0);
  }, 0);

  function addLine(servingId: string) {
    setLines((prev) => {
      const found = prev.find((l) => l.servingId === servingId);
      if (found) return prev.map((l) => (l.servingId === servingId ? { ...l, count: l.count + 1 } : l));
      return [...prev, { servingId, count: 1 }];
    });
  }
  function bump(servingId: string, delta: number) {
    setLines((prev) =>
      prev
        .map((l) => (l.servingId === servingId ? { ...l, count: l.count + delta } : l))
        .filter((l) => l.count > 0),
    );
  }

  const confirm = useMutation({
    mutationFn: async () => {
      if (lines.length === 0) throw new Error(t("beverageSales.emptyCart"));
      if (method === "credit" && customerId === NONE) throw new Error(t("beverageSales.creditNeedsCustomer"));
      if (override && !overrideReason.trim()) throw new Error(t("beverageSales.overrideNeedsReason"));
      // One RPC for the whole cart: every line is saved, or none is.
      const { error } = await supabase.rpc("record_beverage_cart", {
        p_lines: lines.map((l) => ({ serving_size_id: l.servingId, count: l.count })),
        p_payment_method: method,
        p_payment_account_id: accountId === NONE ? undefined : accountId,
        p_customer_id: customerId === NONE ? undefined : customerId,
        p_department_id: departmentId === NONE ? undefined : departmentId,
        p_override: override,
        p_override_reason: override ? overrideReason.trim() : undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-batches"] });
      qc.invalidateQueries({ queryKey: ["bev-sales"] });
      qc.invalidateQueries({ queryKey: ["bev-sales-today"] });
      qc.invalidateQueries({ queryKey: ["dashboard-debts"] });
      toast.success(t("beverageSales.saleRecorded"));
      setLines([]);
      setOverride(false);
      setOverrideReason("");
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  return (
    <div className="space-y-6 pb-40">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <CupSoda className="h-6 w-6 text-primary" /> {t("beverageSales.title")}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("beverageSales.subtitle")}</p>
      </div>

      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("beverageSales.nothingToSell")}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {cards.map(({ recipe, sizes, remainingMl }) => (
            <Card key={recipe.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-lg uppercase">{recipe.name}</CardTitle>
                  <Badge variant={remainingMl > 0 ? "secondary" : "outline"}>
                    {remainingMl > 0 ? formatVolume(remainingMl) : t("beverageSales.outOfStock")}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-2">
                  {sizes.map((s) => (
                    <Button
                      key={s.id}
                      variant="outline"
                      className="h-auto flex-col items-start gap-1 py-3 text-left"
                      onClick={() => addLine(s.id)}
                    >
                      <span className="text-sm font-semibold">{s.name}</span>
                      <span className="text-xs text-muted-foreground">{formatVolume(toMl(s.volume, s.unit))}</span>
                      <span className="text-base font-bold text-primary">{formatCurrency(s.price, currency)}</span>
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("beverageSales.todayTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {(todaySales.data ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("common.empty")}</p>
          ) : (
            (todaySales.data ?? []).slice(0, 15).map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
                <span>{s.item_name} × {formatNumber(s.quantity)}</span>
                <span className="text-muted-foreground">{formatVolume(s.volume)}</span>
                <span>{formatCurrency(s.total, currency)}</span>
                {isManager && <span className="text-xs text-muted-foreground">{t("common.profit")}: {formatCurrency(s.profit, currency)}</span>}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Sticky cart */}
      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card p-3 shadow-lg md:left-64">
          <div className="mx-auto max-w-4xl space-y-3">
            <div className="max-h-32 space-y-1 overflow-y-auto text-sm">
              {lines.map((l) => {
                const s = servingById.get(l.servingId);
                if (!s) return null;
                return (
                  <div key={l.servingId} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">{s.name} · {formatVolume(toMl(s.volume, s.unit))}</span>
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="ghost" onClick={() => bump(l.servingId, -1)} aria-label={t("beverageSales.decrease")}>
                        <Minus className="h-4 w-4" />
                      </Button>
                      <span className="w-6 text-center">{l.count}</span>
                      <Button size="icon" variant="ghost" onClick={() => bump(l.servingId, 1)} aria-label={t("beverageSales.increase")}>
                        <Plus className="h-4 w-4" />
                      </Button>
                      <span className="w-24 text-right">{formatCurrency(s.price * l.count, currency)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">{t("payment.method")}</Label>
                <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("accounts.exactAccount")}</Label>
                <Select value={accountId} onValueChange={setAccountId} disabled={method === "credit"}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("accounts.notSpecified")}</SelectItem>
                    {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("beverageSales.customer")}</Label>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("beverageSales.walkIn")}</SelectItem>
                    {(customers.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("beverageSales.department")}</Label>
                <Select value={departmentId} onValueChange={setDepartmentId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("beverages.noDepartment")}</SelectItem>
                    {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {method === "credit" && (
              <p className="text-xs text-muted-foreground">{t("beverageSales.creditHint")}</p>
            )}
            {override && (
              <div className="space-y-1">
                <Label className="text-xs">{t("beverageSales.overrideReason")}</Label>
                <Input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm">
                <span className="font-semibold">{formatCurrency(cartTotal, currency)}</span>{" "}
                <span className="text-muted-foreground">· {formatVolume(cartVolume)}</span>
              </div>
              <div className="flex items-center gap-3">
                {isManager && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Switch checked={override} onCheckedChange={setOverride} />
                    {t("beverageSales.override")}
                  </label>
                )}
                <Button variant="ghost" size="icon" onClick={() => setLines([])} aria-label={t("beverageSales.clear")}>
                  <Trash2 className="h-4 w-4" />
                </Button>
                <Button onClick={() => confirm.mutate()} disabled={confirm.isPending}>
                  {t("beverageSales.confirm")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}