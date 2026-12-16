import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Loader2, Plus, Printer } from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency } from "@/lib/format";
import { DIRECT_PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { CorrectButton, CorrectedBadge } from "@/components/correct-transaction";
import {
  SUPPLIER_CATEGORIES,
  todayIso,
  useProjects,
  usePurchases,
  useSupplierPayments,
  useSuppliers,
  type Purchase,
  type Supplier,
} from "@/hooks/useConstruction";

export const Route = createFileRoute("/_authenticated/construction-suppliers")({
  head: () => ({
    meta: [
      { title: "Construction suppliers — Elshadai" },
      { name: "description", content: "Who supplied what, how much was paid and how much is still owed on every project." },
      { property: "og:title", content: "Construction suppliers — Elshadai" },
      { property: "og:description", content: "Supplier purchases, payments and outstanding balances." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ConstructionSuppliers,
});

const NONE = "__none__";

function ConstructionSuppliers() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const suppliers = useSuppliers();
  const purchases = usePurchases();
  const projects = useProjects();
  const payments = useSupplierPayments();
  const { data: accounts } = useActivePaymentAccounts();

  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<Supplier | null>(null);
  const [payFor, setPayFor] = useState<Purchase | null>(null);
  const [s, setS] = useState({ name: "", contact_person: "", phone: "", address: "", category: "cement", note: "" });
  const [pay, setPay] = useState({ amount: "", method: "cash" as PaymentMethod, account: NONE, date: todayIso(), note: "" });

  const live = (purchases.data ?? []).filter((p) => !p.voided_at);
  const projectName = (id: string) => (projects.data ?? []).find((p) => p.id === id)?.name ?? "";

  const totals = useMemo(() => {
    const map: Record<string, { purchases: number; paid: number; outstanding: number; count: number; projects: Set<string> }> = {};
    for (const p of live) {
      const key = p.supplier_id ?? "unknown";
      map[key] ??= { purchases: 0, paid: 0, outstanding: 0, count: 0, projects: new Set() };
      map[key].purchases += Number(p.amount);
      map[key].paid += Number(p.amount_paid);
      map[key].outstanding += Math.max(0, Number(p.amount) - Number(p.amount_paid));
      map[key].count += 1;
      map[key].projects.add(p.project_id);
    }
    return map;
  }, [live]);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["construction-suppliers"] }),
      qc.invalidateQueries({ queryKey: ["construction-purchases", "all"] }),
      qc.invalidateQueries({ queryKey: ["construction-supplier-payments", "all"] }),
    ]);
  };

  async function saveSupplier() {
    if (!business || !s.name.trim()) return;
    setSaving(true);
    const { error } = await supabase.from("construction_suppliers").insert({
      business_id: business.id,
      name: s.name.trim(),
      contact_person: s.contact_person || null,
      phone: s.phone || null,
      address: s.address || null,
      category: s.category,
      note: s.note || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    setS({ name: "", contact_person: "", phone: "", address: "", category: "cement", note: "" });
    setAddOpen(false);
    await refresh();
  }

  async function savePayment() {
    if (!payFor) return;
    setSaving(true);
    const { error } = await supabase.rpc("record_construction_supplier_payment", {
      p_purchase_id: payFor.id,
      p_amount: Number(pay.amount || 0),
      p_method: pay.method,
      p_payment_account_id: pay.account === NONE ? undefined : pay.account,
      p_paid_on: pay.date,
      p_note: pay.note || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("construction.suppliers.paymentSaved"));
    setPay({ amount: "", method: "cash", account: NONE, date: todayIso(), note: "" });
    setPayFor(null);
    await refresh();
  }

  const detailPurchases = detail ? live.filter((p) => p.supplier_id === detail.id) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-2 mb-1">
            <Link to="/construction">
              <ArrowLeft className="mr-2 h-4 w-4" />
              {t("construction.title")}
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">{t("construction.suppliers.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("construction.suppliers.subtitle")}</p>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          {t("construction.suppliers.add")}
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("construction.suppliers.list")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(suppliers.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.suppliers.empty")}</p>
          ) : (
            (suppliers.data ?? []).map((sup) => {
              const tot = totals[sup.id];
              return (
                <button
                  key={sup.id}
                  type="button"
                  onClick={() => setDetail(sup)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 rounded-md border p-4 text-left hover:bg-muted/50"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{sup.name}</div>
                    <div className="text-sm text-muted-foreground">
                      {[sup.category ? t(`construction.supplierCategories.${sup.category}`, { defaultValue: sup.category }) : null, sup.phone]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="text-right text-sm">
                    <div>{formatCurrency(tot?.purchases ?? 0, currency)}</div>
                    {(tot?.outstanding ?? 0) > 0 && (
                      <div className="text-xs text-destructive">
                        {t("construction.suppliers.outstanding")} {formatCurrency(tot!.outstanding, currency)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* new supplier */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("construction.suppliers.add")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("construction.suppliers.name")}</Label>
              <Input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.suppliers.contact")}</Label>
              <Input value={s.contact_person} onChange={(e) => setS({ ...s, contact_person: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.suppliers.phone")}</Label>
              <Input value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.suppliers.address")}</Label>
              <Input value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("construction.suppliers.category")}</Label>
              <Select value={s.category} onValueChange={(v) => setS({ ...s, category: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUPPLIER_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {t(`construction.supplierCategories.${c}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("construction.note")}</Label>
              <Textarea rows={2} value={s.note} onChange={(e) => setS({ ...s, note: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveSupplier} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* supplier report */}
      <Dialog open={!!detail} onOpenChange={(v) => !v && setDetail(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detail?.name}</DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-4">
              <div className="text-sm text-muted-foreground">
                {[detail.contact_person, detail.phone, detail.address].filter(Boolean).join(" · ")}
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Mini label={t("construction.suppliers.purchases")} value={formatCurrency(totals[detail.id]?.purchases ?? 0, currency)} />
                <Mini label={t("construction.suppliers.paid")} value={formatCurrency(totals[detail.id]?.paid ?? 0, currency)} />
                <Mini label={t("construction.suppliers.outstanding")} value={formatCurrency(totals[detail.id]?.outstanding ?? 0, currency)} />
              </div>

              <div className="space-y-3">
                {detailPurchases.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("construction.suppliers.noTransactions")}</p>
                ) : (
                  detailPurchases.map((p) => {
                    const owed = Number(p.amount) - Number(p.amount_paid);
                    const state = owed <= 0 ? "paid" : Number(p.amount_paid) > 0 ? "partial" : "unpaid";
                    return (
                      <div key={p.id} className="space-y-2 rounded-md border p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium">{p.description}</div>
                            <div className="text-sm text-muted-foreground">
                              {p.purchase_date} · {projectName(p.project_id)}
                            </div>
                          </div>
                          <Badge variant={state === "paid" ? "secondary" : state === "partial" ? "outline" : "destructive"}>
                            {t(`construction.suppliers.state.${state}`)}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span>
                            {formatCurrency(Number(p.amount), currency)} · {t("construction.suppliers.paid")}{" "}
                            {formatCurrency(Number(p.amount_paid), currency)}
                          </span>
                          {owed > 0 && (
                            <Button size="sm" onClick={() => setPayFor(p)}>
                              {t("construction.suppliers.payNow")}
                            </Button>
                          )}
                        </div>
                        {(payments.data ?? [])
                          .filter((x) => x.purchase_id === p.id)
                          .map((x) => (
                            <div key={x.id} className="flex items-center justify-between gap-2 border-t pt-2 text-xs">
                              <span className={x.voided_at ? "line-through opacity-60" : ""}>
                                {x.paid_on} · {t(`payment.${x.method}`)} · {formatCurrency(Number(x.amount), currency)}
                              </span>
                              {x.voided_at ? (
                                <CorrectedBadge reason={x.voided_reason} />
                              ) : (
                                <CorrectButton kind="construction_supplier_payment" id={x.id} onDone={refresh} />
                              )}
                            </div>
                          ))}
                      </div>
                    );
                  })
                )}
              </div>

              <Button variant="outline" onClick={() => window.print()} className="print:hidden">
                <Printer className="mr-2 h-4 w-4" />
                {t("construction.report.print")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* payment */}
      <Dialog open={!!payFor} onOpenChange={(v) => !v && setPayFor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("construction.suppliers.payment")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="text-sm text-muted-foreground">
              {payFor?.description} ·{" "}
              {formatCurrency(Number(payFor?.amount ?? 0) - Number(payFor?.amount_paid ?? 0), currency)}
            </div>
            <div className="space-y-2">
              <Label>{t("construction.suppliers.amount")}</Label>
              <Input inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>{t("payment.method")}</Label>
              <Select value={pay.method} onValueChange={(v) => setPay({ ...pay, method: v as PaymentMethod })}>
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
              <Select value={pay.account} onValueChange={(v) => setPay({ ...pay, account: v })}>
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
              <Input type="date" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={savePayment} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}
