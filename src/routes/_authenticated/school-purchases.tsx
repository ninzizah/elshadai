import { CorrectButton, CorrectedBadge } from "@/components/correct-transaction";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency } from "@/lib/format";
import { DIRECT_PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { todayIso, useSchoolPurchases, useSchoolSuppliers, type SchoolPurchase } from "@/hooks/useSchool";

export const Route = createFileRoute("/_authenticated/school-purchases")({
  head: () => ({
    meta: [
      { title: "School suppliers & purchases — Elshadai" },
      { name: "description", content: "What the school bought, from whom, how much was paid and how much is still owed." },
      { property: "og:title", content: "School suppliers & purchases — Elshadai" },
      { property: "og:description", content: "Track school purchases and supplier balances in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SchoolPurchases,
});

const NO_SUPPLIER = "__none__";
const NO_ACCOUNT = "__none__";

function SchoolPurchases() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const suppliers = useSchoolSuppliers();
  const purchases = useSchoolPurchases();
  const { data: accounts } = useActivePaymentAccounts();

  const [payFor, setPayFor] = useState<SchoolPurchase | null>(null);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["school-purchases"] }),
      qc.invalidateQueries({ queryKey: ["school-suppliers"] }),
    ]);
  };

  const owed = (purchases.data ?? []).reduce((s, p) => s + Math.max(0, Number(p.amount) - Number(p.amount_paid)), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("school.purchases.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("school.purchases.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <NewSupplierDialog onDone={refresh} />
          <NewPurchaseDialog onDone={refresh} />
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{t("school.owedToSuppliers")}</div>
            <div className="text-2xl font-bold">{formatCurrency(owed, currency)}</div>
          </div>
          <div className="text-sm text-muted-foreground">
            {t("school.purchases.count", { count: (purchases.data ?? []).length })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">{t("school.purchases.recent")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(purchases.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            (purchases.data ?? []).map((p) => {
              const remaining = Number(p.amount) - Number(p.amount_paid);
              return (
                <div key={p.id} className="flex flex-col gap-2 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className={p.voided_at ? "font-medium leading-snug line-through" : "font-medium leading-snug"}>{p.description}</div>
                    <div className="text-sm text-muted-foreground">
                      {p.supplier_name || t("school.purchases.noSupplier")} · {p.purchase_date}
                      {p.category_name ? ` · ${p.category_name}` : ""}
                    </div>
                    {p.voided_at && <CorrectedBadge reason={p.voided_reason} />}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                    <div className="text-right">
                      <div className={p.voided_at ? "font-semibold text-muted-foreground line-through" : "font-semibold"}>
                        {formatCurrency(Number(p.amount), currency)}
                      </div>
                      {!p.voided_at && (
                        <div className={remaining > 0 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                          {remaining > 0
                            ? t("school.purchases.owing", { amount: formatCurrency(remaining, currency) })
                            : t("school.purchases.settled")}
                        </div>
                      )}
                    </div>
                    {!p.voided_at && remaining > 0 && (
                      <Button size="sm" variant="outline" onClick={() => setPayFor(p)}>
                        {t("school.purchases.pay")}
                      </Button>
                    )}
                    {!p.voided_at && <CorrectButton kind="school_purchase" id={p.id} size="icon" onDone={refresh} />}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {suppliers.data && suppliers.data.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">{t("school.purchases.suppliers")}</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {suppliers.data.map((s) => (
              <div key={s.id} className="rounded-lg border p-4">
                <div className="font-medium leading-snug">{s.name}</div>
                {s.phone && <div className="text-sm text-muted-foreground">{s.phone}</div>}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <PayDialog purchase={payFor} onClose={() => setPayFor(null)} onDone={refresh} accounts={accounts} currency={currency} />
    </div>
  );
}

function NewSupplierDialog({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const { data: business } = useBusiness();

  const save = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error(t("school.purchases.supplierNameRequired"));
      const { error } = await supabase
        .from("school_suppliers")
        .insert({ business_id: business!.id, name: name.trim(), phone: phone.trim() || null });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("common.success"));
      setName(""); setPhone(""); setOpen(false);
      await onDone();
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline"><Plus className="mr-2 h-4 w-4" />{t("school.purchases.newSupplier")}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle>{t("school.purchases.newSupplier")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("school.purchases.supplierName")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>{t("customers.phone")}</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewPurchaseDialog({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const suppliers = useSchoolSuppliers();
  const { data: accounts } = useActivePaymentAccounts();
  const [supplierId, setSupplierId] = useState(NO_SUPPLIER);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [accountId, setAccountId] = useState(NO_ACCOUNT);
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      if (!description.trim()) throw new Error(t("school.purchases.descriptionRequired"));
      if (!(Number(amount) > 0)) throw new Error(t("school.invalidAmount"));
      const { error } = await supabase.rpc("record_school_purchase", {
        p_description: description.trim(),
        p_amount: Number(amount),
        p_amount_paid: Number(paid || 0),
        p_supplier_id: supplierId === NO_SUPPLIER ? undefined : supplierId,
        p_supplier_name: undefined,
        p_category_name: category.trim() || undefined,
        p_method: method,
        p_payment_account_id: accountId === NO_ACCOUNT ? undefined : accountId,
        p_purchase_date: date,
        p_note: note.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("common.success"));
      setDescription(""); setAmount(""); setPaid(""); setNote(""); setCategory("");
      setOpen(false);
      await onDone();
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><Plus className="mr-2 h-4 w-4" />{t("school.purchases.new")}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{t("school.purchases.new")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("school.purchases.description")}</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t("school.purchases.supplier")}</Label>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_SUPPLIER}>{t("school.purchases.noSupplier")}</SelectItem>
                  {(suppliers.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("school.budget.category")}</Label>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t("school.amount")}</Label>
              <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
            </div>
            <div className="space-y-2">
              <Label>{t("school.purchases.paidNow")}</Label>
              <Input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder="0" />
            </div>
            <div className="space-y-2">
              <Label>{t("payment.method")}</Label>
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DIRECT_PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("school.date")}</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t("accounts.title")}</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ACCOUNT}>{t("school.noAccount")}</SelectItem>
                {(accounts ?? []).filter((a) => a.method === method).map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>{t("common.note")}</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({
  purchase, onClose, onDone, accounts, currency,
}: {
  purchase: SchoolPurchase | null;
  onClose: () => void;
  onDone: () => Promise<void>;
  accounts: { id: string; name: string; method: string }[] | undefined;
  currency: string;
}) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [accountId, setAccountId] = useState(NO_ACCOUNT);
  const remaining = purchase ? Number(purchase.amount) - Number(purchase.amount_paid) : 0;

  const save = useMutation({
    mutationFn: async () => {
      if (!purchase) return;
      if (!(Number(amount) > 0)) throw new Error(t("school.invalidAmount"));
      const { error } = await supabase.rpc("record_school_supplier_payment", {
        p_purchase_id: purchase.id,
        p_amount: Number(amount),
        p_method: method,
        p_payment_account_id: accountId === NO_ACCOUNT ? undefined : accountId,
        p_paid_on: todayIso(),
        p_note: undefined,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("common.success"));
      setAmount("");
      onClose();
      await onDone();
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={!!purchase} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle>{t("school.purchases.pay")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {purchase?.description} — {t("school.purchases.owing", { amount: formatCurrency(remaining, currency) })}
          </p>
          <div className="space-y-2">
            <Label>{t("school.amount")}</Label>
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
          </div>
          <div className="space-y-2">
            <Label>{t("payment.method")}</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {DIRECT_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>{t("accounts.title")}</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ACCOUNT}>{t("school.noAccount")}</SelectItem>
                {(accounts ?? []).filter((a) => a.method === method).map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
