import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { useBakeryMode } from "@/hooks/useBakeryMode";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency, formatNumber, marginPct } from "@/lib/format";
import { Pencil, Trash2, Search, ShoppingCart, CupSoda, Salad, Package, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useActiveDepartments, useMe } from "@/hooks/useDepartments";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { useOpenBuffetSessions, useBuffetItems } from "@/hooks/useBuffet";
import { hasProductionModule } from "@/lib/business-types";
import { formatVolume, toMl } from "@/lib/beverages";

export const Route = createFileRoute("/_authenticated/sales")({
  head: () => ({
    meta: [
      { title: "Sales — Elshadai" },
      { name: "description", content: "Record sales of products, drinks and buffet plates in one basket, with cash or credit, payment accounts and automatic cost and profit." },
      { property: "og:title", content: "Sales — Elshadai" },
      { property: "og:description", content: "Sell products, drinks and buffet plates together in one sale." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Sales,
});

const NONE = "__none__";
const PAGE_SIZE = 24;

type Product = {
  id: string;
  name: string;
  selling_price: number;
  quantity: number;
  unit: string;
  product_type: string;
  min_stock_level: number;
  category_id: string | null;
  category: { name: string } | null;
};
type ServingSize = { id: string; recipe_id: string | null; name: string; volume: number; unit: string; price: number; is_active: boolean };
type Batch = { id: string; recipe_id: string | null; remaining_quantity: number; unit: string };
type Recipe = { id: string; name: string; is_active: boolean };
type Beverage = { id: string; recipe_id: string; name: string; is_active: boolean };

type ProductLine = { kind: "product"; key: string; product_id: string; name: string; unit_price: number; quantity: number; unit: string; available: number };
type DrinkLine = { kind: "serving_size"; key: string; serving_size_id: string; name: string; price: number; volume_ml: number; count: number };
type BuffetLine = { kind: "buffet"; key: string; session_id: string; name: string; amount: number; selections: Record<string, number> };
type BasketLine = ProductLine | DrinkLine | BuffetLine;

function Sales() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: departments } = useActiveDepartments();
  const { data: paymentAccounts } = useActivePaymentAccounts();
  const isManager = !me || me.isOwner || me.isManager;
  const showProduction = hasProductionModule(business?.business_types as string[] | undefined);

  // ---- data ----
  const products = useQuery({
    queryKey: ["products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, selling_price, quantity, unit, product_type, min_stock_level, category_id, category:categories(name)")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []).map((p: any) => ({
        ...p,
        selling_price: Number(p.selling_price),
        quantity: Number(p.quantity),
        min_stock_level: Number(p.min_stock_level ?? 0),
      })) as Product[];
    },
  });
  const customers = useQuery({
    queryKey: ["customers-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("id, name").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  // drink data (only when production module on)
  const recipes = useQuery({
    enabled: showProduction,
    queryKey: ["bev-recipes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("recipes").select("id, name, is_active").order("name");
      if (error) throw error;
      return (data ?? []) as Recipe[];
    },
  });
  const servings = useQuery({
    enabled: showProduction,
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
    enabled: showProduction,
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
  const definitions = useQuery({
    enabled: showProduction,
    queryKey: ["bev-definitions"],
    queryFn: async () => {
      const { data, error } = await supabase.from("beverages").select("id, recipe_id, name, is_active").order("name");
      if (error) throw error;
      return (data ?? []) as Beverage[];
    },
  });

  // buffet data
  const openSessions = useOpenBuffetSessions();
  const [buffetSessionId, setBuffetSessionId] = useState<string | null>(null);
  const buffetItems = useBuffetItems(buffetSessionId);

  // ---- basket ----
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [accountId, setAccountId] = useState<string>(NONE);
  const [customerId, setCustomerId] = useState<string>(NONE);
  const [dueDate, setDueDate] = useState("");
  const [departmentId, setDepartmentId] = useState<string>(NONE);
  const [note, setNote] = useState("");
  const [paid, setPaid] = useState("");
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [saving, setSaving] = useState(false);

  // catalogue browsing
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [visible, setVisible] = useState(PAGE_SIZE);

  // buffet-add form
  const [buffetPicked, setBuffetPicked] = useState<Record<string, number>>({});
  const [buffetAmount, setBuffetAmount] = useState("");

  // Bakery Mode: start on the bakery department so the cashier never has to pick it.
  const bakery = useBakeryMode();
  useEffect(() => {
    if (bakery.active && bakery.bakeryDepartmentId && departmentId === NONE) setDepartmentId(bakery.bakeryDepartmentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bakery.active, bakery.bakeryDepartmentId]);
  const effectiveDepartmentId = me?.departmentId ?? (departmentId === NONE ? null : departmentId);
  const methodAccounts = useMemo(() => paymentAccounts.filter((a) => a.method === method), [paymentAccounts, method]);
  const effectiveAccountId = accountId !== NONE && methodAccounts.some((a) => a.id === accountId) ? accountId : null;
  const isCredit = method === "credit";

  const sellableProducts = useMemo(
    () => (products.data ?? []).filter((p) => p.product_type !== "ingredient"),
    [products.data],
  );

  const categories = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of sellableProducts) if (p.category_id && p.category?.name) m.set(p.category_id, p.category.name);
    return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [sellableProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sellableProducts.filter((p) => {
      if (cat !== "all" && p.category_id !== cat) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [sellableProducts, search, cat]);

  const shownProducts = filteredProducts.slice(0, visible);

  const servingById = useMemo(() => new Map((servings.data ?? []).map((s) => [s.id, s])), [servings.data]);
  const remainingByRecipe = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of batches.data ?? []) {
      if (!b.recipe_id) continue;
      m.set(b.recipe_id, (m.get(b.recipe_id) ?? 0) + toMl(b.remaining_quantity, b.unit));
    }
    return m;
  }, [batches.data]);

  const drinkCards = useMemo(() => {
    const defs = definitions.data ?? [];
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

  const hasDrinks = showProduction && drinkCards.length > 0;
  const hasBuffet = showProduction && (openSessions.data ?? []).length > 0;

  // ---- basket helpers ----
  function addProduct(p: Product) {
    if (p.quantity <= 0) { toast.error(t("sales.insufficientStock")); return; }
    if (p.selling_price <= 0) { toast.error(t("sales.priceRequired")); return; }
    setBasket((prev) => {
      const found = prev.find((l) => l.kind === "product" && l.product_id === p.id) as ProductLine | undefined;
      if (found) {
        return prev.map((l) => (l.kind === "product" && l.product_id === p.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...prev, { kind: "product", key: `p-${p.id}-${Date.now()}`, product_id: p.id, name: p.name, unit_price: p.selling_price, quantity: 1, unit: p.unit, available: p.quantity }];
    });
  }

  function setLineQty(key: string, qty: number) {
    setBasket((prev) =>
      prev
        .map((l) => {
          if (l.key !== key) return l;
          if (l.kind === "product") return { ...l, quantity: qty };
          if (l.kind === "serving_size") return { ...l, count: qty };
          return l;
        })
        .filter((l) => (l.kind === "product" ? l.quantity > 0 : l.kind === "serving_size" ? l.count > 0 : true)),
    );
  }

  function setLinePrice(key: string, price: number) {
    setBasket((prev) => prev.map((l) => (l.kind === "product" && l.key === key ? { ...l, unit_price: price } : l)));
  }

  function addDrinkLine(servingId: string) {
    const ss = servingById.get(servingId);
    if (!ss) return;
    setBasket((prev) => {
      const found = prev.find((l) => l.kind === "serving_size" && l.serving_size_id === servingId);
      if (found && found.kind === "serving_size") {
        return prev.map((l) => (l.kind === "serving_size" && l.serving_size_id === servingId ? { ...l, count: l.count + 1 } : l));
      }
      return [...prev, { kind: "serving_size", key: `d-${servingId}-${Date.now()}`, serving_size_id: servingId, name: ss.name, price: ss.price, volume_ml: toMl(ss.volume, ss.unit), count: 1 }];
    });
  }

  function toggleBuffetFood(id: string) {
    setBuffetPicked((prev) => {
      const next = { ...prev };
      if (next[id] !== undefined) delete next[id];
      else next[id] = 1;
      return next;
    });
  }
  function bumpBuffetFood(id: string, delta: number) {
    setBuffetPicked((prev) => {
      const val = (prev[id] ?? 0) + delta;
      const next = { ...prev };
      if (val <= 0) delete next[id];
      else next[id] = val;
      return next;
    });
  }

  function addBuffetLine() {
    if (!buffetSessionId) { toast.error(t("buffet.noOpenSession")); return; }
    const sel = Object.keys(buffetPicked);
    if (sel.length === 0) { toast.error(t("buffetSales.selectFood")); return; }
    const amount = Number(buffetAmount);
    if (!Number.isFinite(amount) || amount < 0) { toast.error(t("buffetSales.amountRequired")); return; }
    const session = (openSessions.data ?? []).find((s) => s.id === buffetSessionId);
    setBasket((prev) => [...prev, { kind: "buffet", key: `b-${Date.now()}`, session_id: buffetSessionId, name: session?.name ?? "Buffet", amount, selections: { ...buffetPicked } }]);
    setBuffetPicked({}); setBuffetAmount("");
  }

  function removeLine(key: string) {
    setBasket((prev) => prev.filter((l) => l.key !== key));
  }

  const basketTotal = basket.reduce((s, l) => {
    if (l.kind === "product") return s + l.quantity * l.unit_price;
    if (l.kind === "serving_size") return s + l.price * l.count;
    return s + l.amount;
  }, 0);

  const paidNum = Number(paid);
  const change = Number.isFinite(paidNum) && paid !== "" ? paidNum - basketTotal : null;

  async function confirm() {
    if (basket.length === 0) { toast.error(t("sales.emptyCart")); return; }
    if (isCredit && customerId === NONE) { toast.error(t("beverageSales.creditNeedsCustomer")); return; }
    if (override && !overrideReason.trim()) { toast.error(t("beverageSales.overrideNeedsReason")); return; }
    const badLine = basket.find((l) => l.kind === "product" && (l.quantity <= 0 || l.unit_price <= 0));
    if (badLine) { toast.error(t("sales.quantityRequired")); return; }
    const p_lines = basket.map((l) => {
      if (l.kind === "product") return { kind: "product", product_id: l.product_id, quantity: l.quantity, unit_price: l.unit_price };
      if (l.kind === "serving_size") return { kind: "serving_size", serving_size_id: l.serving_size_id, quantity: l.count };
      return { kind: "buffet", session_id: l.session_id, amount: l.amount, selections: Object.entries(l.selections).map(([id, q]) => ({ session_item_id: id, quantity: q })) };
    });
    setSaving(true);
    try {
      const { error } = await supabase.rpc("record_universal_sale", {
        p_lines: p_lines,
        p_payment_method: method,
        p_payment_account_id: effectiveAccountId ?? undefined,
        p_customer_id: customerId !== NONE ? customerId : undefined,
        p_department_id: effectiveDepartmentId ?? undefined,
        p_due_date: dueDate || undefined,
        p_note: note.trim() || undefined,
        p_override: override,
        p_override_reason: override ? overrideReason.trim() : undefined,
      });
      if (error) { toast.error(error.message || t("sales.saleFailed")); return; }
      toast.success(t("sales.saleRecorded"));
      setBasket([]); setNote(""); setOverride(false); setOverrideReason(""); setPaid("");
      setBuffetPicked({}); setBuffetAmount("");
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("sales.saleFailed"));
    } finally {
      setSaving(false);
    }
  }

  // ---- today's sales ----
  const todayIso = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); })();
  const todaySales = useQuery({
    queryKey: ["sales-list-today-unified"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sales")
        .select("id, total, profit, basket_total, is_credit, payment_method, payment_account_id, customer_id, note, created_at, kind, sale_lines(item_name, line_kind, quantity, line_total), customer:customers(name)")
        .gte("created_at", todayIso)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const [editSale, setEditSale] = useState<any | null>(null);

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold sm:text-3xl">{t("sales.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("sales.subtitle")}</p>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* ---------- Catalogue ---------- */}
        <Card className="min-w-0">
          <CardContent className="p-4 sm:p-6">
            <Tabs defaultValue="products">
              <TabsList className="mb-5 h-auto flex-wrap justify-start gap-1">
                <TabsTrigger value="products" className="gap-2 px-4 py-2">
                  <Package className="h-4 w-4" /> {t("sales.products")}
                </TabsTrigger>
                {hasDrinks && (
                  <TabsTrigger value="drinks" className="gap-2 px-4 py-2">
                    <CupSoda className="h-4 w-4" /> {t("sales.drinks")}
                  </TabsTrigger>
                )}
                {hasBuffet && (
                  <TabsTrigger value="buffet" className="gap-2 px-4 py-2">
                    <Salad className="h-4 w-4" /> {t("sales.buffet")}
                  </TabsTrigger>
                )}
              </TabsList>

              {/* Products */}
              <TabsContent value="products" className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
                  <div className="relative min-w-0">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="h-11 pl-9"
                      placeholder={t("sales.searchProducts")}
                      value={search}
                      onChange={(e) => { setSearch(e.target.value); setVisible(PAGE_SIZE); }}
                    />
                  </div>
                  <Select value={cat} onValueChange={(v) => { setCat(v); setVisible(PAGE_SIZE); }}>
                    <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t("sales.allCategories")}</SelectItem>
                      {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {products.error && (
                  <div className="rounded-md border border-destructive/40 p-4 text-sm text-destructive">{products.error.message}</div>
                )}

                {shownProducts.length === 0 ? (
                  <div className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
                    {t("sales.noProducts")}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-4">
                    {shownProducts.map((p) => {
                      const out = p.quantity <= 0;
                      const low = !out && p.min_stock_level > 0 && p.quantity <= p.min_stock_level;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={out}
                          onClick={() => addProduct(p)}
                          className={
                            "flex min-h-[9.5rem] w-full flex-col justify-between gap-3 rounded-xl border bg-card p-3 text-left transition-colors sm:p-4 " +
                            (out ? "cursor-not-allowed opacity-55" : "hover:border-primary hover:bg-accent/40")
                          }
                        >
                          <div className="space-y-1">
                            <div className="text-sm font-semibold leading-snug break-words">{p.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {p.category?.name ?? t("inventory.noCategory")} · {p.unit}
                            </div>
                          </div>
                          <div className="space-y-2">
                            <div className="text-lg font-bold text-primary">{formatCurrency(p.selling_price, currency)}</div>
                            <div>
                              {out ? (
                                <Badge variant="destructive">{t("inventory.outOfStock")}</Badge>
                              ) : (
                                <Badge variant={low ? "secondary" : "outline"}>
                                  {formatNumber(p.quantity, 2)} {p.unit}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {filteredProducts.length > shownProducts.length && (
                  <div className="flex justify-center pt-2">
                    <Button variant="outline" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
                      {t("sales.loadMore")} ({filteredProducts.length - shownProducts.length})
                    </Button>
                  </div>
                )}
              </TabsContent>

              {/* Drinks */}
              {hasDrinks && (
                <TabsContent value="drinks" className="space-y-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    {drinkCards.map(({ recipe, sizes, remainingMl }) => (
                      <div key={recipe.id} className="rounded-xl border p-4">
                        <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                          <span className="truncate text-sm font-semibold">{recipe.name}</span>
                          <span className={`shrink-0 text-xs ${remainingMl > 0 ? "text-muted-foreground" : "text-destructive"}`}>
                            {remainingMl > 0 ? formatVolume(remainingMl) : t("beverageSales.outOfStock")}
                          </span>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          {sizes.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => addDrinkLine(s.id)}
                              className="flex min-h-[6.5rem] flex-col justify-between gap-2 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary hover:bg-accent/40"
                            >
                              <div>
                                <div className="text-sm font-semibold break-words">{s.name}</div>
                                <div className="text-xs text-muted-foreground">{formatVolume(toMl(s.volume, s.unit))}</div>
                              </div>
                              <div className="text-base font-bold text-primary">{formatCurrency(s.price, currency)}</div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </TabsContent>
              )}

              {/* Buffet */}
              {hasBuffet && (
                <TabsContent value="buffet" className="space-y-5">
                  <div className="max-w-sm">
                    <Label className="text-xs">{t("buffetSales.session")}</Label>
                    <Select value={buffetSessionId ?? undefined} onValueChange={(v) => { setBuffetSessionId(v); setBuffetPicked({}); }}>
                      <SelectTrigger className="h-11"><SelectValue placeholder={t("buffetSales.session")} /></SelectTrigger>
                      <SelectContent>
                        {(openSessions.data ?? []).map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}{s.shift ? ` · ${t(`buffet.shifts.${s.shift}`, { defaultValue: s.shift })}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {buffetSessionId && (buffetItems.data ?? []).length > 0 && (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {(buffetItems.data ?? []).map((d) => {
                        const on = buffetPicked[d.id] !== undefined;
                        return (
                          <div key={d.id} className={"flex min-h-[6.5rem] flex-col justify-between gap-2 rounded-xl p-4 " + (on ? "border-2 border-primary bg-accent/40" : "border")}>
                            <button type="button" onClick={() => toggleBuffetFood(d.id)} className="w-full text-left">
                              <div className="text-sm font-semibold break-words">{d.item_name}</div>
                              <div className="mt-1 text-xs text-muted-foreground">{on ? t("buffetSales.selected") : t("buffetSales.tapToAdd")}</div>
                            </button>
                            {on && d.countable && (
                              <div className="flex items-center justify-between gap-2">
                                <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => bumpBuffetFood(d.id, -1)} aria-label={t("beverageSales.decrease")}>
                                  <Minus className="h-4 w-4" />
                                </Button>
                                <span className="text-sm font-semibold">× {buffetPicked[d.id]}</span>
                                <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => bumpBuffetFood(d.id, 1)} aria-label={t("beverageSales.increase")}>
                                  <Plus className="h-4 w-4" />
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-[minmax(0,220px)_auto]">
                    <div>
                      <Label className="text-xs">{t("buffetSales.amountPaid")}</Label>
                      <Input className="h-11" inputMode="decimal" value={buffetAmount} onChange={(e) => setBuffetAmount(e.target.value)} />
                    </div>
                    <div className="flex items-end">
                      <Button className="h-11 w-full sm:w-auto" variant="outline" onClick={addBuffetLine} disabled={!buffetSessionId}>
                        {t("sales.addBuffetPlate")}
                      </Button>
                    </div>
                  </div>
                </TabsContent>
              )}
            </Tabs>
          </CardContent>
        </Card>

        {/* ---------- Cart / checkout ---------- */}
        <Card id="sales-cart" className="min-w-0 scroll-mt-4 xl:sticky xl:top-4">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShoppingCart className="h-4 w-4" /> {t("sales.cart")}
              {basket.length > 0 && <Badge variant="secondary">{basket.length}</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 p-4 sm:p-6 sm:pt-0">
            {basket.length === 0 ? (
              <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                {t("sales.emptyCart")}
              </div>
            ) : (
              <div className="space-y-3">
                {basket.map((l) => (
                  <div key={l.key} className="space-y-3 rounded-lg border p-3">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold break-words">{l.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {l.kind === "product" && `${t("inventory.stock")}: ${formatNumber(l.available, 2)} ${l.unit}`}
                          {l.kind === "serving_size" && formatVolume(l.volume_ml)}
                          {l.kind === "buffet" && `${Object.keys(l.selections).length} ${t("buffetSales.foods").toLowerCase()}`}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-bold">
                          {l.kind === "product" && formatCurrency(l.quantity * l.unit_price, currency)}
                          {l.kind === "serving_size" && formatCurrency(l.price * l.count, currency)}
                          {l.kind === "buffet" && formatCurrency(l.amount, currency)}
                        </span>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => removeLine(l.key)} aria-label={t("common.delete")}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    {l.kind !== "buffet" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-9 w-9"
                            aria-label={t("beverageSales.decrease")}
                            onClick={() => setLineQty(l.key, (l.kind === "product" ? l.quantity : l.count) - 1)}
                          >
                            <Minus className="h-4 w-4" />
                          </Button>
                          <Input
                            aria-label={t("common.quantity")}
                            className="h-9 w-20 text-center"
                            type="number"
                            step="0.01"
                            min="0"
                            value={l.kind === "product" ? l.quantity : l.count}
                            onChange={(e) => setLineQty(l.key, Number(e.target.value))}
                          />
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-9 w-9"
                            aria-label={t("beverageSales.increase")}
                            onClick={() => setLineQty(l.key, (l.kind === "product" ? l.quantity : l.count) + 1)}
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                        {l.kind === "product" && (
                          <Input
                            aria-label={t("sales.unitPrice")}
                            className="h-9 w-28"
                            type="number"
                            step="0.01"
                            min="0"
                            value={l.unit_price}
                            onChange={(e) => setLinePrice(l.key, Number(e.target.value))}
                          />
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-4 border-t pt-4">
              {!me?.departmentId && departments.length > 0 && (
                <div>
                  <Label className="text-xs">{t("departments.department")}</Label>
                  <Select value={departmentId} onValueChange={setDepartmentId}>
                    <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("departments.unassigned")}</SelectItem>
                      {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                <div>
                  <Label className="text-xs">{t("payment.method")}</Label>
                  <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                    <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">{t("accounts.exactAccount")}</Label>
                  <Select value={accountId} onValueChange={setAccountId} disabled={isCredit}>
                    <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("accounts.notSpecified")}</SelectItem>
                      {methodAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <Label className="text-xs">{t("beverageSales.customer")}</Label>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger className="h-11"><SelectValue placeholder={t("sales.pickCustomer")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("beverageSales.walkIn")}</SelectItem>
                    {(customers.data ?? []).map((c: any) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {isCredit && (
                <div>
                  <Label className="text-xs">{t("sales.dueDate")}</Label>
                  <Input className="h-11" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                  <p className="pt-2 text-xs text-muted-foreground">{t("beverageSales.creditHint")}</p>
                </div>
              )}

              {!isCredit && (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <div>
                    <Label className="text-xs">{t("sales.amountPaid")}</Label>
                    <Input className="h-11" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} />
                  </div>
                  <div className="flex items-end">
                    <div className="flex h-11 w-full items-center justify-between rounded-md border bg-muted/40 px-3">
                      <span className="text-xs text-muted-foreground">{t("sales.change")}</span>
                      <span className={"text-sm font-bold " + (change !== null && change < 0 ? "text-destructive" : "")}>
                        {change === null ? "—" : formatCurrency(change, currency)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <Label className="text-xs">{t("common.note")}</Label>
                <Input className="h-11" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
              </div>

              {isManager && (
                <label className="flex items-center gap-3 text-xs text-muted-foreground">
                  <Switch checked={override} onCheckedChange={setOverride} />
                  {t("beverageSales.override")}
                </label>
              )}
              {override && (
                <div>
                  <Label className="text-xs">{t("beverageSales.overrideReason")}</Label>
                  <Input className="h-11" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
                </div>
              )}
            </div>

            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">{t("common.total")}</span>
                <span className="text-2xl font-bold">{formatCurrency(basketTotal, currency)}</span>
              </div>
              <Button className="h-12 w-full text-base" onClick={confirm} disabled={saving || basket.length === 0}>
                {saving ? t("common.loading") : t("sales.completeSale")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Mobile: quick jump to the cart so the cashier never has to scroll past the catalogue */}
      {basket.length > 0 && (
        <div className={cn("fixed inset-x-0 z-30 border-t bg-card/95 p-3 shadow-lg backdrop-blur xl:hidden", bakery.active ? "bottom-16 md:bottom-0" : "bottom-0")}>
          <Button
            className="h-12 w-full justify-between text-base"
            onClick={() => document.getElementById("sales-cart")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            <span className="flex items-center gap-2">
              <ShoppingCart className="h-5 w-5" /> {t("sales.viewCart", { count: basket.length })}
            </span>
            <span className="font-bold">{formatCurrency(basketTotal, currency)}</span>
          </Button>
        </div>
      )}


      {/* ---------- Today's sales ---------- */}
      <Card>
        <CardHeader><CardTitle className="text-base">{t("sales.todayList")}</CardTitle></CardHeader>
        <CardContent className="p-4 sm:p-6 sm:pt-0">
          {(todaySales.data ?? []).length === 0 ? (
            <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">{t("common.empty")}</div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {(todaySales.data ?? []).map((s: any) => (
                <li key={s.id} className="space-y-3 rounded-xl border p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleTimeString()}</div>
                      {s.customer?.name && <div className="truncate text-sm font-medium">{s.customer.name}</div>}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-base font-bold">{formatCurrency(Number(s.basket_total ?? s.total), currency)}</div>
                      {s.is_credit && <Badge variant="secondary" className="mt-1">{t("sales.credit")}</Badge>}
                    </div>
                  </div>

                  <div className="space-y-1 text-sm">
                    {(s.sale_lines ?? []).map((sl: any, i: number) => (
                      <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                        <span className="break-words text-muted-foreground">
                          {sl.line_kind === "serving_size" ? "🥤 " : sl.line_kind === "buffet_dish" ? "🍽 " : ""}
                          {sl.item_name}
                        </span>
                        <span className="shrink-0 tabular-nums">× {formatNumber(Number(sl.quantity), 2)}</span>
                      </div>
                    ))}
                  </div>

                  {isManager && (
                    <div className="text-xs text-muted-foreground">
                      {t("common.profit")}: {formatCurrency(Number(s.profit), currency)} · {marginPct(Number(s.profit), Number(s.basket_total ?? s.total)).toFixed(0)}%
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                    <span className="text-xs text-muted-foreground">{t(`payment.${s.payment_method ?? "cash"}`)}</span>
                    {isManager && (
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => setEditSale(s)}>
                        <Pencil className="h-3 w-3" /> {t("sales.correctPayment")}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {editSale && (
        <CorrectPaymentDialog
          sale={editSale}
          currency={currency}
          accounts={paymentAccounts}
          customers={customers.data ?? []}
          onClose={() => setEditSale(null)}
          onSaved={() => { setEditSale(null); qc.invalidateQueries(); }}
        />
      )}
    </div>
  );
}

function CorrectPaymentDialog({
  sale,
  currency,
  accounts,
  customers,
  onClose,
  onSaved,
}: {
  sale: any;
  currency: string;
  accounts: { id: string; name: string; method: string }[];
  customers: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const isCredit = sale.is_credit;
  const [method, setMethod] = useState<PaymentMethod>(sale.payment_method as PaymentMethod);
  const [accountId, setAccountId] = useState<string>(sale.payment_account_id ?? NONE);
  const [customerId, setCustomerId] = useState<string>(sale.customer_id ?? NONE);
  const [note, setNote] = useState(sale.note ?? "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const methodAccounts = useMemo(() => accounts.filter((a) => a.method === method), [accounts, method]);

  async function save() {
    if (!reason.trim()) { toast.error(t("sales.editReasonRequired")); return; }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("edit_universal_sale", {
        p_sale_id: sale.id,
        p_reason: reason.trim(),
        p_payment_method: method,
        p_payment_account_id: accountId !== NONE ? accountId : undefined,
        p_customer_id: customerId !== NONE ? customerId : undefined,
        p_note: note.trim() || undefined,
      });
      if (error) { toast.error(error.message); return; }
      toast.success(t("sales.editSaved"));
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("sales.correctTitle")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">{t("sales.correctHint")}</p>
          <div className="rounded-md border p-3 text-xs text-muted-foreground">
            {formatCurrency(Number(sale.basket_total ?? sale.total), currency)} · {t(`payment.${sale.payment_method ?? "cash"}`)}{sale.is_credit ? ` · ${t("sales.credit")}` : ""}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-xs">{t("payment.method")}</Label>
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)} disabled={isCredit}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.filter((m) => !isCredit || m === "credit").map((m) => (
                    <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">{t("accounts.exactAccount")}</Label>
              <Select value={accountId} onValueChange={setAccountId} disabled={method === "credit"}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("accounts.notSpecified")}</SelectItem>
                  {methodAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label className="text-xs">{t("beverageSales.customer")}</Label>
            <Select value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("beverageSales.walkIn")}</SelectItem>
                {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">{t("common.note")}</Label>
            <Input className="h-11" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          </div>
          <div>
            <Label>{t("sales.editReason")}</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </div>
          <Button className="h-11 w-full" onClick={save} disabled={saving || !reason.trim()}>
            {saving ? t("common.loading") : t("common.save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
