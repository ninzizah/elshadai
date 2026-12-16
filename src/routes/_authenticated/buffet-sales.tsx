import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { useBuffetItems, useBuffetPlateItems, useBuffetSales, useOpenBuffetSessions, type BuffetSale } from "@/hooks/useBuffet";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { BuffetItem } from "@/lib/buffet";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/format";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { Minus, Pencil, Plus, Salad } from "lucide-react";

export const Route = createFileRoute("/_authenticated/buffet-sales")({
  head: () => ({
    meta: [
      { title: "Buffet sales — Elshadai" },
      { name: "description", content: "Fast self-service buffet till: tick the foods the customer took, enter the amount paid and record the plate in one tap." },
      { property: "og:title", content: "Buffet sales — Elshadai" },
      { property: "og:description", content: "Record buffet plates, payments and food selections in seconds." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BuffetSalesPage,
});

const NONE = "__none__";

function BuffetSalesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const { data: accounts } = useActivePaymentAccounts();
  const currency = business?.currency ?? "RWF";

  const sessions = useOpenBuffetSessions();
  const [sessionId, setSessionId] = useState<string | null>(null);
  useEffect(() => {
    const list = sessions.data ?? [];
    if (!sessionId && list.length > 0) setSessionId(list[0]!.id);
    if (sessionId && !list.some((s) => s.id === sessionId)) setSessionId(list[0]?.id ?? null);
  }, [sessions.data, sessionId]);

  const session = (sessions.data ?? []).find((s) => s.id === sessionId) ?? null;
  const items = useBuffetItems(sessionId);
  const sales = useBuffetSales(sessionId);
  const plateItems = useBuffetPlateItems(sessionId);
  const [editing, setEditing] = useState<BuffetSale | null>(null);

  const customers = useQuery({
    queryKey: ["customers-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("id, name").order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });

  const [picked, setPicked] = useState<Record<string, number>>({});
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [accountId, setAccountId] = useState<string>(NONE);
  const [customerId, setCustomerId] = useState<string>(NONE);
  const [reference, setReference] = useState("");

  useEffect(() => {
    setPicked({});
    setAmount("");
    setReference("");
  }, [sessionId]);

  const dishes = items.data ?? [];
  const selectedCount = Object.keys(picked).length;

  function toggle(id: string, countable: boolean) {
    setPicked((prev) => {
      const next = { ...prev };
      if (next[id] !== undefined) delete next[id];
      else next[id] = countable ? 1 : 1;
      return next;
    });
  }
  function bump(id: string, delta: number) {
    setPicked((prev) => {
      const cur = prev[id] ?? 0;
      const val = cur + delta;
      const next = { ...prev };
      if (val <= 0) delete next[id];
      else next[id] = val;
      return next;
    });
  }

  const todayTotal = useMemo(() => (sales.data ?? []).reduce((s, x) => s + Number(x.total), 0), [sales.data]);
  const plates = (sales.data ?? []).length;
  const average = plates > 0 ? todayTotal / plates : 0;

  const record = useMutation({
    mutationFn: async () => {
      if (!sessionId) throw new Error(t("buffet.noOpenSession"));
      if (selectedCount === 0) throw new Error(t("buffetSales.selectFood"));
      const value = Number(amount);
      if (!Number.isFinite(value) || value < 0) throw new Error(t("buffetSales.amountRequired"));
      if (method === "credit" && customerId === NONE) throw new Error(t("beverageSales.creditNeedsCustomer"));
      const { error } = await supabase.rpc("record_buffet_plate", {
        p_session_id: sessionId,
        p_selections: Object.entries(picked).map(([id, qty]) => ({ session_item_id: id, quantity: qty })),
        p_amount: value,
        p_payment_method: method,
        p_payment_account_id: accountId === NONE ? undefined : accountId,
        p_customer_id: customerId === NONE ? undefined : customerId,
        p_note: reference.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["buffet-sales", sessionId] });
      qc.invalidateQueries({ queryKey: ["buffet-plate-items", sessionId] });
      qc.invalidateQueries({ queryKey: ["bev-sales-today-dashboard"] });
      qc.invalidateQueries({ queryKey: ["dashboard-debts"] });
      toast.success(t("buffetSales.recorded"));
      setPicked({});
      setAmount("");
      setReference("");
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  const quickAmounts = useMemo(() => {
    const base = Number(session?.price_per_plate ?? 0);
    if (!base) return [] as number[];
    return [base, base * 1.5, base * 2].map((v) => Math.round(v));
  }, [session?.price_per_plate]);

  return (
    <div className="space-y-6 pb-48">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Salad className="h-6 w-6 text-primary" /> {t("buffetSales.title")}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("buffetSales.subtitle")}</p>
      </div>

      {(sessions.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("buffet.noOpenSession")}</p>
      ) : (
        <>
          <div className="grid gap-2 sm:max-w-sm">
            <Label className="text-xs">{t("buffetSales.session")}</Label>
            <Select value={sessionId ?? undefined} onValueChange={setSessionId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(sessions.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}{s.shift ? ` · ${t(`buffet.shifts.${s.shift}`, { defaultValue: s.shift })}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">{t("buffet.revenue")}</div><div className="text-xl font-semibold">{formatCurrency(todayTotal, currency)}</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">{t("buffet.customers")}</div><div className="text-xl font-semibold">{plates}</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">{t("buffet.averagePayment")}</div><div className="text-xl font-semibold">{formatCurrency(average, currency)}</div></CardContent></Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{t("buffetSales.foods")}</CardTitle>
              <p className="text-xs text-muted-foreground">{t("buffetSales.foodsHint")}</p>
            </CardHeader>
            <CardContent>
              {dishes.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("buffet.noDishes")}</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {dishes.map((d) => {
                    const on = picked[d.id] !== undefined;
                    return (
                      <div key={d.id} className={on ? "rounded-md border-2 border-primary p-2" : "rounded-md border p-2"}>
                        <button
                          type="button"
                          onClick={() => toggle(d.id, d.countable)}
                          className="w-full text-left"
                        >
                          <div className="text-sm font-semibold">{d.item_name}</div>
                          <div className="text-xs text-muted-foreground">
                            {on ? t("buffetSales.selected") : t("buffetSales.tapToAdd")}
                          </div>
                        </button>
                        {on && d.countable && (
                          <div className="mt-2 flex items-center justify-between">
                            <Button size="icon" variant="ghost" onClick={() => bump(d.id, -1)} aria-label={t("beverageSales.decrease")}>
                              <Minus className="h-4 w-4" />
                            </Button>
                            <span className="text-sm font-semibold">× {picked[d.id]}</span>
                            <Button size="icon" variant="ghost" onClick={() => bump(d.id, 1)} aria-label={t("beverageSales.increase")}>
                              <Plus className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">{t("buffetSales.recentPlates")}</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              {(sales.data ?? []).length === 0 ? (
                <p className="text-muted-foreground">{t("common.empty")}</p>
              ) : (
                (sales.data ?? []).slice(0, 12).map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 border-b py-1 last:border-0">
                    <span>{new Date(s.sold_at).toLocaleTimeString()}</span>
                    <Badge variant="secondary">{t(`payment.${s.payment_method}`)}</Badge>
                    <span className="ml-auto font-medium">{formatCurrency(Number(s.total), currency)}</span>
                    {s.override && <Badge variant="outline">{t("buffetSales.edited")}</Badge>}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing(s)}
                      disabled={s.is_credit}
                      aria-label={t("buffetSales.edit")}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {editing && (
            <EditPlateDialog
              sale={editing}
              dishes={dishes}
              existing={(plateItems.data ?? []).filter((p) => p.restaurant_sale_id === editing.id)}
              currency={currency}
              accounts={accounts}
              onClose={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                qc.invalidateQueries({ queryKey: ["buffet-sales", sessionId] });
                qc.invalidateQueries({ queryKey: ["buffet-plate-items", sessionId] });
                qc.invalidateQueries({ queryKey: ["bev-sales-today-dashboard"] });
                qc.invalidateQueries({ queryKey: ["audit-log"] });
              }}
            />
          )}

          {/* Sticky payment bar */}
          <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card p-3 shadow-lg md:left-64">
            <div className="mx-auto max-w-4xl space-y-3">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <Label className="text-xs">{t("buffetSales.reference")}</Label>
                  <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} placeholder={t("buffetSales.referencePlaceholder")} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("buffetSales.amountPaid")}</Label>
                  <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
                </div>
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
              </div>

              {quickAmounts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {quickAmounts.map((v) => (
                    <Button key={v} type="button" size="sm" variant="outline" onClick={() => setAmount(String(v))}>
                      {formatCurrency(v, currency)}
                    </Button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-muted-foreground">
                  {t("buffetSales.selectedCount", { count: selectedCount })}
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" onClick={() => { setPicked({}); setAmount(""); setReference(""); }}>{t("beverageSales.clear")}</Button>
                  <Button onClick={() => record.mutate()} disabled={record.isPending || !sessionId}>
                    {t("buffetSales.recordPlate")}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function EditPlateDialog({
  sale,
  dishes,
  existing,
  currency,
  accounts,
  onClose,
  onSaved,
}: {
  sale: BuffetSale;
  dishes: BuffetItem[];
  existing: { session_item_id: string | null; quantity: number }[];
  currency: string;
  accounts: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const p of existing) if (p.session_item_id) map[p.session_item_id] = Number(p.quantity);
    return map;
  });
  const [amount, setAmount] = useState(String(Number(sale.total)));
  const [method, setMethod] = useState<PaymentMethod>(sale.payment_method as PaymentMethod);
  const [accountId, setAccountId] = useState<string>(sale.payment_account_id ?? NONE);
  const [note, setNote] = useState(sale.note ?? "");
  const [reason, setReason] = useState("");

  function toggle(id: string) {
    setPicked((prev) => {
      const next = { ...prev };
      if (next[id] !== undefined) delete next[id];
      else next[id] = 1;
      return next;
    });
  }
  function bump(id: string, delta: number) {
    setPicked((prev) => {
      const val = (prev[id] ?? 0) + delta;
      const next = { ...prev };
      if (val <= 0) delete next[id];
      else next[id] = val;
      return next;
    });
  }

  const save = useMutation({
    mutationFn: async () => {
      if (reason.trim().length < 3) throw new Error(t("buffetSales.reasonRequired"));
      if (Object.keys(picked).length === 0) throw new Error(t("buffetSales.selectFood"));
      const value = Number(amount);
      if (!Number.isFinite(value) || value < 0) throw new Error(t("buffetSales.amountRequired"));
      const { error } = await supabase.rpc("edit_buffet_plate", {
        p_sale_id: sale.id,
        p_selections: Object.entries(picked).map(([id, qty]) => ({ session_item_id: id, quantity: qty })),
        p_amount: value,
        p_reason: reason.trim(),
        p_payment_method: method,
        p_payment_account_id: accountId === NONE ? undefined : accountId,
        p_note: note.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("buffetSales.updated"));
      onSaved();
    },
    onError: (e: any) => toast.error(e.message ?? t("common.error")),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("buffetSales.editTitle")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            {t("buffetSales.editOriginal", { amount: formatCurrency(Number(sale.total), currency) })}
          </p>

          <div className="grid grid-cols-2 gap-2">
            {dishes.map((d) => {
              const on = picked[d.id] !== undefined;
              return (
                <div key={d.id} className={on ? "rounded-md border-2 border-primary p-2" : "rounded-md border p-2"}>
                  <button type="button" onClick={() => toggle(d.id)} className="w-full text-left">
                    <div className="text-sm font-semibold">{d.item_name}</div>
                    <div className="text-xs text-muted-foreground">{on ? t("buffetSales.selected") : t("buffetSales.tapToAdd")}</div>
                  </button>
                  {on && d.countable && (
                    <div className="mt-2 flex items-center justify-between">
                      <Button size="icon" variant="ghost" onClick={() => bump(d.id, -1)} aria-label={t("beverageSales.decrease")}>
                        <Minus className="h-4 w-4" />
                      </Button>
                      <span className="text-sm font-semibold">× {picked[d.id]}</span>
                      <Button size="icon" variant="ghost" onClick={() => bump(d.id, 1)} aria-label={t("beverageSales.increase")}>
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">{t("buffetSales.amountPaid")}</Label>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("payment.method")}</Label>
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.filter((m) => m !== "credit").map((m) => (
                    <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("accounts.exactAccount")}</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("accounts.notSpecified")}</SelectItem>
                  {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("buffetSales.reference")}</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={60} />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("buffetSales.editReason")}</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("buffetSales.editReasonPlaceholder")} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>{t("common.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
