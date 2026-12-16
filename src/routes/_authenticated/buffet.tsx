import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useActiveDepartments, useMe } from "@/hooks/useDepartments";
import {
  useBuffetItems,
  useBuffetPlateItems,
  useBuffetReconciliation,
  useBuffetSales,
  useBuffetSessions,
  useBuffetWaste,
} from "@/hooks/useBuffet";
import {
  BUFFET_SHIFTS,
  BUFFET_UNITS,
  BUFFET_WASTE_REASONS,
  consumedQuantity,
  reconciliationTotals,
  type BuffetItem,
} from "@/lib/buffet";
import { compatibleUnits } from "@/lib/units";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";
import { formatCurrency, formatNumber } from "@/lib/format";
import { UtensilsCrossed } from "lucide-react";

export const Route = createFileRoute("/_authenticated/buffet")({
  head: () => ({
    meta: [
      { title: "Buffet management — Elshadai" },
      { name: "description", content: "Prepare a buffet, record the dishes cooked and their real cost, open service, then close and reconcile leftovers, waste and profit." },
      { property: "og:title", content: "Buffet management — Elshadai" },
      { property: "og:description", content: "The full buffet lifecycle: production, service, leftovers, waste and profit." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BuffetPage,
});

const NONE = "__none__";
const MANUAL = "__manual__";

type Recipe = { id: string; name: string; yield_quantity: number; unit: string; is_active: boolean };
type Product = { id: string; name: string; unit: string; buying_price: number };
type Staff = { id: string; user_id: string; full_name: string };

function BuffetPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const { data: departments } = useActiveDepartments();
  const currency = business?.currency ?? "RWF";
  const isManager = me ? me.isOwner || me.isManager : false;
  const isCashier = me?.role === "cashier";

  const sessions = useBuffetSessions();
  const [sessionId, setSessionId] = useState<string | null>(null);
  useEffect(() => {
    const list = sessions.data ?? [];
    if (!sessionId && list.length > 0) setSessionId(list[0]!.id);
  }, [sessions.data, sessionId]);
  const session = (sessions.data ?? []).find((s) => s.id === sessionId) ?? null;

  const items = useBuffetItems(sessionId);
  const sales = useBuffetSales(sessionId);
  const plateItems = useBuffetPlateItems(sessionId);
  const waste = useBuffetWaste(sessionId);
  const reconciliation = useBuffetReconciliation(sessionId);

  const recipes = useQuery({
    queryKey: ["buffet-recipes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("recipes").select("id, name, yield_quantity, unit, is_active").order("name");
      if (error) throw error;
      return (data ?? []).filter((r: any) => r.is_active) as Recipe[];
    },
  });
  const products = useQuery({
    queryKey: ["buffet-products"],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id, name, unit, buying_price").order("name");
      if (error) throw error;
      return (data ?? []) as Product[];
    },
  });
  const staff = useQuery({
    queryKey: ["buffet-staff"],
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_profiles").select("id, user_id, full_name").eq("is_active", true).order("full_name");
      if (error) return [] as Staff[];
      return (data ?? []) as Staff[];
    },
  });

  function refresh() {
    qc.invalidateQueries({ queryKey: ["buffet-sessions"] });
    qc.invalidateQueries({ queryKey: ["buffet-items", sessionId] });
    qc.invalidateQueries({ queryKey: ["buffet-waste", sessionId] });
    qc.invalidateQueries({ queryKey: ["buffet-reconciliation", sessionId] });
    qc.invalidateQueries({ queryKey: ["buffet-sales", sessionId] });
    qc.invalidateQueries({ queryKey: ["products-summary"] });
  }

  const revenue = (sales.data ?? []).reduce((s, x) => s + Number(x.total), 0);
  const plates = (sales.data ?? []).length;
  const dishes = items.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <UtensilsCrossed className="h-6 w-6 text-primary" /> {t("buffet.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("buffet.subtitle")}</p>
        </div>
        {isManager && <NewSessionDialog departments={departments} staff={staff.data ?? []} onDone={(id) => { refresh(); setSessionId(id); }} />}
      </div>

      {(sessions.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("buffet.noSessions")}</p>
      ) : (
        <div className="grid gap-2 sm:max-w-md">
          <Label className="text-xs">{t("buffetSales.session")}</Label>
          <Select value={sessionId ?? undefined} onValueChange={setSessionId}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(sessions.data ?? []).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.session_date} · {s.name} · {t(`buffet.status.${s.status}`, { defaultValue: s.status })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {session && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-lg">{session.name}</CardTitle>
                <Badge variant={session.status === "open" ? "default" : "secondary"}>
                  {t(`buffet.status.${session.status}`, { defaultValue: session.status })}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {session.session_date}
                {session.shift ? ` · ${t(`buffet.shifts.${session.shift}`, { defaultValue: session.shift })}` : ""}
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-4">
                <Stat label={t("buffet.revenue")} value={formatCurrency(revenue, currency)} />
                <Stat label={t("buffet.customers")} value={String(plates)} />
                <Stat label={t("buffet.averagePayment")} value={formatCurrency(plates ? revenue / plates : 0, currency)} />
                <Stat label={t("buffet.productionCost")} value={formatCurrency(dishes.reduce((s, d) => s + Number(d.production_cost), 0), currency)} />
              </div>
              {isManager && (
                <div className="flex flex-wrap gap-2">
                  {session.status === "draft" && (
                    <StatusButton sessionId={session.id} status="open" label={t("buffet.openService")} onDone={refresh} />
                  )}
                  {session.status === "open" && (
                    <StatusButton sessionId={session.id} status="closing" label={t("buffet.closeService")} onDone={refresh} />
                  )}
                  {session.status === "closed" && (
                    <ReopenDialog sessionId={session.id} onDone={refresh} />
                  )}
                </div>
              )}
              {session.status === "closed" && (
                <p className="text-xs text-muted-foreground">{t("buffet.closedLocked")}</p>
              )}
            </CardContent>
          </Card>

          <ProductionCard
            session={session}
            dishes={dishes}
            recipes={recipes.data ?? []}
            products={products.data ?? []}
            currency={currency}
            canProduce={!isCashier && (session.status === "draft" || session.status === "open")}
            canWaste={!isCashier && session.status !== "closed"}
            isManager={isManager}
            wasteEvents={waste.data ?? []}
            onDone={refresh}
          />

          {session.status === "closing" && isManager && (
            <ReconcileCard sessionId={session.id} dishes={dishes} revenue={revenue} currency={currency} onDone={refresh} />
          )}

          {session.status === "closed" && reconciliation.data && (
            <ClosedReport
              rec={reconciliation.data}
              dishes={dishes}
              sales={sales.data ?? []}
              currency={currency}
              isManager={isManager}
              sessionId={session.id}
              onDone={refresh}
            />
          )}

          <AnalyticsCard plateItems={plateItems.data ?? []} plates={plates} />
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}

function NewSessionDialog({
  departments,
  staff,
  onDone,
}: {
  departments: { id: string; name: string }[];
  staff: Staff[];
  onDone: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [shift, setShift] = useState<string>("lunch");
  const [departmentId, setDepartmentId] = useState<string>(NONE);
  const [chefId, setChefId] = useState<string>(NONE);
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_buffet_session", {
        p_name: name.trim(),
        p_session_date: date,
        p_shift: shift,
        p_department_id: departmentId === NONE ? undefined : departmentId,
        p_chef_id: chefId === NONE ? undefined : chefId,
        p_price_per_plate: Number(price) || 0,
        p_note: note.trim() || undefined,
      });
      if (error) throw error;
      return data as unknown as string;
    },
    onSuccess: (id) => {
      toast.success(t("buffet.created"));
      setOpen(false);
      setName("");
      setNote("");
      onDone(id);
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>{t("buffet.newSession")}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{t("buffet.newSession")}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.name")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t("buffet.namePlaceholder")} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">{t("common.date")}</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("buffet.shift")}</Label>
              <Select value={shift} onValueChange={setShift}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BUFFET_SHIFTS.map((s) => <SelectItem key={s} value={s}>{t(`buffet.shifts.${s}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("beverages.department")}</Label>
              <Select value={departmentId} onValueChange={setDepartmentId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("beverages.noDepartment")}</SelectItem>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("buffet.chef")}</Label>
              <Select value={chefId} onValueChange={setChefId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("common.none")}</SelectItem>
                  {staff.map((s) => <SelectItem key={s.user_id} value={s.user_id}>{s.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.pricePerPlate")}</Label>
            <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0" />
            <p className="text-xs text-muted-foreground">{t("buffet.pricePerPlateHint")}</p>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.note")}</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !name.trim()}>{t("common.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusButton({ sessionId, status, label, onDone }: { sessionId: string; status: string; label: string; onDone: () => void }) {
  const { t } = useTranslation();
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("set_buffet_status", { p_session_id: sessionId, p_status: status });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("buffet.statusChanged")); onDone(); },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });
  return <Button onClick={() => m.mutate()} disabled={m.isPending}>{label}</Button>;
}

function ReopenDialog({ sessionId, onDone }: { sessionId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("set_buffet_status", { p_session_id: sessionId, p_status: "open", p_reason: reason.trim() });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("buffet.reopened")); setOpen(false); setReason(""); onDone(); },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline">{t("buffet.reopen")}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("buffet.reopen")}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t("buffet.reopenHint")}</p>
        <div className="space-y-1">
          <Label className="text-xs">{t("buffet.reason")}</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter>
          <Button onClick={() => m.mutate()} disabled={m.isPending || !reason.trim()}>{t("common.confirm")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ProductionCard({
  session,
  dishes,
  recipes,
  products,
  currency,
  canProduce,
  canWaste,
  isManager,
  wasteEvents,
  onDone,
}: {
  session: { id: string; status: string };
  dishes: BuffetItem[];
  recipes: Recipe[];
  products: Product[];
  currency: string;
  canProduce: boolean;
  canWaste: boolean;
  isManager: boolean;
  wasteEvents: { id: string; session_item_id: string; quantity: number; unit: string; reason: string; corrected: boolean; reverses_event_id: string | null; created_at: string }[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<string>(MANUAL);
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState<string>("kg");
  const [unitCost, setUnitCost] = useState("");
  const [countable, setCountable] = useState(false);
  const [note, setNote] = useState("");

  function openFor(next: string) {
    setSource(next);
    setName("");
    setQty("");
    setUnitCost("");
    setNote("");
    setCountable(false);
    setOpen(true);
  }

  const recipe = recipes.find((r) => `r:${r.id}` === source) ?? null;
  const product = products.find((p) => `p:${p.id}` === source) ?? null;
  const unitOptions = useMemo(() => {
    if (recipe) return compatibleUnits(recipe.unit);
    if (product) return compatibleUnits(product.unit);
    return BUFFET_UNITS as unknown as string[];
  }, [recipe, product]);
  useEffect(() => {
    if (!unitOptions.includes(unit)) setUnit(unitOptions[0] ?? "kg");
  }, [unitOptions, unit]);

  const add = useMutation({
    mutationFn: async () => {
      const quantity = Number(qty);
      if (!Number.isFinite(quantity) || quantity <= 0) throw new Error(t("buffet.quantityRequired"));
      if (source === MANUAL && !name.trim()) throw new Error(t("buffet.dishNameRequired"));
      if (source === MANUAL && !(Number(unitCost) >= 0)) throw new Error(t("buffet.costRequired"));
      const { error } = await supabase.rpc("add_buffet_production", {
        p_session_id: session.id,
        p_quantity: quantity,
        p_unit: unit,
        p_recipe_id: recipe ? recipe.id : undefined,
        p_product_id: product ? product.id : undefined,
        p_item_name: name.trim() || undefined,
        p_manual_unit_cost: source === MANUAL ? Number(unitCost) : undefined,
        p_countable: countable,
        p_note: note.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("buffet.dishAdded"));
      setName(""); setQty(""); setUnitCost(""); setNote(""); setCountable(false);
      setOpen(false);
      onDone();
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("buffet.production")}</CardTitle>
        <p className="text-xs text-muted-foreground">{t("buffet.productionHint")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {canProduce && (
          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">{t("buffet.chooseDish")}</div>
            {recipes.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("buffet.noRecipes")}</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {recipes.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => openFor(`r:${r.id}`)}
                    className="rounded-md border p-3 text-left transition-colors hover:border-primary"
                  >
                    <div className="text-sm font-semibold">{r.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatNumber(r.yield_quantity, 2)} {r.unit} · {t("buffet.tapToProduce")}
                    </div>
                  </button>
                ))}
              </div>
            )}
            {isManager && (
              <Button variant="ghost" size="sm" onClick={() => openFor(MANUAL)}>{t("buffet.otherItem")}</Button>
            )}

            <Dialog open={open} onOpenChange={setOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{recipe ? recipe.name : t("buffet.otherItem")}</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  {!recipe && (
                    <>
                      <div className="space-y-1">
                        <Label className="text-xs">{t("buffet.dishSource")}</Label>
                        <Select value={source} onValueChange={setSource}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={MANUAL}>{t("buffet.manualDish")}</SelectItem>
                            {products.map((p) => <SelectItem key={p.id} value={`p:${p.id}`}>{t("buffet.fromProduct", { name: p.name })}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">{t("buffet.dishName")}</Label>
                        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={product?.name ?? t("buffet.dishNamePlaceholder")} />
                      </div>
                    </>
                  )}
                  <div className="space-y-1">
                    <Label className="text-xs">{t("buffet.quantityPrepared")}</Label>
                    <div className="flex gap-2">
                      <Input autoFocus inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
                      <Select value={unit} onValueChange={setUnit}>
                        <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {unitOptions.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    {recipe && <p className="text-xs text-muted-foreground">{t("buffet.recipeCostAuto")}</p>}
                  </div>
                  {source === MANUAL && (
                    <div className="space-y-1">
                      <Label className="text-xs">{t("buffet.costPerUnit")}</Label>
                      <Input inputMode="decimal" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} placeholder="0" />
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label className="text-xs">{t("buffet.countable")}</Label>
                    <div className="flex h-10 items-center gap-2">
                      <Switch checked={countable} onCheckedChange={setCountable} />
                      <span className="text-xs text-muted-foreground">{t("buffet.countableHint")}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("common.note")}</Label>
                    <Input value={note} onChange={(e) => setNote(e.target.value)} />
                  </div>
                </div>
                <DialogFooter>
                  <Button onClick={() => add.mutate()} disabled={add.isPending}>{t("buffet.addDish")}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        )}

        {dishes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("buffet.noDishes")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2">{t("buffet.dish")}</th>
                  <th>{t("buffet.prepared")}</th>
                  <th>{t("buffet.productionCost")}</th>
                  <th>{t("buffet.leftover")}</th>
                  <th>{t("buffet.wasted")}</th>
                  <th>{t("buffet.staffMeals")}</th>
                  <th>{t("buffet.complimentary")}</th>
                  <th>{t("buffet.consumed")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {dishes.map((d) => (
                  <tr key={d.id} className="border-b last:border-0">
                    <td className="py-2 font-medium">{d.item_name}</td>
                    <td>{formatNumber(d.produced_quantity)} {d.unit}</td>
                    <td>{formatCurrency(Number(d.production_cost), currency)}</td>
                    <td>{formatNumber(d.leftover_quantity)}</td>
                    <td>{formatNumber(d.wasted_quantity)}</td>
                    <td>{formatNumber(d.staff_meal_quantity)}</td>
                    <td>{formatNumber(d.complimentary_quantity)}</td>
                    <td>{formatNumber(consumedQuantity(d))} {d.unit}</td>
                    <td className="text-right">
                      {canWaste && <WasteDialog item={d} onDone={onDone} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {wasteEvents.length > 0 && (
          <div className="space-y-1">
            <div className="text-xs font-medium text-muted-foreground">{t("buffet.wasteLog")}</div>
            {wasteEvents.map((w) => {
              const dish = dishes.find((d) => d.id === w.session_item_id);
              return (
                <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 text-sm last:border-0">
                  <span>{dish?.item_name ?? "—"} · {formatNumber(w.quantity)} {w.unit}</span>
                  <Badge variant="outline">{t(`buffet.wasteReasons.${w.reason}`, { defaultValue: w.reason })}</Badge>
                  <span className="text-xs text-muted-foreground">{new Date(w.created_at).toLocaleString()}</span>
                  {isManager && !w.corrected && !w.reverses_event_id && w.quantity > 0 && (
                    <CorrectWasteDialog eventId={w.id} original={w.quantity} unit={w.unit} onDone={onDone} />
                  )}
                  {w.corrected && <Badge variant="secondary">{t("buffet.corrected")}</Badge>}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function WasteDialog({ item, onDone }: { item: BuffetItem; onDone: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState<string>("spoilage");
  const [note, setNote] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      const quantity = Number(qty);
      if (!Number.isFinite(quantity) || quantity <= 0) throw new Error(t("buffet.quantityRequired"));
      const { error } = await supabase.rpc("record_buffet_waste", {
        p_session_item_id: item.id,
        p_quantity: quantity,
        p_reason: reason,
        p_note: note.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("buffet.wasteRecorded")); setOpen(false); setQty(""); setNote(""); onDone(); },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline">{t("buffet.recordWaste")}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{item.item_name}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("common.quantity")} ({item.unit})</Label>
            <Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.reason")}</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {BUFFET_WASTE_REASONS.map((r) => <SelectItem key={r} value={r}>{t(`buffet.wasteReasons.${r}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.note")}</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => m.mutate()} disabled={m.isPending}>{t("common.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CorrectWasteDialog({ eventId, original, unit, onDone }: { eventId: string; original: number; unit: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState(String(original));
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("correct_buffet_waste", {
        p_event_id: eventId,
        p_actual_quantity: Number(qty),
        p_reason: reason.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("buffet.correctionSaved")); setOpen(false); onDone(); },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">{t("buffet.correct")}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("buffet.correctWaste")}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t("buffet.correctWasteHint")}</p>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.actualQuantity")} ({unit})</Label>
            <Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.reason")}</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => m.mutate()} disabled={m.isPending || !reason.trim()}>{t("common.confirm")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReconcileCard({
  sessionId,
  dishes,
  revenue,
  currency,
  onDone,
}: {
  sessionId: string;
  dishes: BuffetItem[];
  revenue: number;
  currency: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Record<string, { leftover: string; staff: string; free: string }>>({});
  const [expenses, setExpenses] = useState("");
  const [note, setNote] = useState("");

  function value(id: string, key: "leftover" | "staff" | "free", fallback: number) {
    const raw = rows[id]?.[key];
    if (raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }
  function set(id: string, key: "leftover" | "staff" | "free", v: string) {
    setRows((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? { leftover: "", staff: "", free: "" }), [key]: v },
    }));
  }

  const preview = useMemo(() => {
    const merged = dishes.map((d) => ({
      ...d,
      leftover_quantity: value(d.id, "leftover", 0),
      staff_meal_quantity: value(d.id, "staff", d.staff_meal_quantity),
      complimentary_quantity: value(d.id, "free", d.complimentary_quantity),
    }));
    return reconciliationTotals(merged, revenue, Number(expenses) || 0);
  }, [dishes, rows, revenue, expenses]);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("reconcile_buffet_session", {
        p_session_id: sessionId,
        p_items: dishes.map((d) => ({
          item_id: d.id,
          leftover: value(d.id, "leftover", 0),
          staff_meal: value(d.id, "staff", d.staff_meal_quantity),
          complimentary: value(d.id, "free", d.complimentary_quantity),
        })),
        p_expenses_total: Number(expenses) || 0,
        p_note: note.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("buffet.reconciled")); onDone(); },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("buffet.reconcile")}</CardTitle>
        <p className="text-xs text-muted-foreground">{t("buffet.reconcileHint")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2">{t("buffet.dish")}</th>
                <th>{t("buffet.prepared")}</th>
                <th>{t("buffet.leftover")}</th>
                <th>{t("buffet.staffMeals")}</th>
                <th>{t("buffet.complimentary")}</th>
              </tr>
            </thead>
            <tbody>
              {dishes.map((d) => (
                <tr key={d.id} className="border-b last:border-0">
                  <td className="py-2 font-medium">{d.item_name}</td>
                  <td>{formatNumber(d.produced_quantity)} {d.unit}</td>
                  <td><Input className="w-24" inputMode="decimal" value={rows[d.id]?.leftover ?? ""} onChange={(e) => set(d.id, "leftover", e.target.value)} placeholder="0" /></td>
                  <td><Input className="w-24" inputMode="decimal" value={rows[d.id]?.staff ?? ""} onChange={(e) => set(d.id, "staff", e.target.value)} placeholder={String(d.staff_meal_quantity)} /></td>
                  <td><Input className="w-24" inputMode="decimal" value={rows[d.id]?.free ?? ""} onChange={(e) => set(d.id, "free", e.target.value)} placeholder={String(d.complimentary_quantity)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.expenses")}</Label>
            <Input inputMode="decimal" value={expenses} onChange={(e) => setExpenses(e.target.value)} placeholder="0" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.note")}</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Stat label={t("buffet.productionCost")} value={formatCurrency(preview.production, currency)} />
          <Stat label={t("buffet.remainingValue")} value={formatCurrency(preview.remaining, currency)} />
          <Stat label={t("buffet.consumedCost")} value={formatCurrency(preview.consumed, currency)} />
          <Stat label={t("buffet.revenue")} value={formatCurrency(revenue, currency)} />
          <Stat label={t("buffet.grossProfit")} value={formatCurrency(preview.gross, currency)} />
          <Stat label={t("buffet.netProfit")} value={formatCurrency(preview.net, currency)} />
          <Stat label={t("buffet.wasteValue")} value={formatCurrency(preview.waste, currency)} />
          <Stat label={t("buffet.staffMealValue")} value={formatCurrency(preview.staffMeals + preview.complimentary, currency)} />
        </div>

        <Button onClick={() => save.mutate()} disabled={save.isPending}>{t("buffet.closeAndFreeze")}</Button>
      </CardContent>
    </Card>
  );
}

function ClosedReport({
  rec,
  dishes,
  sales,
  currency,
  isManager,
  sessionId,
  onDone,
}: {
  rec: any;
  dishes: BuffetItem[];
  sales: { total: number; payment_method: string; payment_account_id: string | null }[];
  currency: string;
  isManager: boolean;
  sessionId: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const byMethod = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of sales) m[s.payment_method] = (m[s.payment_method] ?? 0) + Number(s.total);
    return m;
  }, [sales]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t("buffet.closedReport")}</CardTitle>
          {isManager && <CorrectReconciliationDialog sessionId={sessionId} onDone={onDone} />}
        </div>
        {rec.corrected && <p className="text-xs text-muted-foreground">{t("buffet.correctedNote", { reason: rec.correction_reason ?? "" })}</p>}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Stat label={t("buffet.customers")} value={String(rec.plates_sold)} />
          <Stat label={t("buffet.revenue")} value={formatCurrency(Number(rec.revenue), currency)} />
          <Stat label={t("buffet.productionCost")} value={formatCurrency(Number(rec.production_cost), currency)} />
          <Stat label={t("buffet.remainingValue")} value={formatCurrency(Number(rec.remaining_value), currency)} />
          <Stat label={t("buffet.consumedCost")} value={formatCurrency(Number(rec.consumed_cost), currency)} />
          <Stat label={t("buffet.wasteValue")} value={formatCurrency(Number(rec.waste_value), currency)} />
          <Stat label={t("buffet.staffMealValue")} value={formatCurrency(Number(rec.staff_meal_value), currency)} />
          <Stat label={t("buffet.complimentaryValue")} value={formatCurrency(Number(rec.complimentary_value), currency)} />
          <Stat label={t("buffet.grossProfit")} value={formatCurrency(Number(rec.gross_profit), currency)} />
          <Stat label={t("buffet.expenses")} value={formatCurrency(Number(rec.expenses_total), currency)} />
          <Stat label={t("buffet.netProfit")} value={formatCurrency(Number(rec.net_profit), currency)} />
        </div>

        <div>
          <div className="mb-1 text-xs font-medium text-muted-foreground">{t("buffet.payments")}</div>
          <div className="grid gap-2 sm:grid-cols-3">
            {Object.entries(byMethod).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between rounded border p-2 text-sm">
                <span>{t(`payment.${k}`, { defaultValue: k })}</span>
                <span className="font-medium">{formatCurrency(v, currency)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2">{t("buffet.dish")}</th>
                <th>{t("buffet.prepared")}</th>
                <th>{t("buffet.leftover")}</th>
                <th>{t("buffet.consumed")}</th>
                <th>{t("buffet.productionCost")}</th>
              </tr>
            </thead>
            <tbody>
              {dishes.map((d) => (
                <tr key={d.id} className="border-b last:border-0">
                  <td className="py-2 font-medium">{d.item_name}</td>
                  <td>{formatNumber(d.produced_quantity)} {d.unit}</td>
                  <td>{formatNumber(d.leftover_quantity)} {d.unit}</td>
                  <td>{formatNumber(consumedQuantity(d))} {d.unit}</td>
                  <td>{formatCurrency(Number(d.production_cost), currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function CorrectReconciliationDialog({ sessionId, onDone }: { sessionId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [revenueAdj, setRevenueAdj] = useState("");
  const [costAdj, setCostAdj] = useState("");
  const [expenses, setExpenses] = useState("");
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("correct_buffet_reconciliation", {
        p_session_id: sessionId,
        p_revenue_adjustment: Number(revenueAdj) || 0,
        p_cost_adjustment: Number(costAdj) || 0,
        p_expenses_total: expenses === "" ? undefined : Number(expenses),
        p_reason: reason.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("buffet.correctionSaved")); setOpen(false); onDone(); },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline">{t("buffet.correctClosed")}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("buffet.correctClosed")}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t("buffet.correctClosedHint")}</p>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.revenueAdjustment")}</Label>
            <Input inputMode="decimal" value={revenueAdj} onChange={(e) => setRevenueAdj(e.target.value)} placeholder="0" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.costAdjustment")}</Label>
            <Input inputMode="decimal" value={costAdj} onChange={(e) => setCostAdj(e.target.value)} placeholder="0" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.expenses")}</Label>
            <Input inputMode="decimal" value={expenses} onChange={(e) => setExpenses(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("buffet.reason")}</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => m.mutate()} disabled={m.isPending || !reason.trim()}>{t("common.confirm")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AnalyticsCard({ plateItems, plates }: { plateItems: { item_name: string; quantity: number; countable: boolean }[]; plates: number }) {
  const { t } = useTranslation();
  const rows = useMemo(() => {
    const m: Record<string, { name: string; picks: number; qty: number; countable: boolean }> = {};
    for (const p of plateItems) {
      const r = (m[p.item_name] ??= { name: p.item_name, picks: 0, qty: 0, countable: p.countable });
      r.picks += 1;
      r.qty += Number(p.quantity);
    }
    return Object.values(m).sort((a, b) => b.picks - a.picks);
  }, [plateItems]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("buffet.analytics")}</CardTitle>
        <p className="text-xs text-muted-foreground">{t("buffet.analyticsHint")}</p>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
        ) : (
          <div className="space-y-1 text-sm">
            {rows.map((r) => (
              <div key={r.name} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
                <span className="font-medium">{r.name}</span>
                <span className="text-muted-foreground">
                  {t("buffet.pickedBy", { count: r.picks })}
                  {plates > 0 ? ` · ${Math.round((r.picks / plates) * 100)}%` : ""}
                </span>
                {r.countable && (
                  <span className="text-muted-foreground">
                    {t("buffet.piecesTotal", { count: r.qty })}
                    {plates > 0 ? ` · ${t("buffet.piecesAverage", { value: (r.qty / plates).toFixed(2) })}` : ""}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
