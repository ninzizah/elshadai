import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useActiveDepartments, useMe } from "@/hooks/useDepartments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { formatCurrency, formatNumber } from "@/lib/format";
import {
  ADJUSTMENT_REASONS,
  batchScale,
  formatVolume,
  recipeBatchCost,
  toMl,
  VOLUME_UNITS,
  type AdjustmentReason,
} from "@/lib/beverages";
import { Plus, CupSoda, Trash2, Pencil, Droplets, BarChart3, Undo2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/beverages")({
  head: () => ({
    meta: [
      { title: "Beverage production & serving sizes — Elshadai" },
      { name: "description", content: "Brew beverages in batches, freeze their real cost, set serving sizes and prices, and track remaining volume and waste." },
      { property: "og:title", content: "Beverage production & serving sizes — Elshadai" },
      { property: "og:description", content: "Batch production, automatic cost per millilitre, serving sizes and waste tracking for drinks." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BeveragesPage,
});

const NONE = "__none__";

type Product = { id: string; name: string; unit: string; buying_price: number };
type Recipe = { id: string; name: string; yield_quantity: number; unit: string; department_id: string | null; is_active: boolean };
type Ingredient = { recipe_id: string; product_id: string; quantity: number; unit: string | null };
type Batch = {
  id: string;
  recipe_id: string | null;
  department_id: string | null;
  batch_date: string;
  created_at: string;
  produced_quantity: number;
  remaining_quantity: number;
  sold_quantity: number;
  wasted_quantity: number;
  ingredient_cost: number;
  unit: string;
  label: string | null;
  status: string;
  note: string | null;
};
type ServingSize = {
  id: string;
  recipe_id: string | null;
  name: string;
  volume: number;
  unit: string;
  price: number;
  is_active: boolean;
};
type Beverage = {
  id: string;
  recipe_id: string;
  name: string;
  unit: string;
  description: string | null;
  is_active: boolean;
};
type BevSale = {
  id: string;
  recipe_id: string | null;
  serving_size_id: string | null;
  item_name: string;
  quantity: number;
  total: number;
  cost: number;
  profit: number;
  volume: number;
  payment_method: string;
  payment_account_id: string | null;
  sold_at: string;
};
type Adjustment = {
  id: string;
  batch_id: string;
  quantity: number;
  unit: string;
  reason: string;
  note: string | null;
  created_at: string;
  corrected: boolean;
  reverses_adjustment_id: string | null;
};

function BeveragesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const { data: departments } = useActiveDepartments();
  const currency = business?.currency ?? "RWF";
  const isManager = me ? me.isOwner || me.isManager : false;

  const products = useQuery({
    queryKey: ["bev-products"],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id, name, unit, buying_price").order("name");
      if (error) throw error;
      return (data ?? []) as Product[];
    },
  });
  const recipes = useQuery({
    queryKey: ["bev-recipes"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipes")
        .select("id, name, yield_quantity, unit, department_id, is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Recipe[];
    },
  });
  const ingredients = useQuery({
    queryKey: ["bev-recipe-ingredients"],
    queryFn: async () => {
      const { data, error } = await supabase.from("recipe_ingredients").select("recipe_id, product_id, quantity, unit");
      if (error) throw error;
      return (data ?? []) as Ingredient[];
    },
  });
  const batches = useQuery({
    queryKey: ["bev-batches"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_batches")
        .select("id, recipe_id, department_id, batch_date, created_at, produced_quantity, remaining_quantity, sold_quantity, wasted_quantity, ingredient_cost, unit, label, status, note")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Batch[];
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
  const sales = useQuery({
    queryKey: ["bev-sales"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("restaurant_sales")
        .select("id, recipe_id, serving_size_id, item_name, quantity, total, cost, profit, volume, payment_method, payment_account_id, sold_at")
        .not("serving_size_id", "is", null)
        .order("sold_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as BevSale[];
    },
  });
  const adjustments = useQuery({
    queryKey: ["bev-adjustments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("batch_adjustments")
        .select("id, batch_id, quantity, unit, reason, note, created_at, corrected, reverses_adjustment_id")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Adjustment[];
    },
  });
  const accounts = useQuery({
    queryKey: ["payment-accounts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("payment_accounts").select("id, name").order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
  const beverages = useQuery({
    queryKey: ["bev-definitions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("beverages")
        .select("id, recipe_id, name, unit, description, is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Beverage[];
    },
  });

  const productById = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  const recipeById = useMemo(() => new Map((recipes.data ?? []).map((r) => [r.id, r])), [recipes.data]);
  const activeRecipes = (recipes.data ?? []).filter((r) => r.is_active);
  const definitions = beverages.data ?? [];
  const activeDefinitions = definitions.filter((b) => b.is_active);
  const volumeRecipes = activeRecipes.filter((r) => VOLUME_UNITS.includes(r.unit.trim().toLowerCase() as (typeof VOLUME_UNITS)[number]) || ["l", "litre", "liters", "litres"].includes(r.unit.trim().toLowerCase()));
  /** Selling/production targets: beverage definitions when they exist, otherwise plain recipes. */
  const sellables = useMemo(
    () =>
      activeDefinitions.length
        ? activeDefinitions
            .filter((b) => volumeRecipes.some((r) => r.id === b.recipe_id))
            .map((b) => ({ id: b.recipe_id, name: b.name, unit: b.unit }))
        : volumeRecipes.map((r) => ({ id: r.id, name: r.name, unit: r.unit })),
    [beverages.data, recipes.data],
  );

  /** Live cost of one recipe yield at today's buying prices. */
  function recipeCostOf(recipeId: string) {
    const rows = (ingredients.data ?? []).filter((i) => i.recipe_id === recipeId);
    return recipeBatchCost(rows, productById, 1);
  }

  /* ---------------- beverage definition dialog ---------------- */
  const [defOpen, setDefOpen] = useState(false);
  const [defEditing, setDefEditing] = useState<Beverage | null>(null);
  const [dName, setDName] = useState("");
  const [dRecipe, setDRecipe] = useState("");
  const [dUnit, setDUnit] = useState<string>("liter");
  const [dDesc, setDDesc] = useState("");
  const [dActive, setDActive] = useState(true);

  function startDefinition(b?: Beverage) {
    setDefEditing(b ?? null);
    setDName(b?.name ?? "");
    setDRecipe(b?.recipe_id ?? volumeRecipes[0]?.id ?? "");
    setDUnit(b?.unit ?? "liter");
    setDDesc(b?.description ?? "");
    setDActive(b ? b.is_active : true);
    setDefOpen(true);
  }

  const saveDefinition = useMutation({
    mutationFn: async () => {
      if (!business) throw new Error(t("common.error"));
      if (!dName.trim()) throw new Error(t("beverages.nameRequired"));
      if (!dRecipe) throw new Error(t("beverages.recipeRequired"));
      const payload = {
        business_id: business.id,
        recipe_id: dRecipe,
        name: dName.trim(),
        unit: dUnit,
        description: dDesc.trim() || null,
        is_active: dActive,
      };
      if (defEditing) {
        const { error } = await supabase.from("beverages").update(payload).eq("id", defEditing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("beverages").insert(payload);
        if (error) throw error.code === "23505" ? new Error(t("beverages.recipeTaken")) : error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-definitions"] });
      toast.success(t("beverages.beverageSaved"));
      setDefOpen(false);
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const toggleDefinition = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from("beverages").update({ is_active: active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bev-definitions"] }),
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const deleteDefinition = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("beverages").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-definitions"] });
      toast.success(t("common.success"));
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  /* ---------------- production batch dialog ---------------- */
  const [batchOpen, setBatchOpen] = useState(false);
  const [bRecipe, setBRecipe] = useState<string>("");
  const [bQty, setBQty] = useState("");
  const [bUnit, setBUnit] = useState<string>("liter");
  const [bDept, setBDept] = useState<string>(NONE);
  const [bLabel, setBLabel] = useState("");
  const [bNote, setBNote] = useState("");

  const bIngredients = useMemo(
    () => (ingredients.data ?? []).filter((i) => i.recipe_id === bRecipe),
    [ingredients.data, bRecipe],
  );
  const bRecipeRow = bRecipe ? recipeById.get(bRecipe) : undefined;
  const bConvertedScale = bRecipeRow ? batchScale(Number(bQty || 0), bUnit, bRecipeRow.yield_quantity, bRecipeRow.unit) : 0;
  // The finished quantity the manager enters is authoritative. When the recipe yield
  // uses a different unit family we still estimate cost with a plain ratio instead of blocking.
  const bScale =
    bConvertedScale > 0
      ? bConvertedScale
      : bRecipeRow && Number(bRecipeRow.yield_quantity) > 0
        ? Number(bQty || 0) / Number(bRecipeRow.yield_quantity)
        : 0;
  const bUnitMismatch = Number(bQty) > 0 && !!bRecipeRow && bConvertedScale === 0;
  const bCost = useMemo(() => recipeBatchCost(bIngredients, productById, bScale), [bIngredients, productById, bScale]);
  const bMl = toMl(Number(bQty || 0), bUnit);
  const bCostPerMl = bMl > 0 ? bCost.total / bMl : 0;

  const createBatch = useMutation({
    mutationFn: async () => {
      if (!bRecipe) throw new Error(t("beverages.recipeRequired"));
      if (!(Number(bQty) > 0)) throw new Error(t("beverages.quantityRequired"));
      // Cost and stock deductions are recalculated and enforced on the server.
      const { error } = await supabase.rpc("record_beverage_batch", {
        p_recipe_id: bRecipe,
        p_produced: Number(bQty),
        p_unit: bUnit,
        p_department_id: bDept === NONE ? undefined : bDept,
        p_label: bLabel.trim() || undefined,
        p_note: bNote.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-batches"] });
      qc.invalidateQueries({ queryKey: ["bev-products"] });
      toast.success(t("beverages.batchCreated"));
      setBatchOpen(false);
      setBQty("");
      setBLabel("");
      setBNote("");
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  /* ---------------- serving size dialog ---------------- */
  const [ssOpen, setSsOpen] = useState(false);
  const [ssEditing, setSsEditing] = useState<ServingSize | null>(null);
  const [ssRecipe, setSsRecipe] = useState("");
  const [ssName, setSsName] = useState("");
  const [ssVolume, setSsVolume] = useState("");
  const [ssUnit, setSsUnit] = useState("ml");
  const [ssPrice, setSsPrice] = useState("");

  function startServing(recipeId?: string, s?: ServingSize) {
    setSsEditing(s ?? null);
    setSsRecipe(s?.recipe_id ?? recipeId ?? sellables[0]?.id ?? "");
    setSsName(s?.name ?? "");
    setSsVolume(s ? String(s.volume) : "");
    setSsUnit(s?.unit ?? "ml");
    setSsPrice(s ? String(s.price) : "");
    setSsOpen(true);
  }

  const saveServing = useMutation({
    mutationFn: async () => {
      if (!business) throw new Error(t("common.error"));
      if (!ssRecipe) throw new Error(t("beverages.recipeRequired"));
      if (!ssName.trim()) throw new Error(t("beverages.servingNameRequired"));
      if (!(Number(ssVolume) > 0)) throw new Error(t("beverages.volumeRequired"));
      if (!(Number(ssPrice) > 0)) throw new Error(t("beverages.priceRequired"));
      const payload = {
        business_id: business.id,
        recipe_id: ssRecipe,
        name: ssName.trim(),
        volume: Number(ssVolume),
        unit: ssUnit,
        price: Number(ssPrice),
        portion_factor: 1,
      };
      if (ssEditing) {
        const { error } = await supabase.from("serving_sizes").update(payload).eq("id", ssEditing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("serving_sizes").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-servings"] });
      toast.success(t("common.success"));
      setSsOpen(false);
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const toggleServing = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from("serving_sizes").update({ is_active: active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bev-servings"] }),
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const deleteServing = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("serving_sizes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-servings"] });
      toast.success(t("common.success"));
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  /* ---------------- waste dialog ---------------- */
  const [wasteBatch, setWasteBatch] = useState<Batch | null>(null);
  const [wQty, setWQty] = useState("");
  const [wReason, setWReason] = useState<AdjustmentReason>("spillage");
  const [wNote, setWNote] = useState("");

  const recordWaste = useMutation({
    mutationFn: async () => {
      if (!wasteBatch) return;
      if (!(Number(wQty) > 0)) throw new Error(t("beverages.quantityRequired"));
      const { error } = await supabase.rpc("record_batch_adjustment", {
        p_batch_id: wasteBatch.id,
        p_quantity: Number(wQty),
        p_reason: wReason,
        p_note: wNote.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-batches"] });
      qc.invalidateQueries({ queryKey: ["bev-adjustments"] });
      toast.success(t("beverages.wasteRecorded"));
      setWasteBatch(null);
      setWQty("");
      setWNote("");
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  /* ---------------- waste correction ---------------- */
  const [correcting, setCorrecting] = useState<Adjustment | null>(null);
  const [cQty, setCQty] = useState("");
  const [cReason, setCReason] = useState("");

  const correctWaste = useMutation({
    mutationFn: async () => {
      if (!correcting) return;
      if (!cReason.trim()) throw new Error(t("beverages.correctionReasonRequired"));
      const { error } = await supabase.rpc("correct_batch_adjustment", {
        p_adjustment_id: correcting.id,
        p_actual_quantity: Number(cQty || 0),
        p_reason: cReason.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bev-batches"] });
      qc.invalidateQueries({ queryKey: ["bev-adjustments"] });
      toast.success(t("beverages.correctionSaved"));
      setCorrecting(null);
      setCQty("");
      setCReason("");
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  /* ---------------- insights ---------------- */
  const insights = useMemo(() => {
    const rows = sales.data ?? [];
    const revenue = rows.reduce((s, r) => s + Number(r.total), 0);
    const cost = rows.reduce((s, r) => s + Number(r.cost), 0);
    const profit = rows.reduce((s, r) => s + Number(r.profit), 0);
    const qty = rows.reduce((s, r) => s + Number(r.quantity), 0);
    const volume = rows.reduce((s, r) => s + Number(r.volume), 0);

    const byBeverage = new Map<string, { name: string; qty: number; volume: number; revenue: number; profit: number }>();
    const byServing = new Map<string, { name: string; qty: number; revenue: number }>();
    const byMethod = new Map<string, number>();
    const byAccount = new Map<string, number>();
    for (const r of rows) {
      const rid = r.recipe_id ?? "?";
      const rname = recipeById.get(rid)?.name ?? r.item_name;
      const b = byBeverage.get(rid) ?? { name: rname, qty: 0, volume: 0, revenue: 0, profit: 0 };
      b.qty += Number(r.quantity);
      b.volume += Number(r.volume);
      b.revenue += Number(r.total);
      b.profit += Number(r.profit);
      byBeverage.set(rid, b);

      const sid = r.serving_size_id ?? "?";
      const s = byServing.get(sid) ?? { name: r.item_name, qty: 0, revenue: 0 };
      s.qty += Number(r.quantity);
      s.revenue += Number(r.total);
      byServing.set(sid, s);

      byMethod.set(r.payment_method, (byMethod.get(r.payment_method) ?? 0) + Number(r.total));
      const acc = r.payment_account_id ?? NONE;
      byAccount.set(acc, (byAccount.get(acc) ?? 0) + Number(r.total));
    }

    const remaining = (batches.data ?? []).reduce((s, b) => s + toMl(b.remaining_quantity, b.unit), 0);
    const waste = (batches.data ?? []).reduce((s, b) => s + toMl(b.wasted_quantity, b.unit), 0);
    return { revenue, cost, profit, qty, volume, remaining, waste, byBeverage, byServing, byMethod, byAccount };
  }, [sales.data, batches.data, recipeById]);

  const activeBatches = (batches.data ?? []).filter((b) => Number(b.remaining_quantity) > 0);
  const pastBatches = (batches.data ?? []).filter((b) => Number(b.remaining_quantity) <= 0);

  function BatchCard({ b }: { b: Batch }) {
    const recipe = b.recipe_id ? recipeById.get(b.recipe_id) : undefined;
    const producedMl = toMl(b.produced_quantity, b.unit);
    const perMl = producedMl > 0 ? Number(b.ingredient_cost) / producedMl : 0;
    const dept = departments.find((d) => d.id === b.department_id);
    return (
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Droplets className="h-4 w-4 text-primary" />
                {recipe?.name ?? t("beverages.unknownBeverage")}
                {b.label && <span className="text-muted-foreground">· {b.label}</span>}
              </CardTitle>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{new Date(b.created_at).toLocaleString()}</span>
                {dept && <Badge variant="secondary">{dept.name}</Badge>}
                <Badge variant={Number(b.remaining_quantity) > 0 ? "default" : "outline"}>
                  {Number(b.remaining_quantity) > 0 ? t("beverages.statusActive") : t("beverages.statusFinished")}
                </Badge>
              </div>
            </div>
            <div className="text-right">
              <div className="text-lg font-semibold">{formatVolume(toMl(b.remaining_quantity, b.unit))}</div>
              <div className="text-xs text-muted-foreground">{t("beverages.remaining")}</div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div>
              <div className="text-xs text-muted-foreground">{t("beverages.produced")}</div>
              <div>{formatVolume(producedMl)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{t("beverages.sold")}</div>
              <div>{formatVolume(toMl(b.sold_quantity, b.unit))}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{t("beverages.waste")}</div>
              <div>{formatVolume(toMl(b.wasted_quantity, b.unit))}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{t("beverages.batchCost")}</div>
              <div>{formatCurrency(b.ingredient_cost, currency)}</div>
            </div>
          </div>
          <div className="text-xs text-muted-foreground">
            {t("beverages.costPerMl", { amount: formatCurrency(perMl * 100, currency) })}
          </div>
          {Number(b.remaining_quantity) > 0 && (
            <Button variant="outline" size="sm" onClick={() => setWasteBatch(b)}>
              {t("beverages.recordWaste")}
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <CupSoda className="h-6 w-6 text-primary" /> {t("beverages.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("beverages.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isManager && (
            <Button variant="outline" onClick={() => startDefinition()} disabled={volumeRecipes.length === 0}>
              <Plus className="mr-2 h-4 w-4" /> {t("beverages.addBeverage")}
            </Button>
          )}
          <Button
            onClick={() => { setBRecipe(sellables[0]?.id ?? ""); setBatchOpen(true); }}
            disabled={sellables.length === 0}
          >
            <Plus className="mr-2 h-4 w-4" /> {t("beverages.newBatch")}
          </Button>
        </div>
      </div>

      <Tabs defaultValue="definitions">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="definitions">{t("beverages.definitions")}</TabsTrigger>
          <TabsTrigger value="batches">{t("beverages.batches")}</TabsTrigger>
          <TabsTrigger value="servings">{t("beverages.servingSizes")}</TabsTrigger>
          <TabsTrigger value="insights">{t("beverages.insights")}</TabsTrigger>
        </TabsList>

        <TabsContent value="definitions" className="mt-4 space-y-4">
          <p className="text-xs text-muted-foreground">{t("beverages.defsHint")}</p>
          {volumeRecipes.length === 0 && <p className="text-sm text-muted-foreground">{t("beverages.noRecipes")}</p>}
          {definitions.length === 0 ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">{t("beverages.noBeverages")}</CardContent></Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {definitions.map((bev) => {
                const recipe = recipeById.get(bev.recipe_id);
                const cost = recipeCostOf(bev.recipe_id);
                const bevBatches = (batches.data ?? []).filter((b) => b.recipe_id === bev.recipe_id);
                const liveBatches = bevBatches.filter((b) => Number(b.remaining_quantity) > 0);
                const remaining = liveBatches.reduce((s, b) => s + toMl(b.remaining_quantity, b.unit), 0);
                const sizes = (servings.data ?? []).filter((s) => s.recipe_id === bev.recipe_id);
                return (
                  <Card key={bev.id}>
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="flex items-center gap-2 text-base">
                            <CupSoda className="h-4 w-4 text-primary" /> {bev.name}
                          </CardTitle>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>{recipe?.name ?? t("beverages.unknownBeverage")}</span>
                            <Badge variant="secondary">{t(`beverages.units.${bev.unit}`, { defaultValue: bev.unit })}</Badge>
                            {!bev.is_active && <Badge variant="outline">{t("beverages.archivedBadge")}</Badge>}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-semibold">{formatCurrency(cost.total, currency)}</div>
                          <div className="text-xs text-muted-foreground">{t("beverages.currentRecipeCost")}</div>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm">
                      {bev.description && <p className="text-xs text-muted-foreground">{bev.description}</p>}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-xs text-muted-foreground">{t("beverages.activeBatchesCount")}</div>
                          <div>{formatNumber(liveBatches.length)}</div>
                        </div>
                        <div>
                          <div className="text-xs text-muted-foreground">{t("beverages.remainingVolume")}</div>
                          <div>{formatVolume(remaining)}</div>
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">{t("beverages.servingSizes")}</div>
                        {sizes.length === 0 ? (
                          <p className="text-xs text-muted-foreground">{t("beverages.noServings")}</p>
                        ) : (
                          <ul className="text-xs">
                            {sizes.map((s) => (
                              <li key={s.id} className="flex items-center justify-between gap-2">
                                <span>{s.name} · {formatVolume(toMl(s.volume, s.unit))}</span>
                                <span className={s.is_active ? "" : "text-muted-foreground line-through"}>
                                  {formatCurrency(s.price, currency)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {isManager && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button size="sm" variant="outline" onClick={() => startDefinition(bev)}>
                            <Pencil className="mr-1 h-3.5 w-3.5" /> {t("common.edit")}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => startServing(bev.recipe_id)}>
                            <Plus className="mr-1 h-3.5 w-3.5" /> {t("beverages.addServing")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!bev.is_active}
                            onClick={() => { setBRecipe(bev.recipe_id); setBUnit(bev.unit); setBatchOpen(true); }}
                          >
                            <Droplets className="mr-1 h-3.5 w-3.5" /> {t("beverages.newBatchFor")}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => toggleDefinition.mutate({ id: bev.id, active: !bev.is_active })}>
                            {bev.is_active ? t("beverages.archive") : t("beverages.restore")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => { if (confirm(t("beverages.confirmDeleteBeverage"))) deleteDefinition.mutate(bev.id); }}
                            aria-label={t("common.delete")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="batches" className="mt-4 space-y-4">
          <h2 className="text-sm font-medium text-muted-foreground">{t("beverages.activeBatches")}</h2>
          {activeBatches.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("beverages.noActiveBatches")}</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {activeBatches.map((b) => <BatchCard key={b.id} b={b} />)}
            </div>
          )}
          {pastBatches.length > 0 && (
            <>
              <h2 className="pt-2 text-sm font-medium text-muted-foreground">{t("beverages.pastBatches")}</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {pastBatches.slice(0, 10).map((b) => <BatchCard key={b.id} b={b} />)}
              </div>
            </>
          )}
          {(adjustments.data ?? []).length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{t("beverages.wasteLog")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {(adjustments.data ?? []).slice(0, 12).map((a) => {
                  const batch = (batches.data ?? []).find((b) => b.id === a.batch_id);
                  const recipe = batch?.recipe_id ? recipeById.get(batch.recipe_id) : undefined;
                  return (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
                      <span>{recipe?.name ?? t("beverages.unknownBeverage")}</span>
                      <span className="text-muted-foreground">
                        {a.reverses_adjustment_id ? t("beverages.correction") : t(`beverages.reasons.${a.reason}`)}
                      </span>
                      <span>{Number(a.quantity) < 0 ? "+ " : ""}{formatVolume(Math.abs(toMl(a.quantity, a.unit)))}</span>
                      <span className="text-xs text-muted-foreground">{new Date(a.created_at).toLocaleString()}</span>
                      {isManager && !a.corrected && !a.reverses_adjustment_id && Number(a.quantity) > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => { setCorrecting(a); setCQty(""); setCReason(""); }}
                        >
                          <Undo2 className="mr-1 h-3 w-3" /> {t("beverages.correct")}
                        </Button>
                      )}
                      {a.corrected && <Badge variant="outline">{t("beverages.corrected")}</Badge>}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="servings" className="mt-4 space-y-4">
          {isManager && (
            <Button variant="outline" onClick={() => startServing()} disabled={sellables.length === 0}>
              <Plus className="mr-2 h-4 w-4" /> {t("beverages.newServing")}
            </Button>
          )}
          {sellables.length === 0 && <p className="text-sm text-muted-foreground">{t("beverages.defineFirst")}</p>}
          {sellables.map((r) => {
            const rows = (servings.data ?? []).filter((s) => s.recipe_id === r.id);
            return (
              <Card key={r.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">{r.name}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {rows.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("beverages.noServings")}</p>
                  ) : (
                    rows.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0">
                        <div>
                          <div className="font-medium">{s.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {formatVolume(toMl(s.volume, s.unit))} · {formatCurrency(s.price, currency)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={s.is_active}
                            disabled={!isManager}
                            onCheckedChange={(v) => toggleServing.mutate({ id: s.id, active: v })}
                            aria-label={t("beverages.activeLabel")}
                          />
                          {isManager && (
                            <>
                              <Button variant="ghost" size="icon" onClick={() => startServing(r.id, s)} aria-label={t("common.edit")}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => deleteServing.mutate(s.id)} aria-label={t("common.delete")}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                  {isManager && (
                    <Button variant="outline" size="sm" onClick={() => startServing(r.id)}>
                      <Plus className="mr-2 h-4 w-4" /> {t("beverages.addServing")}
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
          <p className="text-xs text-muted-foreground">{t("beverages.priceHistoryHint")}</p>
        </TabsContent>

        <TabsContent value="insights" className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label={t("beverages.revenue")} value={formatCurrency(insights.revenue, currency)} />
            <StatCard label={t("beverages.cost")} value={formatCurrency(insights.cost, currency)} />
            <StatCard label={t("beverages.grossProfit")} value={formatCurrency(insights.profit, currency)} />
            <StatCard label={t("beverages.servingsSold")} value={formatNumber(insights.qty)} />
            <StatCard label={t("beverages.volumeSold")} value={formatVolume(insights.volume)} />
            <StatCard label={t("beverages.remainingProduction")} value={formatVolume(insights.remaining)} />
            <StatCard label={t("beverages.waste")} value={formatVolume(insights.waste)} />
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">{t("beverages.byBeverage")}</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                {insights.byBeverage.size === 0 ? <p className="text-muted-foreground">{t("common.empty")}</p> :
                  [...insights.byBeverage.values()].map((b) => (
                    <div key={b.name} className="flex items-center justify-between gap-2 border-b py-1 last:border-0">
                      <span>{b.name}</span>
                      <span className="text-muted-foreground">{formatVolume(b.volume)}</span>
                      <span>{formatCurrency(b.revenue, currency)}</span>
                    </div>
                  ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">{t("beverages.byServing")}</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                {insights.byServing.size === 0 ? <p className="text-muted-foreground">{t("common.empty")}</p> :
                  [...insights.byServing.values()].map((s) => (
                    <div key={s.name} className="flex items-center justify-between gap-2 border-b py-1 last:border-0">
                      <span>{s.name}</span>
                      <span className="text-muted-foreground">{formatNumber(s.qty)}</span>
                      <span>{formatCurrency(s.revenue, currency)}</span>
                    </div>
                  ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">{t("beverages.byMethod")}</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                {insights.byMethod.size === 0 ? <p className="text-muted-foreground">{t("common.empty")}</p> :
                  [...insights.byMethod.entries()].map(([m, v]) => (
                    <div key={m} className="flex items-center justify-between border-b py-1 last:border-0">
                      <span>{t(`payment.${m}`)}</span>
                      <span>{formatCurrency(v, currency)}</span>
                    </div>
                  ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">{t("beverages.byAccount")}</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                {insights.byAccount.size === 0 ? <p className="text-muted-foreground">{t("common.empty")}</p> :
                  [...insights.byAccount.entries()].map(([id, v]) => (
                    <div key={id} className="flex items-center justify-between border-b py-1 last:border-0">
                      <span>{(accounts.data ?? []).find((a) => a.id === id)?.name ?? t("accounts.notSpecified")}</span>
                      <span>{formatCurrency(v, currency)}</span>
                    </div>
                  ))}
              </CardContent>
            </Card>
          </div>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <BarChart3 className="h-3 w-3" /> {t("beverages.historyHint")}
          </p>
        </TabsContent>
      </Tabs>

      {/* Production batch dialog */}
      <Dialog open={batchOpen} onOpenChange={setBatchOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("beverages.newBatch")}</DialogTitle>
            <DialogDescription>{t("beverages.batchHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("beverages.beverage")}</Label>
              <Select value={bRecipe} onValueChange={setBRecipe}>
                <SelectTrigger><SelectValue placeholder={t("beverages.selectBeverage")} /></SelectTrigger>
                <SelectContent>
                  {sellables.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{t("beverages.producedQuantity")}</Label>
                <Input type="number" inputMode="decimal" value={bQty} onChange={(e) => setBQty(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>{t("beverages.unit")}</Label>
                <Select value={bUnit} onValueChange={setBUnit}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {VOLUME_UNITS.map((u) => <SelectItem key={u} value={u}>{t(`beverages.units.${u}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.batchLabel")}</Label>
              <Input value={bLabel} onChange={(e) => setBLabel(e.target.value)} placeholder={t("beverages.batchLabelPlaceholder")} />
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.department")}</Label>
              <Select value={bDept} onValueChange={setBDept}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("beverages.noDepartment")}</SelectItem>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("common.note")}</Label>
              <Textarea value={bNote} onChange={(e) => setBNote(e.target.value)} rows={2} />
            </div>
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span>{t("beverages.batchCost")}</span>
                <span className="font-semibold">{formatCurrency(bCost.total, currency)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{t("beverages.costPerMl", { amount: formatCurrency(bCostPerMl * 100, currency) })}</span>
                <span>{formatVolume(bMl)}</span>
              </div>
              {bCost.unknown > 0 && (
                <p className="mt-1 text-xs text-destructive">{t("beverages.unknownIngredients", { count: bCost.unknown })}</p>
              )}
              {bUnitMismatch && <p className="mt-1 text-xs text-muted-foreground">{t("beverages.yieldUnitMismatch")}</p>}
              <p className="mt-1 text-xs text-muted-foreground">{t("beverages.costFrozenHint")}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={() => createBatch.mutate()} disabled={createBatch.isPending}>{t("beverages.saveBatch")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Serving size dialog */}
      <Dialog open={ssOpen} onOpenChange={setSsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{ssEditing ? t("beverages.editServing") : t("beverages.newServing")}</DialogTitle>
            <DialogDescription>{t("beverages.servingHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("beverages.beverage")}</Label>
              <Select value={ssRecipe} onValueChange={setSsRecipe}>
                <SelectTrigger><SelectValue placeholder={t("beverages.selectBeverage")} /></SelectTrigger>
                <SelectContent>
                  {sellables.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.servingName")}</Label>
              <Input value={ssName} onChange={(e) => setSsName(e.target.value)} placeholder={t("beverages.servingNamePlaceholder")} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>{t("beverages.volume")}</Label>
                <Input type="number" inputMode="decimal" value={ssVolume} onChange={(e) => setSsVolume(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>{t("beverages.unit")}</Label>
                <Select value={ssUnit} onValueChange={setSsUnit}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {VOLUME_UNITS.map((u) => <SelectItem key={u} value={u}>{t(`beverages.units.${u}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("beverages.sellingPrice")}</Label>
                <Input type="number" inputMode="decimal" value={ssPrice} onChange={(e) => setSsPrice(e.target.value)} />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t("beverages.profitAutoHint")}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSsOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={() => saveServing.mutate()} disabled={saveServing.isPending}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Waste dialog */}
      <Dialog open={!!wasteBatch} onOpenChange={(o) => !o && setWasteBatch(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("beverages.recordWaste")}</DialogTitle>
            <DialogDescription>{t("beverages.wasteHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("beverages.quantityIn", { unit: t(`beverages.units.${wasteBatch?.unit === "ml" ? "ml" : "liter"}`) })}</Label>
              <Input type="number" inputMode="decimal" value={wQty} onChange={(e) => setWQty(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.reason")}</Label>
              <Select value={wReason} onValueChange={(v) => setWReason(v as AdjustmentReason)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ADJUSTMENT_REASONS.map((r) => <SelectItem key={r} value={r}>{t(`beverages.reasons.${r}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("common.note")}</Label>
              <Textarea value={wNote} onChange={(e) => setWNote(e.target.value)} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWasteBatch(null)}>{t("common.cancel")}</Button>
            <Button onClick={() => recordWaste.mutate()} disabled={recordWaste.isPending}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Waste correction dialog (manager only) */}
      <Dialog open={!!correcting} onOpenChange={(o) => !o && setCorrecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("beverages.correctTitle")}</DialogTitle>
            <DialogDescription>{t("beverages.correctHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              {t("beverages.originalEntry")}:{" "}
              <span className="font-medium">
                {correcting ? formatVolume(toMl(correcting.quantity, correcting.unit)) : ""}
              </span>
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.actualQuantity", { unit: correcting?.unit ?? "" })}</Label>
              <Input type="number" inputMode="decimal" value={cQty} onChange={(e) => setCQty(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.correctionReason")}</Label>
              <Textarea value={cReason} onChange={(e) => setCReason(e.target.value)} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCorrecting(null)}>{t("common.cancel")}</Button>
            <Button onClick={() => correctWaste.mutate()} disabled={correctWaste.isPending}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Beverage definition dialog (manager only) */}
      <Dialog open={defOpen} onOpenChange={setDefOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{defEditing ? t("beverages.editBeverage") : t("beverages.addBeverage")}</DialogTitle>
            <DialogDescription>{t("beverages.defsHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("beverages.beverageName")}</Label>
              <Input value={dName} onChange={(e) => setDName(e.target.value)} placeholder={t("beverages.beverageNamePlaceholder")} />
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.recipeLabel")}</Label>
              <Select value={dRecipe} onValueChange={setDRecipe}>
                <SelectTrigger><SelectValue placeholder={t("beverages.selectRecipe")} /></SelectTrigger>
                <SelectContent>
                  {activeRecipes.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.productionUnit")}</Label>
              <Select value={dUnit} onValueChange={setDUnit}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {VOLUME_UNITS.map((u) => <SelectItem key={u} value={u}>{t(`beverages.units.${u}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{t("beverages.descriptionLabel")}</Label>
              <Textarea value={dDesc} onChange={(e) => setDDesc(e.target.value)} rows={2} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={dActive} onCheckedChange={setDActive} aria-label={t("beverages.activeLabel")} />
              {t("beverages.activeLabel")}
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDefOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={() => saveDefinition.mutate()} disabled={saveDefinition.isPending}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-xl font-semibold">{value}</div>
      </CardContent>
    </Card>
  );
}