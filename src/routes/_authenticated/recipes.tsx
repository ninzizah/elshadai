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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { formatCurrency, formatNumber } from "@/lib/format";
import { compatibleUnits, conversionFactor, ingredientCost, RECIPE_UNITS } from "@/lib/units";
import { Plus, Trash2, Pencil, Archive, ArchiveRestore, ChefHat, Sparkles } from "lucide-react";
import { IngredientQuickAdd } from "@/components/ingredient-quick-add";

export const Route = createFileRoute("/_authenticated/recipes")({
  head: () => ({
    meta: [
      { title: "Recipes & dish costing — Elshadai" },
      { name: "description", content: "Build dishes from inventory ingredients and see the live cost of every recipe as ingredient prices change." },
      { property: "og:title", content: "Recipes & dish costing — Elshadai" },
      { property: "og:description", content: "Create dishes, pick ingredients from stock and track recipe cost automatically." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RecipesPage,
});

const NONE = "__none__";

type Product = { id: string; name: string; unit: string; buying_price: number };
type Recipe = {
  id: string;
  name: string;
  department_id: string | null;
  yield_quantity: number;
  unit: string;
  notes: string | null;
  is_active: boolean;
};
type Ingredient = {
  id: string;
  recipe_id: string;
  product_id: string;
  quantity: number;
  unit: string | null;
};
type DraftLine = { product_id: string; quantity: string; unit: string };

function RecipesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const { data: departments } = useActiveDepartments();
  const currency = business?.currency ?? "RWF";
  const canEdit = me ? me.isOwner || me.isManager : false;

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Recipe | null>(null);
  const [name, setName] = useState("");
  const [departmentId, setDepartmentId] = useState<string>(NONE);
  const [yieldQty, setYieldQty] = useState("1");
  const [yieldUnit, setYieldUnit] = useState("kg");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  /** null = closed, -1 = append a new line, >=0 = fill that line */
  const [quickAddFor, setQuickAddFor] = useState<number | null>(null);

  const products = useQuery({
    queryKey: ["products", "recipe-ingredients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, unit, buying_price")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []).map((p: any) => ({ ...p, buying_price: Number(p.buying_price) })) as Product[];
    },
  });

  const recipes = useQuery({
    queryKey: ["recipes"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipes")
        .select("id, name, department_id, yield_quantity, unit, notes, is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []).map((r: any) => ({ ...r, yield_quantity: Number(r.yield_quantity) })) as Recipe[];
    },
  });

  const ingredients = useQuery({
    queryKey: ["recipe-ingredients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipe_ingredients")
        .select("id, recipe_id, product_id, quantity, unit");
      if (error) throw error;
      return (data ?? []).map((i: any) => ({ ...i, quantity: Number(i.quantity) })) as Ingredient[];
    },
  });

  const productById = useMemo(() => {
    const m = new Map<string, Product>();
    (products.data ?? []).forEach((p) => m.set(p.id, p));
    return m;
  }, [products.data]);

  /** Live cost of one recipe, using each ingredient's CURRENT buying price. */
  function recipeCost(recipeId: string) {
    const rows = (ingredients.data ?? []).filter((i) => i.recipe_id === recipeId);
    let total = 0;
    let unknown = 0;
    for (const row of rows) {
      const p = productById.get(row.product_id);
      if (!p) { unknown++; continue; }
      const c = ingredientCost(row.quantity, row.unit || p.unit, p.unit, p.buying_price);
      if (c === null) unknown++;
      else total += c;
    }
    return { total, unknown, count: rows.length };
  }

  const draftCosts = useMemo(() => {
    return lines.map((l) => {
      const p = productById.get(l.product_id);
      if (!p) return null;
      return ingredientCost(Number(l.quantity || 0), l.unit || p.unit, p.unit, p.buying_price);
    });
  }, [lines, productById]);

  const draftTotal = draftCosts.reduce<number>((s, c) => s + (c ?? 0), 0);
  const draftYield = Number(yieldQty || 0);

  function resetForm() {
    setEditing(null);
    setName("");
    setDepartmentId(NONE);
    setYieldQty("1");
    setYieldUnit("kg");
    setNotes("");
    setLines([]);
  }

  function startCreate() {
    resetForm();
    setOpen(true);
  }

  function startEdit(r: Recipe) {
    setEditing(r);
    setName(r.name);
    setDepartmentId(r.department_id ?? NONE);
    setYieldQty(String(r.yield_quantity));
    setYieldUnit(r.unit);
    setNotes(r.notes ?? "");
    setLines(
      (ingredients.data ?? [])
        .filter((i) => i.recipe_id === r.id)
        .map((i) => ({
          product_id: i.product_id,
          quantity: String(i.quantity),
          unit: i.unit || productById.get(i.product_id)?.unit || "piece",
        })),
    );
    setOpen(true);
  }

  function addLine() {
    const first = products.data?.[0];
    setLines((prev) => [...prev, { product_id: first?.id ?? "", quantity: "", unit: first?.unit ?? "piece" }]);
  }

  function updateLine(idx: number, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!business) throw new Error(t("common.error"));
      const clean = lines.filter((l) => l.product_id && Number(l.quantity) > 0);
      const seen = new Set<string>();
      for (const l of clean) {
        if (seen.has(l.product_id)) throw new Error(t("recipes.duplicateIngredient"));
        seen.add(l.product_id);
      }

      const payload = {
        business_id: business.id,
        name: name.trim(),
        department_id: departmentId === NONE ? null : departmentId,
        yield_quantity: Number(yieldQty || 1),
        unit: yieldUnit.trim() || "kg",
        notes: notes.trim() || null,
      };

      let recipeId = editing?.id;
      if (recipeId) {
        const { error } = await supabase.from("recipes").update(payload).eq("id", recipeId);
        if (error) throw error;
        const { error: delErr } = await supabase.from("recipe_ingredients").delete().eq("recipe_id", recipeId);
        if (delErr) throw delErr;
      } else {
        const { data, error } = await supabase.from("recipes").insert(payload).select("id").single();
        if (error) throw error;
        recipeId = data.id;
      }

      if (clean.length) {
        const { error } = await supabase.from("recipe_ingredients").insert(
          clean.map((l) => ({
            business_id: business.id,
            recipe_id: recipeId!,
            product_id: l.product_id,
            quantity: Number(l.quantity),
            unit: l.unit,
          })),
        );
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recipes"] });
      qc.invalidateQueries({ queryKey: ["recipe-ingredients"] });
      toast.success(t("common.success"));
      setOpen(false);
      resetForm();
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const setActive = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from("recipes").update({ is_active: active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recipes"] });
      toast.success(t("common.success"));
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("recipes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recipes"] });
      qc.invalidateQueries({ queryKey: ["recipe-ingredients"] });
      toast.success(t("common.success"));
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const active = (recipes.data ?? []).filter((r) => r.is_active);
  const archived = (recipes.data ?? []).filter((r) => !r.is_active);

  function RecipeCard({ r }: { r: Recipe }) {
    const cost = recipeCost(r.id);
    const perUnit = r.yield_quantity > 0 ? cost.total / r.yield_quantity : 0;
    const rows = (ingredients.data ?? []).filter((i) => i.recipe_id === r.id);
    const dept = departments.find((d) => d.id === r.department_id);
    return (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <ChefHat className="h-4 w-4 text-primary" /> {r.name}
              </CardTitle>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{t("recipes.makes", { qty: formatNumber(r.yield_quantity, 2), unit: r.unit })}</span>
                {dept && <Badge variant="secondary">{dept.name}</Badge>}
                {!r.is_active && <Badge variant="outline">{t("recipes.archived")}</Badge>}
              </div>
            </div>
            <div className="text-right">
              <div className="text-lg font-semibold">{formatCurrency(cost.total, currency)}</div>
              <div className="text-xs text-muted-foreground">
                {t("recipes.perUnit", { amount: formatCurrency(perUnit, currency), unit: r.unit })}
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("recipes.noIngredients")}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((row) => {
                const p = productById.get(row.product_id);
                const c = p ? ingredientCost(row.quantity, row.unit || p.unit, p.unit, p.buying_price) : null;
                return (
                  <li key={row.id} className="flex items-center justify-between gap-3">
                    <span className="truncate">
                      {p?.name ?? "—"}{" "}
                      <span className="text-muted-foreground">
                        {formatNumber(row.quantity, 2)} {t(`inventory.units.${row.unit || p?.unit}`, { defaultValue: row.unit || p?.unit })}
                      </span>
                    </span>
                    <span className={c === null ? "text-destructive" : "text-muted-foreground"}>
                      {c === null ? t("recipes.unitMismatch") : formatCurrency(c, currency)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {r.notes && <p className="text-xs text-muted-foreground">{r.notes}</p>}
          {canEdit && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => startEdit(r)}>
                <Pencil className="mr-1 h-3.5 w-3.5" /> {t("common.edit")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setActive.mutate({ id: r.id, active: !r.is_active })}>
                {r.is_active ? (
                  <><Archive className="mr-1 h-3.5 w-3.5" /> {t("recipes.archive")}</>
                ) : (
                  <><ArchiveRestore className="mr-1 h-3.5 w-3.5" /> {t("recipes.restore")}</>
                )}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                onClick={() => {
                  if (confirm(t("recipes.confirmDelete"))) remove.mutate(r.id);
                }}
              >
                <Trash2 className="mr-1 h-3.5 w-3.5" /> {t("common.delete")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{t("recipes.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("recipes.subtitle")}</p>
        </div>
        {canEdit && (
          <Button onClick={startCreate}>
            <Plus className="mr-1 h-4 w-4" /> {t("recipes.newRecipe")}
          </Button>
        )}
      </div>

      <Tabs defaultValue="active">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="active">{t("recipes.activeTab")} ({active.length})</TabsTrigger>
          <TabsTrigger value="archived">{t("recipes.archivedTab")} ({archived.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="active" className="mt-4 space-y-3">
          {recipes.isLoading ? (
            <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
          ) : active.length === 0 ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">{t("recipes.empty")}</CardContent></Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {active.map((r) => <RecipeCard key={r.id} r={r} />)}
            </div>
          )}
        </TabsContent>
        <TabsContent value="archived" className="mt-4 space-y-3">
          {archived.length === 0 ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">{t("recipes.emptyArchived")}</CardContent></Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {archived.map((r) => <RecipeCard key={r.id} r={r} />)}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) resetForm(); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? t("recipes.editRecipe") : t("recipes.newRecipe")}</DialogTitle>
            <DialogDescription>{t("recipes.formHint")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label>{t("recipes.dishName")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("recipes.dishPlaceholder")} />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>{t("recipes.yield")}</Label>
                <Input type="number" step="0.01" value={yieldQty} onChange={(e) => setYieldQty(e.target.value)} />
              </div>
              <div>
                <Label>{t("recipes.yieldUnit")}</Label>
                <Select value={yieldUnit} onValueChange={setYieldUnit}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {RECIPE_UNITS.map((u) => (
                      <SelectItem key={u} value={u}>{t(`inventory.units.${u}`, { defaultValue: u })}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t("departments.title")}</Label>
                <Select value={departmentId} onValueChange={setDepartmentId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("recipes.noDepartment")}</SelectItem>
                    {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>{t("recipes.ingredients")}</Label>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={addLine} disabled={!products.data?.length}>
                    <Plus className="mr-1 h-3.5 w-3.5" /> {t("recipes.addIngredient")}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setQuickAddFor(-1)}>
                    <Sparkles className="mr-1 h-3.5 w-3.5" /> {t("ingredients.newIngredient")}
                  </Button>
                </div>
              </div>
              {!products.data?.length && (
                <p className="text-sm text-muted-foreground">{t("recipes.noProducts")}</p>
              )}
              {lines.map((l, idx) => {
                const p = productById.get(l.product_id);
                const units = p ? compatibleUnits(p.unit) : (RECIPE_UNITS as readonly string[]).slice();
                const cost = draftCosts[idx];
                const mismatch = p && Number(l.quantity) > 0 && cost === null;
                return (
                  <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2">
                    <div className="col-span-12 sm:col-span-5">
                      <Select
                        value={l.product_id || undefined}
                        onValueChange={(v) => {
                          const np = productById.get(v);
                          updateLine(idx, { product_id: v, unit: np?.unit ?? l.unit });
                        }}
                      >
                        <SelectTrigger><SelectValue placeholder={t("recipes.selectIngredient")} /></SelectTrigger>
                        <SelectContent>
                          {(products.data ?? []).map((pr) => (
                            <SelectItem key={pr.id} value={pr.id}>{pr.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <button
                        type="button"
                        className="mt-1 text-xs text-primary underline-offset-2 hover:underline"
                        onClick={() => setQuickAddFor(idx)}
                      >
                        {t("recipes.createMissingIngredient")}
                      </button>
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Input
                        type="number"
                        step="0.001"
                        placeholder={t("common.quantity")}
                        value={l.quantity}
                        onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Select value={l.unit} onValueChange={(v) => updateLine(idx, { unit: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {units.map((u) => (
                            <SelectItem key={u} value={u}>{t(`inventory.units.${u}`, { defaultValue: u })}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="col-span-3 text-right text-sm sm:col-span-2">
                      {mismatch ? (
                        <span className="text-destructive text-xs">{t("recipes.unitMismatch")}</span>
                      ) : (
                        formatCurrency(cost ?? 0, currency)
                      )}
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <Button size="icon" variant="ghost" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-md bg-muted/50 p-3 text-sm">
              <div className="flex items-center justify-between font-medium">
                <span>{t("recipes.totalCost")}</span>
                <span>{formatCurrency(draftTotal, currency)}</span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>{t("recipes.costPer", { unit: yieldUnit || "unit" })}</span>
                <span>{formatCurrency(draftYield > 0 ? draftTotal / draftYield : 0, currency)}</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t("recipes.livePriceHint")}</p>
            </div>

            <div>
              <Label>{t("recipes.notes")}</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || !name.trim()}>
              {save.isPending ? t("common.loading") : t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <IngredientQuickAdd
        open={quickAddFor !== null}
        onOpenChange={(o) => !o && setQuickAddFor(null)}
        onCreated={(p) => {
          const idx = quickAddFor;
          setLines((prev) => {
            if (idx === null || idx < 0) return [...prev, { product_id: p.id, quantity: "", unit: p.unit }];
            return prev.map((l, i) => (i === idx ? { ...l, product_id: p.id, unit: p.unit } : l));
          });
          setQuickAddFor(null);
        }}
      />
    </div>
  );
}