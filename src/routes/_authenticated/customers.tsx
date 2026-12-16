import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { CalendarClock, Eye, HandCoins, PackageCheck, Plus, RefreshCcw, Search, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency, formatNumber } from "@/lib/format";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/customers")({
  head: () => ({ meta: [{ title: "Customers — Elshadai" }] }),
  component: CustomersPage,
});

type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  address?: string | null;
  notes?: string | null;
  debt: number;
  lastTransaction: string | null;
  activeSubscription: SubscriptionRow | null;
};

type SubscriptionRow = {
  id: string;
  customer_id: string;
  customer?: { name: string; phone: string | null } | null;
  product?: { name: string; unit: string; selling_price: number } | null;
  daily_quantity: number;
  prepaid_amount: number;
  remaining_amount: number;
  period_days: number;
  start_date: string;
  status: string;
};

function CustomersPage() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [payOpenFor, setPayOpenFor] = useState<{ id: string; name: string } | null>(null);
  const [collectFor, setCollectFor] = useState<SubscriptionRow | null>(null);
  const [renewFor, setRenewFor] = useState<SubscriptionRow | null>(null);

  const customers = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("*").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const debts = useQuery({
    queryKey: ["customer-debts-open"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customer_debts").select("customer_id, remaining").gt("remaining", 0);
      if (error) throw error;
      return data ?? [];
    },
  });
  const subs = useQuery({
    queryKey: ["subscriptions-active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscriptions")
        .select("*, customer:customers(name, phone), product:products(name, unit, selling_price)")
        .eq("status", "active")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((s: any) => ({
        ...s,
        daily_quantity: Number(s.daily_quantity),
        prepaid_amount: Number(s.prepaid_amount),
        remaining_amount: Number(s.remaining_amount),
        product: s.product ? { ...s.product, selling_price: Number(s.product.selling_price) } : null,
      })) as SubscriptionRow[];
    },
  });
  const lastSales = useQuery({
    queryKey: ["customer-last-sales"],
    queryFn: async () => {
      const { data, error } = await supabase.from("sales").select("customer_id, created_at").not("customer_id", "is", null).order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
  const lastPayments = useQuery({
    queryKey: ["customer-last-payments"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customer_payments").select("customer_id, created_at").order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });

  const rows = useMemo<CustomerRow[]>(() => {
    const debtByCustomer: Record<string, number> = {};
    for (const d of debts.data ?? []) debtByCustomer[d.customer_id] = (debtByCustomer[d.customer_id] ?? 0) + Number(d.remaining);
    const subByCustomer = new Map((subs.data ?? []).map((s) => [s.customer_id, s]));
    const lastByCustomer: Record<string, string> = {};
    for (const r of [...(lastSales.data ?? []), ...(lastPayments.data ?? [])]) {
      if (!r.customer_id) continue;
      if (!lastByCustomer[r.customer_id] || new Date(r.created_at) > new Date(lastByCustomer[r.customer_id])) lastByCustomer[r.customer_id] = r.created_at;
    }
    return (customers.data ?? []).map((c: any) => ({
      ...c,
      debt: debtByCustomer[c.id] ?? 0,
      lastTransaction: lastByCustomer[c.id] ?? null,
      activeSubscription: subByCustomer.get(c.id) ?? null,
    }));
  }, [customers.data, debts.data, lastPayments.data, lastSales.data, subs.data]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((c) => !s || c.name?.toLowerCase().includes(s) || c.phone?.toLowerCase().includes(s));
  }, [rows, q]);

  const outstandingRows = filtered.filter((c) => c.debt > 0);
  const monthlyRows = filtered.filter((c) => c.activeSubscription);
  const totalDebt = rows.reduce((a, b) => a + b.debt, 0);

  function invalidateAll() {
    qc.invalidateQueries();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">{t("customers.title")}</h1>
          <p className="text-xs text-muted-foreground">
            {t("customers.totalOutstanding")}: <span className="font-medium text-foreground">{formatCurrency(totalDebt, currency)}</span>
          </p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button className="gap-2"><Plus className="h-4 w-4" /> {t("customers.addCustomer")}</Button>
          </DialogTrigger>
          <AddCustomerDialog onDone={() => { setAddOpen(false); invalidateAll(); }} businessId={business?.id} />
        </Dialog>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder={t("customers.searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </div>

      <Tabs defaultValue="all">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="all">{t("customers.allCustomers")}</TabsTrigger>
          <TabsTrigger value="credit">{t("customers.outstandingCredit")}</TabsTrigger>
          <TabsTrigger value="monthly">{t("customers.monthlyCustomers")}</TabsTrigger>
        </TabsList>
        <TabsContent value="all" className="space-y-3 pt-2">
          <CustomerGrid rows={filtered} currency={currency} onPay={setPayOpenFor} onCollect={setCollectFor} />
        </TabsContent>
        <TabsContent value="credit" className="space-y-3 pt-2">
          <CustomerGrid rows={outstandingRows} currency={currency} onPay={setPayOpenFor} onCollect={setCollectFor} />
        </TabsContent>
        <TabsContent value="monthly" className="space-y-3 pt-2">
          <MonthlySubscriptions rows={monthlyRows} currency={currency} onCollect={setCollectFor} onRenew={setRenewFor} />
        </TabsContent>
      </Tabs>

      <Dialog open={!!payOpenFor} onOpenChange={(v) => !v && setPayOpenFor(null)}>
        {payOpenFor && <PaymentDialog customer={payOpenFor} onDone={() => { setPayOpenFor(null); invalidateAll(); }} />}
      </Dialog>
      <Dialog open={!!collectFor} onOpenChange={(v) => !v && setCollectFor(null)}>
        {collectFor && <CollectionDialog sub={collectFor} currency={currency} onDone={() => { setCollectFor(null); invalidateAll(); }} />}
      </Dialog>
      <Dialog open={!!renewFor} onOpenChange={(v) => !v && setRenewFor(null)}>
        {renewFor && <RenewDialog sub={renewFor} onDone={() => { setRenewFor(null); invalidateAll(); }} />}
      </Dialog>
    </div>
  );
}

function CustomerGrid({ rows, currency, onPay, onCollect }: { rows: CustomerRow[]; currency: string; onPay: (c: { id: string; name: string }) => void; onCollect: (s: SubscriptionRow) => void }) {
  const { t } = useTranslation();
  if (rows.length === 0) return <Card><CardContent className="p-6 text-sm text-muted-foreground">{t("customers.empty")}</CardContent></Card>;
  return (
    <div className="grid gap-2">
      {rows.map((c) => (
        <Card key={c.id}>
          <CardContent className="p-3">
            <div className="grid gap-3 md:grid-cols-[1.2fr_.9fr_.9fr_1.6fr] md:items-center">
              <Link to="/customers/$id" params={{ id: c.id }} className="min-w-0">
                <div className="truncate font-medium">{c.name}</div>
                <div className="truncate text-xs text-muted-foreground">{c.phone ?? "—"}</div>
              </Link>
              <div>
                <div className="text-xs text-muted-foreground">{t("customers.outstanding")}</div>
                <div className={c.debt > 0 ? "font-semibold text-warning" : "text-sm text-muted-foreground"}>{formatCurrency(c.debt, currency)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("customers.subscriptionStatus")}</div>
                <Badge variant={c.activeSubscription ? "default" : "outline"}>{c.activeSubscription ? t("customers.active") : t("customers.none")}</Badge>
              </div>
              <CustomerActions customer={c} onPay={onPay} onCollect={onCollect} />
            </div>
            <div className="mt-2 text-xs text-muted-foreground">
              {t("customers.lastTransaction")}: {c.lastTransaction ? new Date(c.lastTransaction).toLocaleString() : t("customers.noTransactions")}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function CustomerActions({ customer, onPay, onCollect }: { customer: CustomerRow; onPay: (c: { id: string; name: string }) => void; onCollect: (s: SubscriptionRow) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap justify-start gap-1 md:justify-end">
      <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => onPay({ id: customer.id, name: customer.name })} disabled={customer.debt <= 0}>
        <Wallet className="h-3 w-3" /> {t("customers.recordPayment")}
      </Button>
      <Button size="sm" variant="outline" className="h-8 gap-1" asChild>
        <Link to="/sales"><HandCoins className="h-3 w-3" /> {t("customers.addCredit")}</Link>
      </Button>
      <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => customer.activeSubscription && onCollect(customer.activeSubscription)} disabled={!customer.activeSubscription}>
        <PackageCheck className="h-3 w-3" /> {t("customers.recordDailyCollection")}
      </Button>
      <Button size="sm" variant="ghost" className="h-8 gap-1" asChild>
        <Link to="/customers/$id" params={{ id: customer.id }}><Eye className="h-3 w-3" /> {t("customers.viewHistory")}</Link>
      </Button>
    </div>
  );
}

function MonthlySubscriptions({ rows, currency, onCollect, onRenew }: { rows: CustomerRow[]; currency: string; onCollect: (s: SubscriptionRow) => void; onRenew: (s: SubscriptionRow) => void }) {
  const { t } = useTranslation();
  if (rows.length === 0) return <Card><CardContent className="p-6 text-sm text-muted-foreground">{t("customers.noMonthlyCustomers")}</CardContent></Card>;
  return (
    <div className="grid gap-3">
      {rows.map((c) => {
        const s = c.activeSubscription!;
        return (
          <Card key={s.id}>
            <CardHeader className="pb-2"><CardTitle className="text-base">{c.name}</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid gap-2 md:grid-cols-4">
                <Info label={t("customers.phone")} value={c.phone ?? "—"} />
                <Info label={t("customers.subscribedProduct")} value={s.product?.name ?? "—"} />
                <Info label={t("customers.dailyQty")} value={`${formatNumber(s.daily_quantity, 2)} ${s.product?.unit ?? ""}`} />
                <Info label={t("customers.prepaidAmount")} value={formatCurrency(s.prepaid_amount, currency)} />
                <Info label={t("customers.remaining") } value={formatCurrency(s.remaining_amount, currency)} />
                <Info label={t("customers.periodDays")} value={`${s.period_days} ${t("customers.days")}`} />
                <Info label={t("customers.startDate")} value={new Date(s.start_date).toLocaleDateString()} />
                <Info label={t("customers.lastTransaction")} value={c.lastTransaction ? new Date(c.lastTransaction).toLocaleString() : t("customers.noTransactions")} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="gap-2" onClick={() => onCollect(s)}><PackageCheck className="h-4 w-4" /> {t("customers.recordDailyCollection")}</Button>
                <Button size="sm" variant="outline" className="gap-2" asChild><Link to="/customers/$id" params={{ id: c.id }}><CalendarClock className="h-4 w-4" /> {t("customers.collectionHistory")}</Link></Button>
                <Button size="sm" variant="ghost" className="gap-2" onClick={() => onRenew(s)}><RefreshCcw className="h-4 w-4" /> {t("customers.renew")}</Button>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><div className="text-xs text-muted-foreground">{label}</div><div className="font-medium">{value}</div></div>;
}

function AddCustomerDialog({ onDone, businessId }: { onDone: () => void; businessId?: string }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name.trim() || !businessId) return;
    setSaving(true);
    const { error } = await supabase.from("customers").insert({
      business_id: businessId, name: name.trim(), phone: phone.trim() || null, address: address.trim() || null, notes: notes.trim() || null,
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.success"));
    setName(""); setPhone(""); setAddress(""); setNotes("");
    onDone();
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{t("customers.addCustomer")}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>{t("customers.name")} *</Label><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
        <div><Label>{t("customers.phone")}</Label><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        <div><Label>{t("customers.address")}</Label><Input value={address} onChange={(e) => setAddress(e.target.value)} /></div>
        <div><Label>{t("customers.notes")}</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></div>
      </div>
      <DialogFooter>
        <Button onClick={save} disabled={!name.trim() || saving} className="w-full">{saving ? t("common.loading") : t("common.save")}</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function PaymentDialog({ customer, onDone }: { customer: { id: string; name: string }; onDone: () => void }) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    const n = Number(amount);
    if (!n || n <= 0) { toast.error(t("sales.amountRequired")); return; }
    setSaving(true);
    const { error } = await supabase.rpc("record_payment", { p_customer_id: customer.id, p_amount: n, p_note: note || undefined });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("customers.paymentRecorded"));
    onDone();
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{t("customers.recordPayment")} — {customer.name}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>{t("common.amount")}</Label><Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></div>
        <div><Label>{t("common.note")}</Label><Input value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      <DialogFooter><Button onClick={save} disabled={!amount || saving} className="w-full">{saving ? t("common.loading") : t("common.save")}</Button></DialogFooter>
    </DialogContent>
  );
}

function CollectionDialog({ sub, currency, onDone }: { sub: SubscriptionRow; currency: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [qty, setQty] = useState(String(sub.daily_quantity));
  const [override, setOverride] = useState(false);
  const [saving, setSaving] = useState(false);
  const cost = Number(qty || 0) * Number(sub.product?.selling_price ?? 0);
  const exceeds = cost > Number(sub.remaining_amount);
  async function save() {
    const n = Number(qty);
    if (!n || n <= 0) { toast.error(t("sales.quantityRequired")); return; }
    setSaving(true);
    const { error } = await supabase.rpc("record_collection", { p_subscription_id: sub.id, p_quantity: n, p_override: override });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("customers.collectionRecorded"));
    onDone();
  }
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{t("customers.recordDailyCollection")} — {sub.customer?.name}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>{t("customers.subscribedProduct")}</Label><div className="text-sm font-medium">{sub.product?.name ?? "—"}</div></div>
        <div><Label>{t("common.quantity")}</Label><Input type="number" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></div>
        <div className="text-xs text-muted-foreground">{t("customers.cost")}: {formatCurrency(cost, currency)} · {t("customers.remaining")}: {formatCurrency(sub.remaining_amount, currency)}</div>
        {exceeds && <label className="flex items-center gap-2 text-xs text-warning"><input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />{t("customers.overrideLimit")}</label>}
      </div>
      <DialogFooter><Button className="w-full" onClick={save} disabled={saving || !qty || (exceeds && !override)}>{saving ? t("common.loading") : t("common.confirm")}</Button></DialogFooter>
    </DialogContent>
  );
}

function RenewDialog({ sub, onDone }: { sub: SubscriptionRow; onDone: () => void }) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState(String(sub.prepaid_amount));
  const [period, setPeriod] = useState(String(sub.period_days));
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    const { error } = await supabase.rpc("renew_subscription", { p_subscription_id: sub.id, p_prepaid_amount: Number(amount), p_period_days: Number(period) });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.success"));
    onDone();
  }
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{t("customers.renew")}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>{t("customers.prepaidAmount")}</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div><Label>{t("customers.periodDays")}</Label><Input type="number" value={period} onChange={(e) => setPeriod(e.target.value)} /></div>
      </div>
      <DialogFooter><Button className="w-full" onClick={save} disabled={saving || !amount}>{saving ? t("common.loading") : t("common.save")}</Button></DialogFooter>
    </DialogContent>
  );
}