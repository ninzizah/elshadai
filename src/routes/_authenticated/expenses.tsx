import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMemo, useState } from "react";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";
import { Info, Loader2, Plus } from "lucide-react";
import { CorrectButton, CorrectedBadge } from "@/components/correct-transaction";
import { DEFAULT_EXPENSE_CATEGORIES, expenseCategoryLabel } from "@/lib/expense-categories";
import { Badge } from "@/components/ui/badge";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { dailyShare, type RecurrencePeriod } from "@/lib/recurring-expenses";
import { DIRECT_PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";

export const Route = createFileRoute("/_authenticated/expenses")({
  head: () => ({
    meta: [
      { title: "Operating expenses — Elshadai" },
      { name: "description", content: "Track rent, salaries, utilities and other running costs that reduce your profit." },
      { property: "og:title", content: "Operating expenses — Elshadai" },
      { property: "og:description", content: "Track running costs separately from inventory purchases." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Expenses,
});

function Expenses() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const [category, setCategory] = useState<string>("rent");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [newCat, setNewCat] = useState("");
  const [addingCat, setAddingCat] = useState(false);
  const [accountId, setAccountId] = useState<string>("__none__");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("cash");
  const { data: accounts } = useActivePaymentAccounts();
  const methodAccounts = useMemo(
    () => accounts.filter((a) => a.method === payMethod),
    [accounts, payMethod],
  );
  const effectiveAccountId =
    accountId !== "__none__" && methodAccounts.some((a) => a.id === accountId) ? accountId : null;

  const [recName, setRecName] = useState("");
  const [recAmount, setRecAmount] = useState("");
  const [recPeriod, setRecPeriod] = useState<RecurrencePeriod>("monthly");
  const [recCategory, setRecCategory] = useState<string>("rent");
  const [recStart, setRecStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [savingRec, setSavingRec] = useState(false);
  const [settlesId, setSettlesId] = useState<string>("__none__");

  const custom = useQuery({
    queryKey: ["expense-categories"],
    queryFn: async () => {
      const { data, error } = await supabase.from("expense_categories").select("*").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const list = useQuery({
    queryKey: ["expenses"],
    queryFn: async () => {
      const { data, error } = await supabase.from("expenses").select("*").order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  const recurring = useQuery({
    queryKey: ["recurring-expenses"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recurring_expenses")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const monthStart = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  }, []);

  // Spread every active recurring cost over the days it covers. Idempotent, so it is
  // safe to run whenever the screen opens; it never creates a payment.
  const allocations = useQuery({
    queryKey: ["recurring-allocations", monthStart],
    queryFn: async () => {
      await supabase.rpc("accrue_recurring_expenses", {});
      const { data, error } = await supabase
        .from("recurring_expense_accruals")
        .select("recurring_id, amount, accrual_date")
        .gte("accrual_date", monthStart);
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 5 * 60_000,
  });

  const allocatedByRecurring = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of allocations.data ?? []) {
      m[a.recurring_id] = (m[a.recurring_id] ?? 0) + Number(a.amount);
    }
    return m;
  }, [allocations.data]);

  const activeRecurring = (recurring.data ?? []).filter((r: any) => r.is_active);
  const dailyBurden = activeRecurring.reduce(
    (s: number, r: any) => s + dailyShare(Number(r.amount), r.period as RecurrencePeriod),
    0,
  );

  const options = useMemo(
    () => [
      ...DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ value: c, label: expenseCategoryLabel(c) })),
      ...(custom.data ?? []).map((c: any) => ({ value: c.name, label: c.name })),
    ],
    [custom.data, t],
  );

  const add = useMutation({
    mutationFn: async () => {
      const value = Number(amount);
      if (!value || value <= 0) throw new Error(t("expenses.invalidAmount"));
      if (!business?.id) throw new Error(t("common.error"));
      const { error } = await supabase.from("expenses").insert({
        business_id: business.id,
        category: null,
        category_name: category,
        amount: value,
        note: note.trim() || null,
        payment_account_id: effectiveAccountId,
        recurring_expense_id: settlesId === "__none__" ? null : settlesId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("common.success"));
      setAmount(""); setNote(""); setSettlesId("__none__");
      qc.invalidateQueries();
    },
    onError: (e: any) => toast.error(e?.message ?? t("common.error")),
  });

  async function saveCategory() {
    const name = newCat.trim();
    if (!name) return;
    if (!business?.id) { toast.error(t("common.error")); return; }
    setAddingCat(true);
    const { error } = await supabase.from("expense_categories").insert({ business_id: business.id, name });
    setAddingCat(false);
    if (error) { toast.error(error.message); return; }
    setNewCat("");
    setCategory(name);
    qc.invalidateQueries({ queryKey: ["expense-categories"] });
    toast.success(t("common.success"));
  }

  async function addRecurring() {
    const value = Number(recAmount);
    if (!recName.trim()) { toast.error(t("recurring.nameRequired")); return; }
    if (!value || value <= 0) { toast.error(t("expenses.invalidAmount")); return; }
    if (!business?.id) { toast.error(t("common.error")); return; }
    setSavingRec(true);
    const { error } = await supabase.from("recurring_expenses").insert({
      business_id: business.id,
      name: recName.trim(),
      category_name: recCategory,
      amount: value,
      period: recPeriod,
      start_date: recStart,
    });
    if (!error) await supabase.rpc("accrue_recurring_expenses", {});
    setSavingRec(false);
    if (error) { toast.error(error.message); return; }
    setRecName(""); setRecAmount("");
    toast.success(t("common.success"));
    await qc.invalidateQueries({ queryKey: ["recurring-expenses"] });
    await qc.invalidateQueries({ queryKey: ["recurring-allocations"] });
  }

  async function toggleRecurring(id: string, isActive: boolean) {
    const { error } = await supabase.from("recurring_expenses").update({ is_active: !isActive }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    if (!isActive) await supabase.rpc("accrue_recurring_expenses", {});
    await qc.invalidateQueries({ queryKey: ["recurring-expenses"] });
    await qc.invalidateQueries({ queryKey: ["recurring-allocations"] });
  }


  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("expenses.title")}</h1>

      <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>{t("expenses.explainer")}</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">{t("expenses.add")}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>{t("inventory.category")}</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {options.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Label className="text-xs">{t("expenses.customCategory")}</Label>
                <Input value={newCat} onChange={(e) => setNewCat(e.target.value)} maxLength={40} placeholder={t("expenses.customCategoryPlaceholder")} />
              </div>
              <Button type="button" variant="outline" disabled={!newCat.trim() || addingCat} onClick={saveCategory}>
                {addingCat ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </Button>
            </div>
            <div>
              <Label>{t("common.amount")}</Label>
              <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <Label>{t("common.note")}</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            </div>
            {accounts.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label>{t("payment.method")}</Label>
                  <Select value={payMethod} onValueChange={(v) => { setPayMethod(v as PaymentMethod); setAccountId("__none__"); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {DIRECT_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {methodAccounts.length > 0 && (
                  <div>
                    <Label>{t("accounts.exactAccount")}</Label>
                    <Select value={accountId} onValueChange={setAccountId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">{t("accounts.notSpecified")}</SelectItem>
                        {methodAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}
            {activeRecurring.length > 0 && (
              <div>
                <Label>{t("recurring.settles")}</Label>
                <Select value={settlesId} onValueChange={setSettlesId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("recurring.settlesNone")}</SelectItem>
                    {activeRecurring.map((r: any) => (
                      <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">{t("recurring.settlesHint")}</p>
              </div>
            )}
            <Button onClick={() => add.mutate()} disabled={add.isPending} className="w-full">
              {add.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">{t("nav.expenses")}</CardTitle></CardHeader>
          <CardContent>
            {list.isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("common.loading")}</div>
            ) : list.isError ? (
              <div className="text-sm text-destructive">{t("common.error")}</div>
            ) : (list.data ?? []).length === 0 ? (
              <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
            ) : (
              <ul className="space-y-2">
                {list.data!.map((e: any) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
                    <div className="min-w-0">
                      <div className={e.voided_at ? "font-medium line-through" : "font-medium"}>
                        {expenseCategoryLabel(e.category_name ?? e.category)}
                      </div>
                      <div className="text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString()}{e.note ? ` · ${e.note}` : ""}</div>
                      {e.voided_at && <div className="mt-1"><CorrectedBadge reason={e.voided_reason} /></div>}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className={e.voided_at ? "font-medium text-muted-foreground line-through" : "font-medium"}>
                        {formatCurrency(Number(e.amount), currency)}
                      </div>
                      {!e.voided_at && <CorrectButton kind="expense" id={e.id} size="icon" />}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("recurring.title")}</CardTitle>
          <p className="text-sm text-muted-foreground">{t("recurring.subtitle")}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_140px_150px_150px_auto] sm:items-end">
            <div>
              <Label className="text-xs">{t("recurring.name")}</Label>
              <Input value={recName} onChange={(e) => setRecName(e.target.value)} maxLength={60} placeholder={t("recurring.namePlaceholder")} />
            </div>
            <div>
              <Label className="text-xs">{t("common.amount")}</Label>
              <Input type="number" min="0" step="0.01" value={recAmount} onChange={(e) => setRecAmount(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">{t("recurring.period")}</Label>
              <Select value={recPeriod} onValueChange={(v) => setRecPeriod(v as RecurrencePeriod)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">{t("recurring.periods.daily")}</SelectItem>
                  <SelectItem value="weekly">{t("recurring.periods.weekly")}</SelectItem>
                  <SelectItem value="monthly">{t("recurring.periods.monthly")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">{t("recurring.startDate")}</Label>
              <Input type="date" value={recStart} onChange={(e) => setRecStart(e.target.value)} />
            </div>
            <Button onClick={addRecurring} disabled={savingRec} className="gap-2">
              <Plus className="h-4 w-4" /> {t("recurring.add")}
            </Button>
          </div>
          <div className="space-y-1 rounded border border-primary/30 bg-primary/5 p-3 text-sm">
            <div>{t("recurring.dailyBurden", { amount: formatCurrency(dailyBurden, currency) })}</div>
            <div className="text-xs text-muted-foreground">{t("recurring.autoNote")}</div>
          </div>
          {activeRecurring.length === 0 && (recurring.data ?? []).length === 0 ? (
            <div className="text-sm text-muted-foreground">{t("recurring.none")}</div>
          ) : (
            <ul className="space-y-2">
              {(recurring.data ?? []).map((r: any) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {expenseCategoryLabel(r.category_name)} · {t(`recurring.periods.${r.period}`)} · {formatCurrency(Number(r.amount), currency)} · {t("recurring.perDay", { amount: formatCurrency(dailyShare(Number(r.amount), r.period), currency) })}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t("recurring.allocatedThisMonth", {
                        amount: formatCurrency(allocatedByRecurring[r.id] ?? 0, currency),
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={r.is_active ? "default" : "secondary"}>
                      {r.is_active ? t("departments.active") : t("departments.inactive")}
                    </Badge>
                    <Button size="sm" variant="outline" onClick={() => toggleRecurring(r.id, r.is_active)}>
                      {r.is_active ? t("departments.deactivate") : t("departments.activate")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
