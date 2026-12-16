import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ArrowLeft, PackageCheck, RefreshCcw, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency, formatNumber } from "@/lib/format";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/customers_/$id")({
  head: () => ({ meta: [{ title: "Customer — Elshadai" }] }),
  component: CustomerDetail,
});

function CustomerDetail() {
  const { id } = Route.useParams();
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();

  const customer = useQuery({
    queryKey: ["customer", id],
    queryFn: async () => (await supabase.from("customers").select("*").eq("id", id).maybeSingle()).data,
  });
  const debts = useQuery({
    queryKey: ["customer-debts", id],
    queryFn: async () => (await supabase.from("customer_debts").select("*").eq("customer_id", id).order("created_at", { ascending: false })).data ?? [],
  });
  const payments = useQuery({
    queryKey: ["customer-payments", id],
    queryFn: async () => (await supabase.from("customer_payments").select("*").eq("customer_id", id).order("created_at", { ascending: false })).data ?? [],
  });
  const sales = useQuery({
    queryKey: ["customer-sales", id],
    queryFn: async () => (await supabase.from("sales").select("*, sale_items(*)").eq("customer_id", id).order("created_at", { ascending: false })).data ?? [],
  });
  const subs = useQuery({
    queryKey: ["customer-subs", id],
    queryFn: async () => (await supabase.from("subscriptions").select("*, product:products(name, unit, selling_price)").eq("customer_id", id).order("created_at", { ascending: false })).data ?? [],
  });
  const collections = useQuery({
    queryKey: ["customer-collections", id],
    queryFn: async () => (await supabase.from("subscription_collections").select("*, product:products(name)").in("subscription_id", (subs.data ?? []).map((s: any) => s.id)).order("collected_at", { ascending: false }).limit(50)).data ?? [],
    enabled: (subs.data?.length ?? 0) > 0,
  });

  const outstanding = useMemo(() => (debts.data ?? []).reduce((s, d: any) => s + Number(d.remaining), 0), [debts.data]);
  const totalPurchases = useMemo(() => (sales.data ?? []).reduce((s, x: any) => s + Number(x.total), 0), [sales.data]);
  const activeSub = (subs.data ?? []).find((s: any) => s.status === "active");

  const [payOpen, setPayOpen] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [renewOpen, setRenewOpen] = useState(false);
  const [subOpen, setSubOpen] = useState(false);

  if (!customer.data) return <div className="text-sm text-muted-foreground">{t("common.loading")}</div>;

  const c = customer.data;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" asChild><Link to="/customers"><ArrowLeft className="h-4 w-4" /></Link></Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold">{c.name}</h1>
          <div className="text-xs text-muted-foreground">{c.phone ?? "—"}{c.address ? ` · ${c.address}` : ""}</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("customers.outstanding")} value={formatCurrency(outstanding, currency)} tone={outstanding > 0 ? "warn" : undefined} />
        <Stat label={t("customers.totalPurchases")} value={formatCurrency(totalPurchases, currency)} />
        <Stat label={t("customers.paymentsCount")} value={String(payments.data?.length ?? 0)} />
        <Stat label={t("customers.subscription")} value={activeSub ? t("customers.active") : t("customers.none")} />
      </div>

      <div className="flex flex-wrap gap-2">
        {outstanding > 0 && (
          <Button size="sm" onClick={() => setPayOpen(true)} className="gap-2"><Wallet className="h-4 w-4" /> {t("customers.recordPayment")}</Button>
        )}
        {activeSub ? (
          <>
            <Button size="sm" variant="outline" onClick={() => setCollectOpen(true)} className="gap-2"><PackageCheck className="h-4 w-4" /> {t("customers.recordCollection")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setRenewOpen(true)} className="gap-2"><RefreshCcw className="h-4 w-4" /> {t("customers.renew")}</Button>
          </>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setSubOpen(true)}>{t("customers.startSubscription")}</Button>
        )}
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="overview">{t("customers.tabOverview")}</TabsTrigger>
          <TabsTrigger value="purchases">{t("customers.tabPurchases")}</TabsTrigger>
          <TabsTrigger value="payments">{t("customers.tabPayments")}</TabsTrigger>
          <TabsTrigger value="subscription">{t("customers.tabSubscription")}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-3">
          <Card><CardHeader><CardTitle className="text-base">{t("customers.notes")}</CardTitle></CardHeader>
            <CardContent className="text-sm whitespace-pre-wrap">{c.notes || <span className="text-muted-foreground">—</span>}</CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="purchases" className="space-y-2">
          {(sales.data ?? []).length === 0 ? <Empty /> : (sales.data ?? []).map((s: any) => (
            <Card key={s.id}><CardContent className="p-3 text-sm">
              <div className="flex justify-between">
                <div className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleString()}</div>
                <div className="font-medium">{formatCurrency(Number(s.total), currency)} {s.is_credit && <span className="ml-1 rounded bg-warning/20 px-1 text-[10px] text-warning">{t("customers.credit")}</span>}</div>
              </div>
              <div className="mt-1 text-xs">{s.sale_items?.map((it: any) => `${it.product_name} × ${formatNumber(Number(it.quantity), 2)}`).join(", ")}</div>
            </CardContent></Card>
          ))}
        </TabsContent>

        <TabsContent value="payments" className="space-y-2">
          {(payments.data ?? []).length === 0 ? <Empty /> : (payments.data ?? []).map((p: any) => (
            <Card key={p.id}><CardContent className="p-3 text-sm flex justify-between">
              <div><div className="text-xs text-muted-foreground">{new Date(p.created_at).toLocaleString()}</div>{p.note && <div className="text-xs">{p.note}</div>}</div>
              <div className="font-medium text-success">{formatCurrency(Number(p.amount), currency)}</div>
            </CardContent></Card>
          ))}
        </TabsContent>

        <TabsContent value="subscription" className="space-y-2">
          {(subs.data ?? []).length === 0 ? <Empty /> : (subs.data ?? []).map((s: any) => (
            <Card key={s.id}><CardContent className="p-3 text-sm space-y-1">
              <div className="flex justify-between"><div className="font-medium">{s.product?.name}</div>
                <div className="text-xs">{s.status === "active" ? <span className="text-success">{t("customers.active")}</span> : <span className="text-muted-foreground">{s.status}</span>}</div>
              </div>
              <div className="text-xs text-muted-foreground">
                {t("customers.dailyQty")}: {formatNumber(Number(s.daily_quantity), 2)} {s.product?.unit} ·
                {" "}{t("customers.remaining")}: {formatCurrency(Number(s.remaining_amount), currency)} /
                {" "}{formatCurrency(Number(s.prepaid_amount), currency)}
              </div>
              <div className="text-xs text-muted-foreground">
                {t("customers.startDate")}: {new Date(s.start_date).toLocaleDateString()} · {s.period_days} {t("customers.days")}
              </div>
            </CardContent></Card>
          ))}
          {(collections.data ?? []).length > 0 && (
            <div className="pt-2">
              <div className="mb-1 text-xs font-medium text-muted-foreground">{t("customers.collectionHistory")}</div>
              <div className="space-y-1">
                {(collections.data ?? []).map((c2: any) => (
                  <div key={c2.id} className="flex justify-between rounded border p-2 text-xs">
                    <span>{new Date(c2.collected_at).toLocaleString()}</span>
                    <span>{c2.product?.name} × {formatNumber(Number(c2.quantity), 2)}{c2.overridden && " ⚠"}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <PaymentInline customerId={id} name={c.name} onDone={() => { setPayOpen(false); qc.invalidateQueries(); }} />
      </Dialog>
      <Dialog open={collectOpen} onOpenChange={setCollectOpen}>
        {activeSub && <CollectionInline sub={activeSub} currency={currency} onDone={() => { setCollectOpen(false); qc.invalidateQueries(); }} />}
      </Dialog>
      <Dialog open={renewOpen} onOpenChange={setRenewOpen}>
        {activeSub && <RenewInline sub={activeSub} onDone={() => { setRenewOpen(false); qc.invalidateQueries(); }} />}
      </Dialog>
      <Dialog open={subOpen} onOpenChange={setSubOpen}>
        <SubscriptionInline customerId={id} businessId={business?.id} onDone={() => { setSubOpen(false); qc.invalidateQueries(); }} />
      </Dialog>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <Card><CardContent className="p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={"mt-1 text-lg font-semibold " + (tone === "warn" ? "text-warning" : "")}>{value}</div>
    </CardContent></Card>
  );
}

function Empty() {
  const { t } = useTranslation();
  return <div className="text-sm text-muted-foreground">{t("common.empty")}</div>;
}

function PaymentInline({ customerId, name, onDone }: { customerId: string; name: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  async function save() {
    const n = Number(amount);
    if (!n || n <= 0) return;
    setSaving(true);
    const { error } = await supabase.rpc("record_payment", { p_customer_id: customerId, p_amount: n, p_note: note || undefined });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("customers.paymentRecorded"));
    onDone();
  }
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{t("customers.recordPayment")} — {name}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>{t("common.amount")}</Label><Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></div>
        <div><Label>{t("common.note")}</Label><Input value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      <DialogFooter><Button className="w-full" onClick={save} disabled={!amount || saving}>{t("common.save")}</Button></DialogFooter>
    </DialogContent>
  );
}

function CollectionInline({ sub, currency, onDone }: { sub: any; currency: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [qty, setQty] = useState(String(sub.daily_quantity));
  const [override, setOverride] = useState(false);
  const [saving, setSaving] = useState(false);
  const cost = Number(qty || 0) * Number(sub.product?.selling_price ?? 0);
  const exceeds = cost > Number(sub.remaining_amount);
  async function save() {
    setSaving(true);
    const { error } = await supabase.rpc("record_collection", { p_subscription_id: sub.id, p_quantity: Number(qty), p_override: override });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("customers.collectionRecorded"));
    onDone();
  }
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{t("customers.recordCollection")} — {sub.product?.name}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>{t("common.quantity")}</Label><Input type="number" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div className="text-xs text-muted-foreground">
          {t("customers.cost")}: {formatCurrency(cost, currency)} · {t("customers.remaining")}: {formatCurrency(Number(sub.remaining_amount), currency)}
        </div>
        {exceeds && (
          <label className="flex items-center gap-2 text-xs text-warning">
            <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
            {t("customers.overrideLimit")}
          </label>
        )}
      </div>
      <DialogFooter><Button className="w-full" onClick={save} disabled={saving || !qty || (exceeds && !override)}>{t("common.confirm")}</Button></DialogFooter>
    </DialogContent>
  );
}

function RenewInline({ sub, onDone }: { sub: any; onDone: () => void }) {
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
      <DialogFooter><Button className="w-full" onClick={save} disabled={saving || !amount}>{t("common.save")}</Button></DialogFooter>
    </DialogContent>
  );
}

function SubscriptionInline({ customerId, businessId, onDone }: { customerId: string; businessId?: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [productId, setProductId] = useState("");
  const [daily, setDaily] = useState("1");
  const [amount, setAmount] = useState("");
  const [period, setPeriod] = useState("30");
  const [saving, setSaving] = useState(false);

  const products = useQuery({
    queryKey: ["products", "active"],
    queryFn: async () => (await supabase.from("products").select("id, name, unit").eq("is_active", true).order("name")).data ?? [],
  });

  async function save() {
    if (!productId || !businessId) return;
    setSaving(true);
    const { error } = await supabase.from("subscriptions").insert({
      business_id: businessId, customer_id: customerId, product_id: productId,
      daily_quantity: Number(daily), prepaid_amount: Number(amount), remaining_amount: Number(amount),
      period_days: Number(period), status: "active",
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.success"));
    onDone();
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{t("customers.startSubscription")}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div>
          <Label>{t("inventory.name")}</Label>
          <Select value={productId} onValueChange={setProductId}>
            <SelectTrigger><SelectValue placeholder={t("sales.selectProduct")} /></SelectTrigger>
            <SelectContent>
              {(products.data ?? []).map((p: any) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div><Label>{t("customers.dailyQty")}</Label><Input type="number" step="0.01" value={daily} onChange={(e) => setDaily(e.target.value)} /></div>
        <div><Label>{t("customers.prepaidAmount")}</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div><Label>{t("customers.periodDays")}</Label><Input type="number" value={period} onChange={(e) => setPeriod(e.target.value)} /></div>
      </div>
      <DialogFooter><Button className="w-full" onClick={save} disabled={saving || !productId || !amount}>{t("common.save")}</Button></DialogFooter>
    </DialogContent>
  );
}