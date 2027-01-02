import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sprout, Plus, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import { formatCurrency } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/cooperative_/agri")({
  head: () => ({
    meta: [
      { title: "Agriculture & dairy — Elshadai" },
      {
        name: "description",
        content: "Member produce deliveries and payments, posted to the financial ledger.",
      },
    ],
  }),
  component: CoopAgriPage,
});

const rpc = (name: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      n: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);

type Product = {
  id: string;
  name: string;
  unit: string;
  price_per_unit: number;
  is_active: boolean;
};
type Delivery = {
  id: string;
  member_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  amount: number;
  delivery_date: string;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};
type Payment = {
  id: string;
  member_id: string;
  amount: number;
  payment_method: string;
  reference_no: string | null;
  payment_date: string;
  voided_at: string | null;
  voided_reason: string | null;
};

const emptyProduct = { name: "", unit: "", price: "" };
const emptyDelivery = { quantity: "", delivery_date: "", note: "" };
const emptyPayment = {
  amount: "",
  payment_method: "cash",
  reference_no: "",
  payment_date: "",
  note: "",
};

function CoopAgriPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const canManage = !!me?.isManager;

  const [selectedMember, setSelectedMember] = useState("");
  const [productForm, setProductForm] = useState(emptyProduct);
  const [deliveryProduct, setDeliveryProduct] = useState("");
  const [deliveryForm, setDeliveryForm] = useState(emptyDelivery);
  const [paymentForm, setPaymentForm] = useState(emptyPayment);
  const [saving, setSaving] = useState(false);
  const [reversing, setReversing] = useState<{ kind: "delivery" | "payment"; id: string } | null>(
    null,
  );
  const [reason, setReason] = useState("");

  const members = useQuery({
    queryKey: ["coop-members"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_members")
        .select("id, member_number, full_name, status")
        .order("member_number");
      if (error) throw error;
      return (data ?? []) as {
        id: string;
        member_number: string;
        full_name: string;
        status: string;
      }[];
    },
  });
  const memberName = (id: string) =>
    (members.data ?? []).find((m) => m.id === id)?.full_name ?? id.slice(0, 8);

  const products = useQuery({
    queryKey: ["coop-delivery-products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_delivery_products")
        .select("id,name,unit,price_per_unit,is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Product[];
    },
  });

  const deliveries = useQuery({
    queryKey: ["coop-deliveries"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_deliveries")
        .select(
          "id,member_id,product_id,quantity,unit_price,amount,delivery_date,note,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Delivery[];
    },
  });

  const payments = useQuery({
    queryKey: ["coop-delivery-payments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_delivery_payments")
        .select(
          "id,member_id,amount,payment_method,reference_no,payment_date,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Payment[];
    },
  });

  const payable = useQuery({
    queryKey: ["coop-payable", selectedMember],
    enabled: !!selectedMember,
    queryFn: async () => {
      const { data, error } = await rpc("coop_member_payable_balance", {
        p_member_id: selectedMember,
      });
      if (error) throw new Error(error.message);
      return Number(data ?? 0);
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["coop-deliveries"] });
    qc.invalidateQueries({ queryKey: ["coop-delivery-payments"] });
    qc.invalidateQueries({ queryKey: ["coop-payable"] });
  };

  async function saveProduct() {
    setSaving(true);
    const { error } = await rpc("coop_set_delivery_product", {
      p_name: productForm.name.trim(),
      p_unit: productForm.unit.trim(),
      p_price_per_unit: Number(productForm.price),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.agriPage.productSaved"));
    setProductForm(emptyProduct);
    qc.invalidateQueries({ queryKey: ["coop-delivery-products"] });
  }

  async function recordDelivery() {
    if (!selectedMember || !deliveryProduct)
      return toast.error(t("cooperative.agriPage.selectMemberProduct"));
    setSaving(true);
    const { error } = await rpc("coop_record_delivery", {
      p_member_id: selectedMember,
      p_product_id: deliveryProduct,
      p_quantity: Number(deliveryForm.quantity),
      p_delivery_date: deliveryForm.delivery_date || null,
      p_note: deliveryForm.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.agriPage.deliveryRecorded"));
    setDeliveryForm(emptyDelivery);
    invalidate();
  }

  async function payMember() {
    if (!selectedMember) return toast.error(t("cooperative.agriPage.selectMember"));
    setSaving(true);
    const { error } = await rpc("coop_pay_member", {
      p_member_id: selectedMember,
      p_amount: Number(paymentForm.amount),
      p_payment_method: paymentForm.payment_method,
      p_reference_no: paymentForm.reference_no.trim() || null,
      p_payment_date: paymentForm.payment_date || null,
      p_note: paymentForm.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.agriPage.paymentRecorded"));
    setPaymentForm(emptyPayment);
    invalidate();
  }

  async function reverse() {
    if (!reversing) return;
    setSaving(true);
    const fn =
      reversing.kind === "delivery" ? "coop_reverse_delivery" : "coop_reverse_delivery_payment";
    const { error } = await rpc(fn, {
      [`p_${reversing.kind}_id`]: reversing.id,
      p_reason: reason.trim(),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.agriPage.reversed"));
    setReversing(null);
    setReason("");
    invalidate();
  }

  const currentProduct = (products.data ?? []).find((p) => p.id === deliveryProduct);
  const deliveryTotal =
    Number(deliveryForm.quantity || 0) * Number(currentProduct?.price_per_unit ?? 0);
  const productLabel = (id: string) => {
    const p = (products.data ?? []).find((x) => x.id === id);
    return p ? `${p.name} (${p.unit})` : id.slice(0, 8);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("cooperative.agri")}</h1>
          <p className="text-sm text-muted-foreground">{t("cooperative.agriDesc")}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/finance">{t("nav.finance")}</Link>
        </Button>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sprout className="h-4 w-4" /> {t("cooperative.agriPage.products")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            {(products.data ?? []).map((p) => (
              <div key={p.id} className="rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{p.name}</span>
                  <Badge variant={p.is_active ? "default" : "secondary"} className="text-[10px]">
                    {p.is_active
                      ? t("cooperative.agriPage.active")
                      : t("cooperative.agriPage.inactive")}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatCurrency(Number(p.price_per_unit), currency)} / {p.unit}
                </p>
              </div>
            ))}
          </div>
          {canManage && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.productName")}</Label>
                <Input
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  className="w-40"
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.unit")}</Label>
                <Input
                  value={productForm.unit}
                  onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}
                  placeholder={t("cooperative.agriPage.unitHint")}
                  className="w-28"
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.pricePerUnit")}</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={productForm.price}
                  onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                  className="w-32"
                />
              </div>
              <Button onClick={saveProduct} disabled={saving} className="gap-1">
                <Plus className="h-4 w-4" /> {t("cooperative.agriPage.saveProduct")}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t("cooperative.agriPage.priceHint")}</p>
        </CardContent>
      </Card>

      <div className="space-y-1">
        <Label>{t("cooperative.sharesPage.member")}</Label>
        <Select value={selectedMember} onValueChange={setSelectedMember}>
          <SelectTrigger className="max-w-md">
            <SelectValue placeholder={t("cooperative.sharesPage.selectMember")} />
          </SelectTrigger>
          <SelectContent>
            {(members.data ?? []).map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.member_number} — {m.full_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {selectedMember && (
        <Card>
          <CardContent className="p-4 text-sm">
            {t("cooperative.agriPage.owedToMember")}:{" "}
            <span className="text-lg font-bold">{formatCurrency(payable.data ?? 0, currency)}</span>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("cooperative.agriPage.recordDelivery")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>{t("cooperative.agriPage.product")}</Label>
              <Select value={deliveryProduct} onValueChange={setDeliveryProduct}>
                <SelectTrigger>
                  <SelectValue placeholder={t("cooperative.agriPage.selectProduct")} />
                </SelectTrigger>
                <SelectContent>
                  {(products.data ?? [])
                    .filter((p) => p.is_active)
                    .map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({formatCurrency(Number(p.price_per_unit), currency)} / {p.unit})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.quantity")}</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={deliveryForm.quantity}
                  onChange={(e) => setDeliveryForm({ ...deliveryForm, quantity: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.date")}</Label>
                <Input
                  type="date"
                  value={deliveryForm.delivery_date}
                  onChange={(e) =>
                    setDeliveryForm({ ...deliveryForm, delivery_date: e.target.value })
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("common.note")}</Label>
              <Input
                value={deliveryForm.note}
                onChange={(e) => setDeliveryForm({ ...deliveryForm, note: e.target.value })}
              />
            </div>
            {currentProduct && (
              <p className="text-sm font-medium">
                {t("cooperative.sharesPage.total")}: {formatCurrency(deliveryTotal, currency)}
              </p>
            )}
            {canManage && (
              <Button onClick={recordDelivery} disabled={saving} className="gap-2">
                <Plus className="h-4 w-4" /> {t("cooperative.agriPage.recordDelivery")}
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("cooperative.agriPage.payMember")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.amount")}</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.method")}</Label>
                <Select
                  value={paymentForm.payment_method}
                  onValueChange={(v) => setPaymentForm({ ...paymentForm, payment_method: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">{t("payment.cash")}</SelectItem>
                    <SelectItem value="mtn_momo">{t("payment.mtn_momo")}</SelectItem>
                    <SelectItem value="airtel_money">{t("payment.airtel_money")}</SelectItem>
                    <SelectItem value="bank">{t("payment.bank")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.date")}</Label>
                <Input
                  type="date"
                  value={paymentForm.payment_date}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.reference")}</Label>
                <Input
                  value={paymentForm.reference_no}
                  onChange={(e) => setPaymentForm({ ...paymentForm, reference_no: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("common.note")}</Label>
              <Input
                value={paymentForm.note}
                onChange={(e) => setPaymentForm({ ...paymentForm, note: e.target.value })}
              />
            </div>
            {canManage && (
              <Button onClick={payMember} disabled={saving} className="gap-2">
                <Plus className="h-4 w-4" /> {t("cooperative.agriPage.payMember")}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("cooperative.agriPage.deliveries")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {(deliveries.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("cooperative.agriPage.date")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.member")}</th>
                  <th className="p-2">{t("cooperative.agriPage.product")}</th>
                  <th className="p-2 text-right">{t("cooperative.agriPage.quantity")}</th>
                  <th className="p-2 text-right">{t("cooperative.sharesPage.amount")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                  {canManage && <th className="p-2" />}
                </tr>
              </thead>
              <tbody>
                {(deliveries.data ?? []).map((d) => (
                  <tr key={d.id} className="border-t">
                    <td className="p-2 whitespace-nowrap">{d.delivery_date}</td>
                    <td className="p-2 whitespace-nowrap">{memberName(d.member_id)}</td>
                    <td className="p-2 whitespace-nowrap">{productLabel(d.product_id)}</td>
                    <td className="p-2 text-right">{d.quantity}</td>
                    <td className="p-2 text-right font-medium">
                      {formatCurrency(Number(d.amount), currency)}
                    </td>
                    <td className="p-2">
                      {d.voided_at ? (
                        <Badge variant="secondary" title={d.voided_reason ?? ""}>
                          {t("cooperative.sharesPage.reversed")}
                        </Badge>
                      ) : (
                        <Badge>{t("cooperative.sharesPage.active")}</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="p-2">
                        {!d.voided_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReversing({ kind: "delivery", id: d.id });
                              setReason("");
                            }}
                            className="gap-1"
                          >
                            <RotateCcw className="h-3 w-3" /> {t("cooperative.sharesPage.reverse")}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("cooperative.agriPage.payments")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {(payments.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("cooperative.agriPage.date")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.member")}</th>
                  <th className="p-2 text-right">{t("cooperative.sharesPage.amount")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.method")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.reference")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                  {canManage && <th className="p-2" />}
                </tr>
              </thead>
              <tbody>
                {(payments.data ?? []).map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="p-2 whitespace-nowrap">{p.payment_date}</td>
                    <td className="p-2 whitespace-nowrap">{memberName(p.member_id)}</td>
                    <td className="p-2 text-right font-medium">
                      {formatCurrency(Number(p.amount), currency)}
                    </td>
                    <td className="p-2 whitespace-nowrap">{t(`payment.${p.payment_method}`)}</td>
                    <td className="p-2">{p.reference_no ?? "—"}</td>
                    <td className="p-2">
                      {p.voided_at ? (
                        <Badge variant="secondary" title={p.voided_reason ?? ""}>
                          {t("cooperative.sharesPage.reversed")}
                        </Badge>
                      ) : (
                        <Badge>{t("cooperative.sharesPage.active")}</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="p-2">
                        {!p.voided_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReversing({ kind: "payment", id: p.id });
                              setReason("");
                            }}
                            className="gap-1"
                          >
                            <RotateCcw className="h-3 w-3" /> {t("cooperative.sharesPage.reverse")}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!reversing} onOpenChange={(o) => !o && setReversing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("cooperative.sharesPage.reverseTitle")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{t("cooperative.sharesPage.reason")}</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReversing(null)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={reverse} disabled={saving || !reason.trim()}>
              {t("cooperative.sharesPage.reverse")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
