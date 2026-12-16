import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Loader2, Plus, Printer, Upload } from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency, formatNumber } from "@/lib/format";
import { DIRECT_PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { CorrectButton, CorrectedBadge } from "@/components/correct-transaction";
import {
  EXPENSE_CATEGORIES,
  MATERIAL_UNITS,
  evidenceUrl,
  projectMoney,
  stageProgress,
  todayIso,
  useActivities,
  useAttendance,
  useConstructionMode,
  useEvidence,
  useMaterialUsage,
  useMaterials,
  useProject,
  useProjectExpenses,
  usePurchases,
  useStages,
  useSuppliers,
  useSupplierPayments,
  useWorkers,
  type Attendance,
  type Material,
  type ProjectStatus,
  type Stage,
} from "@/hooks/useConstruction";

export const Route = createFileRoute("/_authenticated/construction_/$id")({
  head: () => ({ meta: [{ title: "Project — Elshadai" }] }),
  component: ProjectWorkspace,
});

const NONE = "__none__";

function ProjectWorkspace() {
  const { id } = Route.useParams();
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const { canManage } = useConstructionMode();

  const project = useProject(id);
  const stages = useStages(id);
  const purchases = usePurchases(id);
  const expenses = useProjectExpenses(id);

  if (project.isLoading) return <div className="p-4 text-sm text-muted-foreground">{t("common.loading")}</div>;
  if (!project.data) return <div className="p-4 text-sm text-muted-foreground">{t("construction.notFound")}</div>;

  const p = project.data;
  const money = projectMoney(p, purchases.data ?? [], expenses.data ?? []);
  const progress = stageProgress(stages.data ?? []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Button variant="ghost" size="sm" asChild className="-ml-2 mb-1">
            <Link to="/construction">
              <ArrowLeft className="mr-2 h-4 w-4" />
              {t("construction.title")}
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">{p.name}</h1>
          <p className="text-sm text-muted-foreground">
            {[p.beneficiary, p.location, p.responsible_name].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Badge variant={p.status === "completed" ? "secondary" : "default"}>{t(`construction.status.${p.status}`)}</Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("construction.progress")} value={`${progress}%`} />
        <Stat label={t("construction.budget")} value={formatCurrency(money.budget, currency)} />
        <Stat label={t("construction.spent")} value={formatCurrency(money.spent, currency)} hint={money.utilisation !== null ? t("construction.report.utilisation", { pct: Math.round(money.utilisation) }) : undefined} />
        <Stat label={t("construction.remaining")} value={formatCurrency(money.remaining, currency)} hint={money.owed > 0 ? t("construction.owedSuppliers", { amount: formatCurrency(money.owed, currency) }) : undefined} />
      </div>

      <Tabs defaultValue="progress">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="progress">{t("construction.tabs.progress")}</TabsTrigger>
          <TabsTrigger value="materials">{t("construction.tabs.materials")}</TabsTrigger>
          <TabsTrigger value="workers">{t("construction.tabs.workers")}</TabsTrigger>
          <TabsTrigger value="expenses">{t("construction.tabs.expenses")}</TabsTrigger>
          <TabsTrigger value="activity">{t("construction.tabs.activity")}</TabsTrigger>
          <TabsTrigger value="evidence">{t("construction.tabs.evidence")}</TabsTrigger>
          {canManage && <TabsTrigger value="report">{t("construction.tabs.report")}</TabsTrigger>}
        </TabsList>

        <TabsContent value="progress" className="mt-4">
          <StagesTab projectId={id} />
        </TabsContent>
        <TabsContent value="materials" className="mt-4">
          <MaterialsTab projectId={id} currency={currency} canManage={canManage} />
        </TabsContent>
        <TabsContent value="workers" className="mt-4">
          <WorkersTab projectId={id} currency={currency} canManage={canManage} />
        </TabsContent>
        <TabsContent value="expenses" className="mt-4">
          <ExpensesTab projectId={id} currency={currency} />
        </TabsContent>
        <TabsContent value="activity" className="mt-4">
          <ActivityTab projectId={id} currency={currency} />
        </TabsContent>
        <TabsContent value="evidence" className="mt-4">
          <EvidenceTab projectId={id} />
        </TabsContent>
        {canManage && (
          <TabsContent value="report" className="mt-4">
            <ReportTab projectId={id} currency={currency} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

/* ------------------------------------------------------------------ stages */

function StagesTab({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const stages = useStages(projectId);
  const today = todayIso();
  const [saving, setSaving] = useState<string | null>(null);

  async function update(stageId: string, patch: Partial<Stage>) {
    setSaving(stageId);
    const { error } = await supabase.from("construction_stages").update(patch).eq("id", stageId);
    setSaving(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    await qc.invalidateQueries({ queryKey: ["construction-stages", projectId] });
    await qc.invalidateQueries({ queryKey: ["construction-stages-all"] });
  }

  return (
    <div className="space-y-4">
      {(stages.data ?? []).map((s) => {
        const done = Number(s.progress_pct) >= 100;
        const late = !done && s.planned_end && s.planned_end < today;
        return (
          <Card key={s.id}>
            <CardContent className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium">{s.name}</div>
                <Badge variant={done ? "secondary" : late ? "destructive" : "outline"}>
                  {done ? t("construction.stagesUi.done") : late ? t("construction.stagesUi.behind") : t("construction.stagesUi.onSchedule")}
                </Badge>
              </div>
              <Progress value={Number(s.progress_pct)} />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-2">
                  <Label>{t("construction.stagesUi.progressPct")}</Label>
                  <Input
                    inputMode="numeric"
                    defaultValue={String(Number(s.progress_pct))}
                    onBlur={(e) => {
                      const v = Math.max(0, Math.min(100, Number(e.target.value || 0)));
                      if (v !== Number(s.progress_pct)) void update(s.id, { progress_pct: v });
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t("construction.stagesUi.plannedStart")}</Label>
                  <Input type="date" defaultValue={s.planned_start ?? ""} onBlur={(e) => void update(s.id, { planned_start: e.target.value || null })} />
                </div>
                <div className="space-y-2">
                  <Label>{t("construction.stagesUi.plannedEnd")}</Label>
                  <Input type="date" defaultValue={s.planned_end ?? ""} onBlur={(e) => void update(s.id, { planned_end: e.target.value || null })} />
                </div>
                <div className="space-y-2">
                  <Label>{t("construction.stagesUi.actualEnd")}</Label>
                  <Input type="date" defaultValue={s.actual_end ?? ""} onBlur={(e) => void update(s.id, { actual_end: e.target.value || null })} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>{t("construction.stagesUi.notes")}</Label>
                <Textarea rows={2} defaultValue={s.note ?? ""} onBlur={(e) => void update(s.id, { note: e.target.value || null })} />
              </div>
              {saving === s.id && <div className="text-xs text-muted-foreground">{t("common.saving")}</div>}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

/* --------------------------------------------------------------- materials */

function MaterialsTab({ projectId, currency, canManage }: { projectId: string; currency: string; canManage: boolean }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const qc = useQueryClient();
  const materials = useMaterials(projectId);
  const usage = useMaterialUsage(projectId);
  const purchases = usePurchases(projectId);
  const suppliers = useSuppliers();
  const { data: accounts } = useActivePaymentAccounts();

  const [addOpen, setAddOpen] = useState(false);
  const [buyOpen, setBuyOpen] = useState(false);
  const [useOpen, setUseOpen] = useState<Material | null>(null);
  const [saving, setSaving] = useState(false);

  const [mat, setMat] = useState({ name: "", unit: "bag", min_qty: "" });
  const [buy, setBuy] = useState({
    material_id: NONE,
    supplier_id: NONE,
    description: "",
    quantity: "",
    unit_price: "",
    amount_paid: "",
    method: "cash" as PaymentMethod,
    account: NONE,
    date: todayIso(),
    note: "",
  });
  const [use, setUse] = useState({ quantity: "", date: todayIso(), note: "" });

  const livePurchases = (purchases.data ?? []).filter((p) => !p.voided_at);
  const liveUsage = (usage.data ?? []).filter((u) => !u.voided_at);

  const rows = (materials.data ?? []).map((m) => {
    const bought = livePurchases.filter((p) => p.material_id === m.id).reduce((s, p) => s + Number(p.quantity), 0);
    const used = liveUsage.filter((u) => u.material_id === m.id).reduce((s, u) => s + Number(u.quantity), 0);
    const cost = livePurchases.filter((p) => p.material_id === m.id).reduce((s, p) => s + Number(p.amount), 0);
    return { m, bought, used, remaining: bought - used, cost };
  });

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["construction-materials", projectId] }),
      qc.invalidateQueries({ queryKey: ["construction-usage", projectId] }),
      qc.invalidateQueries({ queryKey: ["construction-purchases", projectId] }),
      qc.invalidateQueries({ queryKey: ["construction-purchases", "all"] }),
      qc.invalidateQueries({ queryKey: ["construction-materials-all"] }),
      qc.invalidateQueries({ queryKey: ["construction-usage-all"] }),
    ]);
  };

  async function saveMaterial() {
    if (!business || !mat.name.trim()) return;
    setSaving(true);
    const { error } = await supabase.from("construction_materials").insert({
      business_id: business.id,
      project_id: projectId,
      name: mat.name.trim(),
      unit: mat.unit,
      min_qty: Number(mat.min_qty || 0),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    setMat({ name: "", unit: "bag", min_qty: "" });
    setAddOpen(false);
    await refresh();
  }

  async function savePurchase() {
    setSaving(true);
    const { error } = await supabase.rpc("record_construction_purchase", {
      p_project_id: projectId,
      p_description: buy.description || t("construction.materials.materialsBought"),
      p_quantity: Number(buy.quantity || 0),
      p_unit_price: Number(buy.unit_price || 0),
      p_material_id: buy.material_id === NONE ? undefined : buy.material_id,
      p_supplier_id: buy.supplier_id === NONE ? undefined : buy.supplier_id,
      p_amount_paid: Number(buy.amount_paid || 0),
      p_method: buy.method,
      p_payment_account_id: buy.account === NONE ? undefined : buy.account,
      p_purchase_date: buy.date,
      p_note: buy.note || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("construction.materials.purchaseSaved"));
    setBuy({ ...buy, description: "", quantity: "", unit_price: "", amount_paid: "", note: "" });
    setBuyOpen(false);
    await refresh();
  }

  async function saveUsage() {
    if (!business || !useOpen) return;
    setSaving(true);
    const { error } = await supabase.from("construction_material_usage").insert({
      business_id: business.id,
      project_id: projectId,
      material_id: useOpen.id,
      quantity: Number(use.quantity || 0),
      used_on: use.date,
      note: use.note || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    setUse({ quantity: "", date: todayIso(), note: "" });
    setUseOpen(null);
    await refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setAddOpen(true)} variant="outline">
          <Plus className="mr-2 h-4 w-4" />
          {t("construction.materials.addMaterial")}
        </Button>
        {canManage && (
          <Button onClick={() => setBuyOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            {t("construction.materials.newPurchase")}
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.materials.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.materials.empty")}</p>
          ) : (
            rows.map((r) => (
              <div key={r.m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
                <div className="min-w-0">
                  <div className="font-medium">{r.m.name}</div>
                  <div className="text-sm text-muted-foreground">
                    {t("construction.materials.line", {
                      purchased: formatNumber(r.bought, 2),
                      used: formatNumber(r.used, 2),
                      remaining: formatNumber(r.remaining, 2),
                      unit: r.m.unit,
                    })}
                  </div>
                  <div className="text-xs text-muted-foreground">{formatCurrency(r.cost, currency)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {Number(r.m.min_qty) > 0 && r.remaining <= Number(r.m.min_qty) && (
                    <Badge variant="destructive">{t("construction.materials.lowStock")}</Badge>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setUseOpen(r.m)}>
                    {t("construction.materials.recordUsage")}
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.materials.purchases")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(purchases.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.materials.noPurchases")}</p>
          ) : (
            (purchases.data ?? []).map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
                <div className={p.voided_at ? "min-w-0 line-through opacity-60" : "min-w-0"}>
                  <div className="font-medium">{p.description}</div>
                  <div className="text-sm text-muted-foreground">
                    {p.purchase_date} · {p.supplier_name ?? t("construction.suppliers.unknown")} ·{" "}
                    {formatNumber(Number(p.quantity), 2)} {p.unit ?? ""} × {formatCurrency(Number(p.unit_price), currency)}
                  </div>
                  {p.voided_at && <CorrectedBadge reason={p.voided_reason} />}
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="font-semibold">{formatCurrency(Number(p.amount), currency)}</div>
                    {Number(p.amount) - Number(p.amount_paid) > 0 && !p.voided_at && (
                      <div className="text-xs text-muted-foreground">
                        {t("construction.owedShort", { amount: formatCurrency(Number(p.amount) - Number(p.amount_paid), currency) })}
                      </div>
                    )}
                  </div>
                  {!p.voided_at && canManage && (
                    <CorrectButton kind="construction_purchase" id={p.id} onDone={refresh} />
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* new material */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("construction.materials.addMaterial")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("construction.materials.materialName")}</Label>
              <Input value={mat.name} onChange={(e) => setMat({ ...mat, name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.materials.unit")}</Label>
              <Select value={mat.unit} onValueChange={(v) => setMat({ ...mat, unit: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MATERIAL_UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {t(`construction.units.${u}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("construction.materials.minQty")}</Label>
              <Input inputMode="decimal" value={mat.min_qty} onChange={(e) => setMat({ ...mat, min_qty: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveMaterial} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* purchase */}
      <Dialog open={buyOpen} onOpenChange={setBuyOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("construction.materials.newPurchase")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("construction.materials.material")}</Label>
              <Select value={buy.material_id} onValueChange={(v) => setBuy({ ...buy, material_id: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("construction.materials.noMaterial")}</SelectItem>
                  {(materials.data ?? []).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("construction.materials.description")}</Label>
              <Input value={buy.description} onChange={(e) => setBuy({ ...buy, description: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.suppliers.supplier")}</Label>
              <Select value={buy.supplier_id} onValueChange={(v) => setBuy({ ...buy, supplier_id: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("construction.suppliers.none")}</SelectItem>
                  {(suppliers.data ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("construction.materials.quantity")}</Label>
                <Input inputMode="decimal" value={buy.quantity} onChange={(e) => setBuy({ ...buy, quantity: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>{t("construction.materials.unitPrice")}</Label>
                <Input inputMode="decimal" value={buy.unit_price} onChange={(e) => setBuy({ ...buy, unit_price: e.target.value })} />
              </div>
            </div>
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              {t("construction.materials.total")}:{" "}
              <span className="font-semibold">
                {formatCurrency(Number(buy.quantity || 0) * Number(buy.unit_price || 0), currency)}
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("construction.materials.paidNow")}</Label>
                <Input inputMode="decimal" value={buy.amount_paid} onChange={(e) => setBuy({ ...buy, amount_paid: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>{t("payment.method")}</Label>
                <Select value={buy.method} onValueChange={(v) => setBuy({ ...buy, method: v as PaymentMethod })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIRECT_PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {t(`payment.${m}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("accounts.title")}</Label>
                <Select value={buy.account} onValueChange={(v) => setBuy({ ...buy, account: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("construction.noAccount")}</SelectItem>
                    {(accounts ?? []).map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("construction.date")}</Label>
                <Input type="date" value={buy.date} onChange={(e) => setBuy({ ...buy, date: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>{t("construction.note")}</Label>
              <Textarea rows={2} value={buy.note} onChange={(e) => setBuy({ ...buy, note: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={savePurchase} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* usage */}
      <Dialog open={!!useOpen} onOpenChange={(v) => !v && setUseOpen(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t("construction.materials.recordUsage")} — {useOpen?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("construction.materials.quantityUsed")}</Label>
              <Input inputMode="decimal" value={use.quantity} onChange={(e) => setUse({ ...use, quantity: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.date")}</Label>
              <Input type="date" value={use.date} onChange={(e) => setUse({ ...use, date: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.note")}</Label>
              <Textarea rows={2} value={use.note} onChange={(e) => setUse({ ...use, note: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveUsage} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ----------------------------------------------------------------- workers */

function WorkersTab({ projectId, currency, canManage }: { projectId: string; currency: string; canManage: boolean }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const qc = useQueryClient();
  const workers = useWorkers(projectId);
  const [date, setDate] = useState(todayIso());
  const attendance = useAttendance(projectId, date);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [w, setW] = useState({ full_name: "", job_role: "", daily_rate: "", phone: "" });

  const byWorker = useMemo(() => {
    const map: Record<string, Attendance | undefined> = {};
    for (const a of attendance.data ?? []) map[a.worker_id] = a;
    return map;
  }, [attendance.data]);

  const present = (attendance.data ?? []).filter((a) => a.status === "present" || a.status === "late").length;
  const hours = (attendance.data ?? []).reduce((s, a) => s + Number(a.hours_worked), 0);
  const cost = (attendance.data ?? []).reduce((s, a) => s + Number(a.labor_cost), 0);

  async function addWorker() {
    if (!business || !w.full_name.trim()) return;
    setSaving(true);
    const { error } = await supabase.from("construction_workers").insert({
      business_id: business.id,
      project_id: projectId,
      full_name: w.full_name.trim(),
      job_role: w.job_role || null,
      daily_rate: Number(w.daily_rate || 0),
      phone: w.phone || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    setW({ full_name: "", job_role: "", daily_rate: "", phone: "" });
    setAddOpen(false);
    await qc.invalidateQueries({ queryKey: ["construction-workers", projectId] });
  }

  async function mark(workerId: string, patch: { status?: string; arrival?: string; departure?: string }) {
    const cur = byWorker[workerId];
    const { error } = await supabase.rpc("record_construction_attendance", {
      p_worker_id: workerId,
      p_work_date: date,
      p_arrival: patch.arrival ?? cur?.arrival_time ?? undefined,
      p_departure: patch.departure ?? cur?.departure_time ?? undefined,
      p_status: (patch.status ?? cur?.status ?? "present") as "present" | "late" | "absent" | "leave",
    });
    if (error) return toast.error(error.message);
    await qc.invalidateQueries({ queryKey: ["construction-attendance", projectId] });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label>{t("construction.date")}</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </div>
        {canManage && (
          <Button onClick={() => setAddOpen(true)} variant="outline">
            <Plus className="mr-2 h-4 w-4" />
            {t("construction.workers.addWorker")}
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t("construction.workers.present")} value={`${present}/${(workers.data ?? []).length}`} />
        <Stat label={t("construction.workers.totalHours")} value={formatNumber(hours, 1)} />
        <Stat label={t("construction.workers.laborCost")} value={formatCurrency(cost, currency)} />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.workers.attendance")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(workers.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.workers.empty")}</p>
          ) : (
            (workers.data ?? []).map((worker) => {
              const a = byWorker[worker.id];
              return (
                <div key={worker.id} className="space-y-3 rounded-md border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-medium">{worker.full_name}</div>
                      <div className="text-sm text-muted-foreground">
                        {[worker.job_role, formatCurrency(Number(worker.daily_rate), currency)].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    {a && (
                      <div className="text-sm text-muted-foreground">
                        {formatNumber(Number(a.hours_worked), 1)} h · {formatCurrency(Number(a.labor_cost), currency)}
                      </div>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-2">
                      <Label>{t("construction.workers.status")}</Label>
                      <Select value={a?.status ?? "present"} onValueChange={(v) => void mark(worker.id, { status: v })}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {["present", "late", "absent", "leave"].map((s) => (
                            <SelectItem key={s} value={s}>
                              {t(`attendance.${s}`, { defaultValue: s })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>{t("construction.workers.arrival")}</Label>
                      <Input
                        type="time"
                        defaultValue={a?.arrival_time?.slice(0, 5) ?? ""}
                        onBlur={(e) => e.target.value && void mark(worker.id, { arrival: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("construction.workers.departure")}</Label>
                      <Input
                        type="time"
                        defaultValue={a?.departure_time?.slice(0, 5) ?? ""}
                        onBlur={(e) => e.target.value && void mark(worker.id, { departure: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("construction.workers.addWorker")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("construction.workers.fullName")}</Label>
              <Input value={w.full_name} onChange={(e) => setW({ ...w, full_name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.workers.role")}</Label>
              <Input value={w.job_role} onChange={(e) => setW({ ...w, job_role: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.workers.dailyRate")}</Label>
              <Input inputMode="decimal" value={w.daily_rate} onChange={(e) => setW({ ...w, daily_rate: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.workers.phone")}</Label>
              <Input value={w.phone} onChange={(e) => setW({ ...w, phone: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={addWorker} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ---------------------------------------------------------------- expenses */

function ExpensesTab({ projectId, currency }: { projectId: string; currency: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const expenses = useProjectExpenses(projectId);
  const { data: accounts } = useActivePaymentAccounts();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({
    category: "materials",
    description: "",
    amount: "",
    date: todayIso(),
    method: "cash" as PaymentMethod,
    account: NONE,
    payee: "",
    note: "",
  });

  const live = (expenses.data ?? []).filter((e) => !e.voided_at);
  const byCategory = live.reduce<Record<string, number>>((acc, e) => {
    acc[e.category] = (acc[e.category] ?? 0) + Number(e.amount);
    return acc;
  }, {});

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["construction-expenses", projectId] }),
      qc.invalidateQueries({ queryKey: ["construction-expenses", "all"] }),
    ]);
  };

  async function save() {
    setSaving(true);
    const { error } = await supabase.rpc("record_construction_expense", {
      p_project_id: projectId,
      p_description: f.description,
      p_amount: Number(f.amount || 0),
      p_category: f.category,
      p_method: f.method,
      p_payment_account_id: f.account === NONE ? undefined : f.account,
      p_spent_on: f.date,
      p_payee: f.payee || undefined,
      p_note: f.note || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("construction.expenses.saved"));
    setF({ ...f, description: "", amount: "", payee: "", note: "" });
    setOpen(false);
    await refresh();
  }

  return (
    <div className="space-y-6">
      <Button onClick={() => setOpen(true)}>
        <Plus className="mr-2 h-4 w-4" />
        {t("construction.expenses.add")}
      </Button>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.expenses.byCategory")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {Object.keys(byCategory).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.expenses.empty")}</p>
          ) : (
            Object.entries(byCategory).map(([c, amount]) => (
              <div key={c} className="flex justify-between border-b pb-2 text-sm last:border-0 last:pb-0">
                <span>{t(`construction.expenseCategories.${c}`, { defaultValue: c })}</span>
                <span className="font-semibold">{formatCurrency(amount, currency)}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.expenses.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(expenses.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.expenses.empty")}</p>
          ) : (
            (expenses.data ?? []).map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
                <div className={e.voided_at ? "min-w-0 line-through opacity-60" : "min-w-0"}>
                  <div className="font-medium">{e.description}</div>
                  <div className="text-sm text-muted-foreground">
                    {e.spent_on} · {t(`construction.expenseCategories.${e.category}`, { defaultValue: e.category })} ·{" "}
                    {t(`payment.${e.method}`)}
                    {e.payee ? ` · ${e.payee}` : ""}
                  </div>
                  {e.voided_at && <CorrectedBadge reason={e.voided_reason} />}
                </div>
                <div className="flex items-center gap-3">
                  <div className="font-semibold">{formatCurrency(Number(e.amount), currency)}</div>
                  {!e.voided_at && <CorrectButton kind="construction_expense" id={e.id} onDone={refresh} />}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("construction.expenses.add")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("construction.expenses.category")}</Label>
              <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {t(`construction.expenseCategories.${c}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("construction.expenses.description")}</Label>
              <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("construction.expenses.amount")}</Label>
                <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>{t("construction.date")}</Label>
                <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>{t("payment.method")}</Label>
                <Select value={f.method} onValueChange={(v) => setF({ ...f, method: v as PaymentMethod })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIRECT_PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {t(`payment.${m}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("accounts.title")}</Label>
                <Select value={f.account} onValueChange={(v) => setF({ ...f, account: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("construction.noAccount")}</SelectItem>
                    {(accounts ?? []).map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>{t("construction.expenses.payee")}</Label>
              <Input value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.note")}</Label>
              <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={save} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ---------------------------------------------------------------- activity */

function ActivityTab({ projectId, currency }: { projectId: string; currency: string }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const qc = useQueryClient();
  const activities = useActivities(projectId);
  const [date, setDate] = useState(todayIso());
  const attendance = useAttendance(projectId, date);
  const usage = useMaterialUsage(projectId);
  const materials = useMaterials(projectId);
  const expenses = useProjectExpenses(projectId);
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({ work_done: "", problems: "", note: "" });

  const present = (attendance.data ?? []).filter((a) => a.status === "present" || a.status === "late").length;
  const dayUsage = (usage.data ?? []).filter((u) => !u.voided_at && u.used_on === date);
  const dayExpenses = (expenses.data ?? []).filter((e) => !e.voided_at && e.spent_on === date);
  const daySpend = dayExpenses.reduce((s, e) => s + Number(e.amount), 0);
  const materialName = (id: string) => (materials.data ?? []).find((m) => m.id === id)?.name ?? "";

  async function save() {
    if (!business || !f.work_done.trim()) return;
    setSaving(true);
    const { error } = await supabase.from("construction_activity").upsert(
      {
        business_id: business.id,
        project_id: projectId,
        activity_date: date,
        work_done: f.work_done.trim(),
        problems: f.problems || null,
        note: f.note || null,
      },
      { onConflict: "project_id,activity_date" },
    );
    setSaving(false);
    if (error) return toast.error(error.message);
    setF({ work_done: "", problems: "", note: "" });
    toast.success(t("construction.activity.saved"));
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["construction-activity", projectId] }),
      qc.invalidateQueries({ queryKey: ["construction-activity-all"] }),
    ]);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.activity.add")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>{t("construction.date")}</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
          </div>
          <div className="rounded-md border bg-muted/40 p-4 text-sm leading-relaxed">
            <div className="mb-1 font-medium">{t("construction.activity.summary")}</div>
            <div>{t("construction.activity.workersPresent", { count: present })}</div>
            <div>
              {dayUsage.length === 0
                ? t("construction.activity.noMaterials")
                : dayUsage.map((u) => `${materialName(u.material_id)} ${formatNumber(Number(u.quantity), 2)}`).join(", ")}
            </div>
            <div>{t("construction.activity.spent", { amount: formatCurrency(daySpend, currency) })}</div>
          </div>
          <div className="space-y-2">
            <Label>{t("construction.activity.workDone")}</Label>
            <Textarea rows={3} value={f.work_done} onChange={(e) => setF({ ...f, work_done: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label>{t("construction.activity.problems")}</Label>
            <Textarea rows={2} value={f.problems} onChange={(e) => setF({ ...f, problems: e.target.value })} />
          </div>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("common.save")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.activity.history")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(activities.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.activity.empty")}</p>
          ) : (
            (activities.data ?? []).map((a) => (
              <div key={a.id} className="rounded-md border p-4">
                <div className="text-sm font-medium">{a.activity_date}</div>
                <div className="mt-1 text-sm">{a.work_done}</div>
                {a.problems && <div className="mt-1 text-sm text-destructive">{a.problems}</div>}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- evidence */

function EvidenceTab({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const qc = useQueryClient();
  const evidence = useEvidence(projectId);
  const stages = useStages(projectId);
  const [busy, setBusy] = useState(false);
  const [caption, setCaption] = useState("");
  const [kind, setKind] = useState("photo");
  const [stageId, setStageId] = useState(NONE);

  async function upload(file: File) {
    if (!business) return;
    setBusy(true);
    const path = `${business.id}/${projectId}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, "_")}`;
    const { error: upErr } = await supabase.storage.from("construction-evidence").upload(path, file);
    if (upErr) {
      setBusy(false);
      return toast.error(upErr.message);
    }
    const { error } = await supabase.from("construction_evidence").insert({
      business_id: business.id,
      project_id: projectId,
      stage_id: stageId === NONE ? null : stageId,
      kind,
      file_url: path,
      caption: caption || null,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    setCaption("");
    toast.success(t("construction.evidence.uploaded"));
    await qc.invalidateQueries({ queryKey: ["construction-evidence", projectId] });
  }

  async function open(path: string) {
    const url = await evidenceUrl(path);
    if (url) window.open(url, "_blank", "noopener");
    else toast.error(t("construction.evidence.cannotOpen"));
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.evidence.add")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t("construction.evidence.kind")}</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["photo", "receipt", "document"].map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`construction.evidence.kinds.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("construction.evidence.stage")}</Label>
              <Select value={stageId} onValueChange={setStageId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("construction.evidence.wholeProject")}</SelectItem>
                  {(stages.data ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t("construction.evidence.caption")}</Label>
            <Input value={caption} onChange={(e) => setCaption(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="evidence-file">{t("construction.evidence.upload")}</Label>
            <Input
              id="evidence-file"
              type="file"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = "";
              }}
            />
            {busy && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Upload className="h-3 w-3" /> {t("common.saving")}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.evidence.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(evidence.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.evidence.empty")}</p>
          ) : (
            (evidence.data ?? []).map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
                <div className="min-w-0">
                  <div className="font-medium">{e.caption ?? t(`construction.evidence.kinds.${e.kind}`, { defaultValue: e.kind })}</div>
                  <div className="text-sm text-muted-foreground">
                    {e.taken_on} · {t(`construction.evidence.kinds.${e.kind}`, { defaultValue: e.kind })}
                  </div>
                </div>
                {e.file_url && (
                  <Button size="sm" variant="outline" onClick={() => void open(e.file_url!)}>
                    {t("construction.evidence.open")}
                  </Button>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ report */

function ReportTab({ projectId, currency }: { projectId: string; currency: string }) {
  const { t } = useTranslation();
  const [report, setReport] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function generate() {
    setBusy(true);
    const { data, error } = await supabase.rpc("construction_project_report", { p_project_id: projectId });
    setBusy(false);
    if (error) return toast.error(error.message);
    setReport(data);
  }

  if (!report) {
    return (
      <Card>
        <CardContent className="space-y-4 p-6">
          <p className="text-sm text-muted-foreground">{t("construction.report.hint")}</p>
          <Button onClick={generate} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("construction.report.generate")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const p = report.project;
  const f = report.finance;
  const status: ProjectStatus = p.status;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button variant="outline" onClick={() => window.print()}>
          <Printer className="mr-2 h-4 w-4" />
          {t("construction.report.print")}
        </Button>
        <Button variant="ghost" onClick={generate} disabled={busy}>
          {t("construction.report.refresh")}
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.report.projectInfo")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <Row label={t("construction.form.name")} value={p.name} />
          <Row label={t("construction.form.beneficiary")} value={p.beneficiary} />
          <Row label={t("construction.form.location")} value={p.location} />
          <Row label={t("construction.form.responsible")} value={p.responsible_name} />
          <Row label={t("construction.form.startDate")} value={p.start_date} />
          <Row label={t("construction.form.endDate")} value={p.expected_end_date} />
          <Row label={t("construction.form.status")} value={t(`construction.status.${status}`)} />
          <Row label={t("construction.progress")} value={`${report.progress}%`} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.report.financial")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <Row label={t("construction.budget")} value={formatCurrency(Number(f.budget), currency)} />
          <Row label={t("construction.spent")} value={formatCurrency(Number(f.spent), currency)} />
          <Row label={t("construction.remaining")} value={formatCurrency(Number(f.remaining), currency)} />
          <Row label={t("construction.report.utilisationLabel")} value={f.utilisation === null ? "—" : `${f.utilisation}%`} />
          <Row label={t("construction.workers.laborCost")} value={formatCurrency(Number(f.labor_cost), currency)} />
          <Row label={t("construction.report.owedSuppliers")} value={formatCurrency(Number(f.owed_to_suppliers), currency)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.tabs.progress")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(report.stages ?? []).map((s: any) => (
            <div key={s.id} className="flex justify-between border-b pb-2 last:border-0 last:pb-0">
              <span>{s.name}</span>
              <span className="text-muted-foreground">{Number(s.progress_pct)}%</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.tabs.materials")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(report.materials ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("construction.materials.empty")}</p>
          ) : (
            (report.materials ?? []).map((m: any) => (
              <div key={m.id} className="flex flex-wrap justify-between gap-2 border-b pb-2 last:border-0 last:pb-0">
                <span>{m.name}</span>
                <span className="text-muted-foreground">
                  {t("construction.materials.line", {
                    purchased: formatNumber(Number(m.purchased), 2),
                    used: formatNumber(Number(m.used), 2),
                    remaining: formatNumber(Number(m.purchased) - Number(m.used), 2),
                    unit: m.unit,
                  })}{" "}
                  · {formatCurrency(Number(m.cost), currency)}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.tabs.workers")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(report.workers ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("construction.workers.empty")}</p>
          ) : (
            (report.workers ?? []).map((w: any) => (
              <div key={w.id} className="flex flex-wrap justify-between gap-2 border-b pb-2 last:border-0 last:pb-0">
                <span>{w.full_name}</span>
                <span className="text-muted-foreground">
                  {t("construction.report.workerLine", {
                    days: w.days,
                    hours: formatNumber(Number(w.hours), 1),
                    cost: formatCurrency(Number(w.cost), currency),
                  })}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.report.suppliers")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(report.suppliers ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("construction.suppliers.empty")}</p>
          ) : (
            (report.suppliers ?? []).map((s: any, i: number) => (
              <div key={i} className="flex flex-wrap justify-between gap-2 border-b pb-2 last:border-0 last:pb-0">
                <span>{s.name}</span>
                <span className="text-muted-foreground">
                  {formatCurrency(Number(s.purchases), currency)} · {t("construction.suppliers.paid")}{" "}
                  {formatCurrency(Number(s.paid), currency)} · {t("construction.suppliers.outstanding")}{" "}
                  {formatCurrency(Number(s.outstanding), currency)}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{value || "—"}</div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 p-5">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="text-2xl font-bold leading-tight">{value}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}
