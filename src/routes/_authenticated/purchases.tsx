import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Info, Plus, Trash2, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency, formatNumber } from "@/lib/format";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/purchases")({
  head: () => ({
    meta: [
      { title: "Inventory purchases — Elshadai" },
      { name: "description", content: "Record stock bought from suppliers. Purchases increase inventory value and reduce cash, without reducing profit." },
      { property: "og:title", content: "Inventory purchases — Elshadai" },
      { property: "og:description", content: "Record stock bought from suppliers and keep profit reporting accurate." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Purchases,
});

type Line = { product_id: string; product_name: string; quantity: number; unit_cost: number };

const NO_ACCOUNT = "__none__";

function todayIso() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function Purchases() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();

  const [purchaseDate, setPurchaseDate] = useState(todayIso());
  const [supplier, setSupplier] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [accountId, setAccountId] = useState<string>(NO_ACCOUNT);
  const [note, setNote] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [lines, setLines] = useState<Line[]>([]);

  const { data: paymentAccounts } = useActivePaymentAccounts();
  const methodAccounts = useMemo(
    () => paymentAccounts.filter((a) => a.method === paymentMethod),
    [paymentAccounts, paymentMethod],
  );
  const effectiveAccountId =
    accountId !== NO_ACCOUNT && methodAccounts.some((a) => a.id === accountId) ? accountId : null;

  const products = useQuery({
    queryKey: ["purchase-products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, unit, buying_price, quantity")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const purchases = useQuery({
    queryKey: ["inventory-purchases"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_purchases")
        .select("*, items:inventory_purchase_items(*)")
        .order("purchase_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  const suppliers = useMemo(
    () => Array.from(new Set((purchases.data ?? []).map((p: any) => p.supplier).filter(Boolean))) as string[],
    [purchases.data],
  );

  const total = lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0);

  function addLine() {
    const p = (products.data ?? []).find((x: any) => x.id === productId);
    const q = Number(qty);
    const c = Number(cost);
    if (!p) { toast.error(t("purchases.selectProduct")); return; }
    if (!q || q <= 0) { toast.error(t("purchases.invalidQty")); return; }
    if (!(c >= 0) || cost === "") { toast.error(t("purchases.invalidCost")); return; }
    setLines((l) => [...l, { product_id: p.id, product_name: p.name, quantity: q, unit_cost: c }]);
    setProductId(""); setQty(""); setCost("");
  }

  const save = useMutation({
    mutationFn: async () => {
      const pending: Line[] = [...lines];
      const p = (products.data ?? []).find((x: any) => x.id === productId);
      if (p && Number(qty) > 0 && cost !== "") {
        pending.push({ product_id: p.id, product_name: p.name, quantity: Number(qty), unit_cost: Number(cost) });
      }
      if (pending.length === 0) throw new Error(t("purchases.noItems"));
      if (!business?.id) throw new Error(t("common.error"));
      const { data, error } = await supabase.rpc("record_inventory_purchase", {
        p_items: pending.map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit_cost: l.unit_cost })),
        p_supplier: supplier.trim() || undefined,
        p_purchase_date: purchaseDate,
        p_payment_method: paymentMethod,
        p_note: note.trim() || undefined,
        p_payment_account_id: effectiveAccountId ?? undefined,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success(t("purchases.saved"));
      setLines([]); setProductId(""); setQty(""); setCost(""); setNote(""); setSupplier(""); setAccountId(NO_ACCOUNT);
      qc.invalidateQueries();
    },
    onError: (e: any) => toast.error(e?.message ?? t("common.error")),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("purchases.title")}</h1>

      <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>{t("purchases.explainer")}</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">{t("purchases.record")}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>{t("purchases.date")}</Label>
                <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </div>
              <div>
                <Label>{t("purchases.supplier")}</Label>
                <Input list="supplier-list" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder={t("common.optional")} maxLength={120} />
                <datalist id="supplier-list">
                  {suppliers.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
              <div>
                <Label>{t("purchases.paymentMethod")}</Label>
                <Select value={paymentMethod} onValueChange={(v) => { setPaymentMethod(v as PaymentMethod); setAccountId(NO_ACCOUNT); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {methodAccounts.length > 0 && (
                <div>
                  <Label>{t("accounts.exactAccount")}</Label>
                  <Select value={accountId} onValueChange={setAccountId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_ACCOUNT}>{t("accounts.notSpecified")}</SelectItem>
                      {methodAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <Label>{t("common.note")}</Label>
                <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
              </div>
            </div>

            <div className="rounded-md border p-3 space-y-3">
              <div className="text-sm font-medium">{t("purchases.productsPurchased")}</div>
              <div className="grid gap-2 sm:grid-cols-[1fr_90px_110px_auto] sm:items-end">
                <div>
                  <Label className="text-xs">{t("purchases.product")}</Label>
                  <Select
                    value={productId}
                    onValueChange={(v) => {
                      setProductId(v);
                      const p = (products.data ?? []).find((x: any) => x.id === v);
                      if (p && !cost) setCost(String(Number(p.buying_price) || ""));
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder={products.isLoading ? t("common.loading") : t("purchases.selectProduct")} /></SelectTrigger>
                    <SelectContent>
                      {(products.data ?? []).map((p: any) => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">{t("common.quantity")}</Label>
                  <Input type="number" min="0" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">{t("purchases.unitCost")}</Label>
                  <Input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} />
                </div>
                <Button type="button" variant="outline" onClick={addLine}><Plus className="h-4 w-4" /></Button>
              </div>

              {lines.length > 0 && (
                <ul className="space-y-1">
                  {lines.map((l, i) => (
                    <li key={i} className="flex items-center justify-between rounded border px-2 py-1 text-sm">
                      <span className="min-w-0 truncate">{l.product_name} × {formatNumber(l.quantity, 2)}</span>
                      <span className="flex items-center gap-2">
                        <span className="font-medium">{formatCurrency(l.quantity * l.unit_cost, currency)}</span>
                        <Button variant="ghost" size="icon" onClick={() => setLines((x) => x.filter((_, j) => j !== i))}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-center justify-between border-t pt-2 text-sm">
                <span className="text-muted-foreground">{t("purchases.totalCost")}</span>
                <span className="text-lg font-bold">{formatCurrency(total, currency)}</span>
              </div>
            </div>

            <Button className="w-full" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("purchases.save")}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">{t("purchases.recent")}</CardTitle></CardHeader>
          <CardContent>
            {purchases.isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("common.loading")}</div>
            ) : purchases.isError ? (
              <div className="text-sm text-destructive">{t("common.error")}</div>
            ) : (purchases.data ?? []).length === 0 ? (
              <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
            ) : (
              <ul className="space-y-2">
                {purchases.data!.map((p: any) => (
                  <li key={p.id} className="rounded border p-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{p.supplier || t("purchases.noSupplier")}</div>
                        <div className="text-xs text-muted-foreground">
                          {new Date(p.purchase_date).toLocaleDateString()} · {t(`payment.${p.payment_method}`, { defaultValue: t(`purchases.methods.${p.payment_method}`, { defaultValue: p.payment_method }) })}
                        </div>
                      </div>
                      <div className="font-medium">{formatCurrency(Number(p.total_cost), currency)}</div>
                    </div>
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      {(p.items ?? []).map((it: any) => (
                        <li key={it.id}>{it.product_name} × {formatNumber(Number(it.quantity), 2)} @ {formatCurrency(Number(it.unit_cost), currency)}</li>
                      ))}
                    </ul>
                    {p.note && <div className="mt-1 text-xs text-muted-foreground">{p.note}</div>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
