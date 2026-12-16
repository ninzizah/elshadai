import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useEffect, useMemo, useState } from "react";
import { useBakeryMode } from "@/hooks/useBakeryMode";
import { toast } from "sonner";
import { formatCurrency, formatNumber } from "@/lib/format";
import { useActiveDepartments, useMe } from "@/hooks/useDepartments";
import { useBusiness } from "@/hooks/useBusiness";
import { conversionFactor } from "@/lib/units";
import { AlertTriangle, ChefHat } from "lucide-react";

export const Route = createFileRoute("/_authenticated/production")({
  head: () => ({
    meta: [
      { title: "Production — Elshadai" },
      { name: "description", content: "Say what you produced and Elshadai works out the ingredients used, the cost and the new stock." },
      { property: "og:title", content: "Production — Elshadai" },
      { property: "og:description", content: "Record production, waste, transfers between departments and the end-of-day count." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProductionPage,
});

const NONE = "__none__";
type Product = { id: string; name: string; unit: string; quantity: number; buying_price: number; product_type: string };
type Recipe = { id: string; name: string; unit: string; yield_quantity: number; department_id: string | null; output_product_id: string | null };
type RecipeLine = { recipe_id: string; product_id: string; quantity: number; unit: string | null };

function todayStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}
function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

function ProductionPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: business } = useBusiness();
  const { data: departments } = useActiveDepartments();
  const currency = business?.currency ?? "RWF";

  const products = useQuery({
    queryKey: ["products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, unit, quantity, buying_price, product_type")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []).map((p: any) => ({
        ...p,
        quantity: Number(p.quantity),
        buying_price: Number(p.buying_price),
      })) as Product[];
    },
  });

  const recipes = useQuery({
    queryKey: ["recipes", "active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipes")
        .select("id, name, unit, yield_quantity, department_id, output_product_id")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []).map((r: any) => ({ ...r, yield_quantity: Number(r.yield_quantity) })) as Recipe[];
    },
  });

  const recipeLines = useQuery({
    queryKey: ["recipe-ingredients"],
    queryFn: async () => {
      const { data, error } = await supabase.from("recipe_ingredients").select("recipe_id, product_id, quantity, unit");
      if (error) throw error;
      return (data ?? []).map((r: any) => ({ ...r, quantity: Number(r.quantity) })) as RecipeLine[];
    },
  });

  const todayProduction = useQuery({
    queryKey: ["production-today"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_records")
        .select("*")
        .eq("production_date", todayDate())
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const transfers = useQuery({
    queryKey: ["internal-transfers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("internal_transfers")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });

  const todaySoldByProduct = useQuery({
    queryKey: ["sold-today-by-product"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sale_items")
        .select("product_id, quantity, sale:sales!inner(created_at)")
        .gte("sales.created_at", todayStart());
      if (error) throw error;
      const map = new Map<string, number>();
      for (const row of data ?? []) {
        map.set(row.product_id as string, (map.get(row.product_id as string) ?? 0) + Number(row.quantity));
      }
      return map;
    },
  });

  const closings = useQuery({
    queryKey: ["day-closings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("day_closings")
        .select("*")
        .order("close_date", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data ?? [];
    },
  });

  const bakery = useBakeryMode();
  const defaultDept = me?.departmentId ?? NONE;

  // --- "I produced ..." (recipe based) -------------------------------------
  const [recipeId, setRecipeId] = useState("");
  const [madeQty, setMadeQty] = useState("");
  const [madeWasted, setMadeWasted] = useState("");
  const [madeDept, setMadeDept] = useState<string>(defaultDept);
  const [madeNote, setMadeNote] = useState("");
  const [makingSaving, setMakingSaving] = useState(false);
  // Bakery Mode: pre-select the bakery department for the "I baked…" form.
  useEffect(() => {
    if (bakery.active && bakery.bakeryDepartmentId && madeDept === NONE) setMadeDept(bakery.bakeryDepartmentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bakery.active, bakery.bakeryDepartmentId]);

  // --- Simple item production (no recipe) ----------------------------------
  const [departmentId, setDepartmentId] = useState<string>(defaultDept);
  const [productId, setProductId] = useState("");
  const [produced, setProduced] = useState("");
  const [wasted, setWasted] = useState("");
  const [givenAway, setGivenAway] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const [fromDept, setFromDept] = useState("");
  const [toDept, setToDept] = useState("");
  const [transferProductId, setTransferProductId] = useState("");
  const [transferQty, setTransferQty] = useState("");
  const [transferNote, setTransferNote] = useState("");
  const [transferring, setTransferring] = useState(false);

  const [closeDept, setCloseDept] = useState<string>(defaultDept);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [closeNote, setCloseNote] = useState("");
  const [closing, setClosing] = useState(false);

  const productById = useMemo(() => {
    const m = new Map<string, Product>();
    (products.data ?? []).forEach((p) => m.set(p.id, p));
    return m;
  }, [products.data]);

  const selectedRecipe = (recipes.data ?? []).find((r) => r.id === recipeId) ?? null;

  /** What this production run will take out of the store, at today's prices. */
  const preview = useMemo(() => {
    if (!selectedRecipe) return null;
    const qty = Number(madeQty || 0);
    const scale = selectedRecipe.yield_quantity > 0 ? qty / selectedRecipe.yield_quantity : 0;
    const lines = (recipeLines.data ?? [])
      .filter((l) => l.recipe_id === selectedRecipe.id)
      .map((l) => {
        const p = productById.get(l.product_id);
        const factor = p ? conversionFactor(l.unit || p.unit, p.unit) ?? 1 : 1;
        const need = l.quantity * scale * factor;
        const stock = p?.quantity ?? 0;
        return {
          id: l.product_id,
          name: p?.name ?? "—",
          unit: p?.unit ?? "",
          need,
          stock,
          short: Math.max(0, need - stock),
          cost: need * (p?.buying_price ?? 0),
        };
      });
    const cost = lines.reduce((s, l) => s + l.cost, 0);
    return { lines, cost, unitCost: qty > 0 ? cost / qty : 0, shortages: lines.filter((l) => l.short > 0.0001) };
  }, [selectedRecipe, madeQty, recipeLines.data, productById]);

  async function submitRecipeProduction() {
    if (!recipeId) {
      toast.error(t("production.chooseRecipe"));
      return;
    }
    const q = Number(madeQty || 0);
    if (q <= 0) {
      toast.error(t("production.quantityRequired"));
      return;
    }
    setMakingSaving(true);
    try {
      const { error } = await supabase.rpc("produce_recipe", {
        p_recipe_id: recipeId,
        p_quantity: q,
        p_department_id: madeDept === NONE ? undefined : madeDept,
        p_wasted: Number(madeWasted || 0),
        p_note: madeNote || undefined,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(t("production.recorded"));
      setMadeQty("");
      setMadeWasted("");
      setMadeNote("");
      await qc.invalidateQueries();
    } finally {
      setMakingSaving(false);
    }
  }

  async function submitProduction() {
    if (!productId) {
      toast.error(t("production.productRequired"));
      return;
    }
    const p = Number(produced || 0),
      w = Number(wasted || 0),
      g = Number(givenAway || 0);
    if (p <= 0 && w <= 0 && g <= 0) {
      toast.error(t("production.quantityRequired"));
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("record_production", {
        p_product_id: productId,
        p_produced: p,
        p_department_id: departmentId === NONE ? undefined : departmentId,
        p_wasted: w,
        p_given_away: g,
        p_note: note || undefined,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(t("production.recorded"));
      setProductId("");
      setProduced("");
      setWasted("");
      setGivenAway("");
      setNote("");
      await qc.invalidateQueries();
    } finally {
      setSaving(false);
    }
  }

  async function submitTransfer() {
    if (!transferProductId) {
      toast.error(t("production.productRequired"));
      return;
    }
    const q = Number(transferQty || 0);
    if (q <= 0) {
      toast.error(t("production.quantityRequired"));
      return;
    }
    if (fromDept && toDept && fromDept === toDept) {
      toast.error(t("production.sameDepartment"));
      return;
    }
    setTransferring(true);
    try {
      const { error } = await supabase.rpc("record_internal_transfer", {
        p_product_id: transferProductId,
        p_quantity: q,
        p_from_department_id: fromDept || undefined,
        p_to_department_id: toDept || undefined,
        p_note: transferNote || undefined,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(t("production.transferRecorded"));
      setTransferProductId("");
      setTransferQty("");
      setTransferNote("");
      await qc.invalidateQueries();
    } finally {
      setTransferring(false);
    }
  }

  const reconciliation = useMemo(() => {
    const sold = todaySoldByProduct.data ?? new Map<string, number>();
    const rows = (products.data ?? []).map((p) => {
      const prod = (todayProduction.data ?? []).filter(
        (r: any) => r.product_id === p.id && (closeDept === NONE ? true : r.department_id === closeDept),
      );
      const producedQty = prod.reduce((s: number, r: any) => s + Number(r.produced), 0);
      const wastedQty = prod.reduce((s: number, r: any) => s + Number(r.wasted), 0);
      const freeQty = prod.reduce((s: number, r: any) => s + Number(r.given_away), 0);
      const soldQty = sold.get(p.id) ?? 0;
      return {
        product_id: p.id,
        name: p.name,
        unit: p.unit,
        produced: producedQty,
        sold: soldQty,
        wasted: wastedQty,
        given_away: freeQty,
        remaining: p.quantity,
      };
    });
    return rows.filter((r) => r.produced > 0 || r.sold > 0 || r.wasted > 0 || r.given_away > 0);
  }, [products.data, todayProduction.data, todaySoldByProduct.data, closeDept]);

  async function submitClosing() {
    setClosing(true);
    try {
      const lines = reconciliation.map((r) => ({
        ...r,
        counted: counted[r.product_id] !== undefined && counted[r.product_id] !== "" ? Number(counted[r.product_id]) : null,
        difference:
          counted[r.product_id] !== undefined && counted[r.product_id] !== ""
            ? Number(counted[r.product_id]) - r.remaining
            : 0,
      }));
      const { error } = await supabase.from("day_closings").insert({
        business_id: (await supabase.rpc("current_business_id")).data as string,
        department_id: closeDept === NONE ? null : closeDept,
        close_date: todayDate(),
        lines,
        note: closeNote || null,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(t("production.closed"));
      setCounted({});
      setCloseNote("");
      await qc.invalidateQueries({ queryKey: ["day-closings"] });
    } finally {
      setClosing(false);
    }
  }

  function deptName(id: string | null) {
    if (!id) return t("departments.unassigned");
    return departments.find((d) => d.id === id)?.name ?? t("departments.unassigned");
  }

  const simpleProducts = (products.data ?? []).filter((p) => p.product_type !== "ingredient");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("production.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("production.subtitle")}</p>
      </div>

      <Tabs defaultValue="make">
        <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4">
          <TabsTrigger value="make">{t("production.iMade")}</TabsTrigger>
          <TabsTrigger value="record">{t("production.otherItems")}</TabsTrigger>
          <TabsTrigger value="transfers">{t("production.transfers")}</TabsTrigger>
          <TabsTrigger value="close">{t("production.dayClose")}</TabsTrigger>
        </TabsList>

        {/* ---------------- I produced ... ---------------- */}
        <TabsContent value="make" className="space-y-4 pt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ChefHat className="h-4 w-4 text-primary" /> {t("production.iMade")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>{t("production.whatDidYouMake")}</Label>
                  <Select value={recipeId} onValueChange={setRecipeId}>
                    <SelectTrigger className="h-11">
                      <SelectValue placeholder={t("production.chooseRecipe")} />
                    </SelectTrigger>
                    <SelectContent>
                      {(recipes.data ?? []).map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {(recipes.data ?? []).length === 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">{t("production.noRecipes")}</p>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>{t("production.howMany", { unit: selectedRecipe?.unit ?? "" })}</Label>
                    <Input className="h-11" type="number" step="0.01" value={madeQty} onChange={(e) => setMadeQty(e.target.value)} />
                  </div>
                  <div>
                    <Label>{t("production.wasted")}</Label>
                    <Input className="h-11" type="number" step="0.01" value={madeWasted} onChange={(e) => setMadeWasted(e.target.value)} />
                  </div>
                </div>

                <div>
                  <Label>{t("departments.department")}</Label>
                  <Select value={madeDept} onValueChange={setMadeDept}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("departments.unassigned")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("departments.unassigned")}</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label>{t("production.note")}</Label>
                  <Textarea rows={2} value={madeNote} onChange={(e) => setMadeNote(e.target.value)} maxLength={500} />
                </div>

                <Button className="h-12 w-full text-base" onClick={submitRecipeProduction} disabled={makingSaving}>
                  {makingSaving ? t("common.loading") : t("production.saveProduction")}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("production.willUse")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {!preview || Number(madeQty || 0) <= 0 ? (
                  <p className="text-sm text-muted-foreground">{t("production.previewHint")}</p>
                ) : preview.lines.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("production.recipeHasNoIngredients")}</p>
                ) : (
                  <>
                    <ul className="space-y-2">
                      {preview.lines.map((l) => (
                        <li key={l.id} className="rounded-md border p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium">{l.name}</span>
                            <span>
                              {formatNumber(l.need, 3)} {t(`inventory.units.${l.unit}`, { defaultValue: l.unit })}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span>
                              {t("production.inStock")}: {formatNumber(l.stock, 3)}
                            </span>
                            <span>{formatCurrency(l.cost, currency)}</span>
                          </div>
                          {l.short > 0.0001 && (
                            <Badge variant="destructive" className="mt-2">
                              {t("production.notEnough", { qty: formatNumber(l.short, 3), unit: l.unit })}
                            </Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                    <div className="rounded-md bg-muted/50 p-3 text-sm">
                      <div className="flex items-center justify-between font-medium">
                        <span>{t("production.totalCost")}</span>
                        <span>{formatCurrency(preview.cost, currency)}</span>
                      </div>
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>{t("production.costEach")}</span>
                        <span>{formatCurrency(preview.unitCost, currency)}</span>
                      </div>
                    </div>
                    {preview.shortages.length > 0 && (
                      <div className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-xs text-destructive">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{t("production.shortageHint")}</span>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("production.todayTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              {(todayProduction.data ?? []).length === 0 ? (
                <div className="text-sm text-muted-foreground">{t("production.empty")}</div>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {(todayProduction.data ?? []).map((r: any) => (
                    <li key={r.id} className="rounded border p-3 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium">{r.product_name}</span>
                        <span className="text-xs text-muted-foreground">{deptName(r.department_id)}</span>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {t("production.produced")}: {formatNumber(Number(r.produced), 2)} · {t("production.wasted")}:{" "}
                        {formatNumber(Number(r.wasted), 2)}
                        {Number(r.ingredient_cost) > 0 && (
                          <> · {t("production.totalCost")}: {formatCurrency(Number(r.ingredient_cost), currency)}</>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------- Items without a recipe ---------------- */}
        <TabsContent value="record" className="space-y-4 pt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("production.otherItems")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">{t("production.otherItemsHint")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>{t("departments.department")}</Label>
                  <Select value={departmentId} onValueChange={setDepartmentId}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("departments.unassigned")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("departments.unassigned")}</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t("production.product")}</Label>
                  <Select value={productId} onValueChange={setProductId}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("production.product")} />
                    </SelectTrigger>
                    <SelectContent>
                      {simpleProducts.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} · {formatNumber(p.quantity, 2)} {p.unit}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label>{t("production.produced")}</Label>
                  <Input type="number" step="0.01" value={produced} onChange={(e) => setProduced(e.target.value)} />
                </div>
                <div>
                  <Label>{t("production.wasted")}</Label>
                  <Input type="number" step="0.01" value={wasted} onChange={(e) => setWasted(e.target.value)} />
                </div>
                <div>
                  <Label>{t("production.givenAway")}</Label>
                  <Input type="number" step="0.01" value={givenAway} onChange={(e) => setGivenAway(e.target.value)} />
                </div>
              </div>
              <div>
                <Label>{t("production.note")}</Label>
                <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
              </div>
              <Button className="h-11 w-full" onClick={submitProduction} disabled={saving}>
                {saving ? t("common.loading") : t("production.record")}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="transfers" className="space-y-4 pt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("production.transferTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <Label>{t("production.from")}</Label>
                    <Select value={fromDept} onValueChange={setFromDept}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("departments.department")} />
                      </SelectTrigger>
                      <SelectContent>
                        {departments.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>{t("production.to")}</Label>
                    <Select value={toDept} onValueChange={setToDept}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("departments.department")} />
                      </SelectTrigger>
                      <SelectContent>
                        {departments.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label>{t("production.product")}</Label>
                  <Select value={transferProductId} onValueChange={setTransferProductId}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("production.product")} />
                    </SelectTrigger>
                    <SelectContent>
                      {(products.data ?? []).map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} · {formatNumber(p.quantity, 2)} {p.unit}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t("production.quantity")}</Label>
                  <Input type="number" step="0.01" value={transferQty} onChange={(e) => setTransferQty(e.target.value)} />
                </div>
                <div>
                  <Label>{t("production.note")}</Label>
                  <Textarea rows={2} value={transferNote} onChange={(e) => setTransferNote(e.target.value)} maxLength={500} />
                </div>
                <Button className="w-full" onClick={submitTransfer} disabled={transferring}>
                  {transferring ? t("common.loading") : t("production.transfers")}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("production.transferHistory")}</CardTitle>
              </CardHeader>
              <CardContent>
                {(transfers.data ?? []).length === 0 ? (
                  <div className="text-sm text-muted-foreground">{t("production.noTransfers")}</div>
                ) : (
                  <ul className="space-y-2">
                    {(transfers.data ?? []).map((r: any) => (
                      <li key={r.id} className="rounded border p-3 text-sm">
                        <div className="font-medium">
                          {r.product_name} × {formatNumber(Number(r.quantity), 2)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {deptName(r.from_department_id)} → {deptName(r.to_department_id)} ·{" "}
                          {new Date(r.created_at).toLocaleString()}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="close" className="space-y-4 pt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("production.dayCloseTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="max-w-xs">
                <Label>{t("departments.department")}</Label>
                <Select value={closeDept} onValueChange={setCloseDept}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("departments.all")}</SelectItem>
                    {departments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {reconciliation.length === 0 ? (
                <div className="text-sm text-muted-foreground">{t("production.empty")}</div>
              ) : (
                <div className="space-y-2">
                  {reconciliation.map((r) => {
                    const c = counted[r.product_id];
                    const diff = c !== undefined && c !== "" ? Number(c) - r.remaining : 0;
                    return (
                      <div key={r.product_id} className="rounded border p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{r.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {t("production.produced")} {formatNumber(r.produced, 2)} · {t("production.sold")}{" "}
                            {formatNumber(r.sold, 2)} · {t("production.wasted")} {formatNumber(r.wasted, 2)} ·{" "}
                            {t("production.givenAway")} {formatNumber(r.given_away, 2)}
                          </span>
                        </div>
                        <div className="mt-2 grid items-end gap-2 sm:grid-cols-3">
                          <div className="text-xs text-muted-foreground">
                            {t("production.expected")}: {formatNumber(r.remaining, 2)} {r.unit}
                          </div>
                          <div>
                            <Label className="text-xs">{t("production.counted")}</Label>
                            <Input
                              className="h-8"
                              type="number"
                              step="0.01"
                              value={c ?? ""}
                              onChange={(e) => setCounted((s) => ({ ...s, [r.product_id]: e.target.value }))}
                            />
                          </div>
                          <div className={`text-xs ${diff !== 0 ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
                            {t("production.difference")}: {formatNumber(diff, 2)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                <Label>{t("production.note")}</Label>
                <Textarea rows={2} value={closeNote} onChange={(e) => setCloseNote(e.target.value)} maxLength={500} />
              </div>
              <Button onClick={submitClosing} disabled={closing || reconciliation.length === 0}>
                {closing ? t("common.loading") : t("production.closeDay")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("production.closings")}</CardTitle>
            </CardHeader>
            <CardContent>
              {(closings.data ?? []).length === 0 ? (
                <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
              ) : (
                <ul className="space-y-2">
                  {(closings.data ?? []).map((c: any) => {
                    const diffs = (c.lines ?? []).filter((l: any) => Number(l.difference ?? 0) !== 0);
                    return (
                      <li key={c.id} className="rounded border p-3 text-sm">
                        <div className="flex justify-between gap-2">
                          <span className="font-medium">{c.close_date}</span>
                          <span className="text-xs text-muted-foreground">{deptName(c.department_id)}</span>
                        </div>
                        <div className={`text-xs ${diffs.length ? "text-destructive" : "text-muted-foreground"}`}>
                          {diffs.length
                            ? diffs.map((l: any) => `${l.name}: ${formatNumber(Number(l.difference), 2)}`).join(", ")
                            : t("production.noDifference")}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
