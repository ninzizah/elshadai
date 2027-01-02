import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Factory, Plus, RotateCcw, Trash2 } from "lucide-react";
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

export const Route = createFileRoute("/_authenticated/cooperative_/production")({
  head: () => ({
    meta: [
      { title: "Production & services — Elshadai" },
      {
        name: "description",
        content:
          "Processing batches, finished goods sales and member service fees, posted to the financial ledger.",
      },
    ],
  }),
  component: CoopProductionPage,
});

const rpc = (name: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      n: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);

type ServiceType = {
  id: string;
  name: string;
  fee: number;
  is_active: boolean;
};
type ServiceFee = {
  id: string;
  member_id: string;
  service_type_id: string;
  amount: number;
  deduct_from_produce: boolean;
  payment_method: string | null;
  reference_no: string | null;
  service_date: string;
  voided_at: string | null;
  voided_reason: string | null;
};
type Delivery = {
  id: string;
  member_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  voided_at: string | null;
};
type Product = { id: string; name: string; unit: string };
type ProductionInput = { id: string; delivery_id: string; quantity: number; unit_price: number };
type Batch = {
  id: string;
  name: string;
  output_unit: string;
  output_quantity: number;
  total_cost: number;
  unit_cost: number;
  quantity_sold: number;
  production_date: string;
  voided_at: string | null;
  voided_reason: string | null;
};
type FinishedSale = {
  id: string;
  batch_id: string;
  quantity: number;
  unit_price: number;
  amount: number;
  cost_amount: number;
  payment_method: string;
  reference_no: string | null;
  sale_date: string;
  voided_at: string | null;
  voided_reason: string | null;
};

const emptyService = { name: "", fee: "" };
const emptyFee = {
  payment_method: "cash",
  reference_no: "",
  service_date: "",
  note: "",
};
const emptyBatch = {
  name: "",
  output_unit: "",
  output_quantity: "",
  production_date: "",
  note: "",
};
const emptySale = {
  quantity: "",
  unit_price: "",
  payment_method: "cash",
  reference_no: "",
  sale_date: "",
  note: "",
};

function CoopProductionPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const canManage = !!me?.isManager;

  const [serviceForm, setServiceForm] = useState(emptyService);
  const [feeMember, setFeeMember] = useState("");
  const [feeService, setFeeService] = useState("");
  const [feeDeduct, setFeeDeduct] = useState(false);
  const [feeForm, setFeeForm] = useState(emptyFee);
  const [batchForm, setBatchForm] = useState(emptyBatch);
  const [inputs, setInputs] = useState<{ delivery_id: string; quantity: string }[]>([]);
  const [saleBatch, setSaleBatch] = useState("");
  const [saleForm, setSaleForm] = useState(emptySale);
  const [saving, setSaving] = useState(false);
  const [reversing, setReversing] = useState<{
    kind: "fee" | "batch" | "sale";
    id: string;
  } | null>(null);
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

  const services = useQuery({
    queryKey: ["coop-service-types"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_service_types")
        .select("id,name,fee,is_active")
        .order("name");
      if (error) throw error;
      return (data ?? []) as ServiceType[];
    },
  });

  const fees = useQuery({
    queryKey: ["coop-service-fees"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_service_fees")
        .select(
          "id,member_id,service_type_id,amount,deduct_from_produce,payment_method,reference_no,service_date,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as ServiceFee[];
    },
  });

  const products = useQuery({
    queryKey: ["coop-delivery-products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_delivery_products")
        .select("id,name,unit")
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
        .select("id,member_id,product_id,quantity,unit_price,voided_at")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Delivery[];
    },
  });

  const batches = useQuery({
    queryKey: ["coop-production-batches"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_production_batches")
        .select(
          "id,name,output_unit,output_quantity,total_cost,unit_cost,quantity_sold,production_date,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Batch[];
    },
  });

  const productionInputs = useQuery({
    queryKey: ["coop-production-inputs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_production_inputs")
        .select("id,delivery_id,quantity,unit_price");
      if (error) throw error;
      return (data ?? []) as ProductionInput[];
    },
  });

  const sales = useQuery({
    queryKey: ["coop-finished-sales"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_finished_sales")
        .select(
          "id,batch_id,quantity,unit_price,amount,cost_amount,payment_method,reference_no,sale_date,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as FinishedSale[];
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["coop-service-fees"] });
    qc.invalidateQueries({ queryKey: ["coop-production-batches"] });
    qc.invalidateQueries({ queryKey: ["coop-production-inputs"] });
    qc.invalidateQueries({ queryKey: ["coop-finished-sales"] });
    qc.invalidateQueries({ queryKey: ["coop-deliveries"] });
  };

  const consumedByDelivery = (deliveryId: string) =>
    (productionInputs.data ?? [])
      .filter((i) => i.delivery_id === deliveryId)
      .reduce((sum, i) => sum + Number(i.quantity), 0);

  const availableDeliveries = (deliveries.data ?? []).filter(
    (d) => !d.voided_at && d.quantity - consumedByDelivery(d.id) > 0,
  );
  const deliveryLabel = (d: Delivery) => {
    const p = (products.data ?? []).find((x) => x.id === d.product_id);
    return `${memberName(d.member_id)} — ${p?.name ?? d.product_id.slice(0, 8)} (${(d.quantity - consumedByDelivery(d.id)).toFixed(2)} ${p?.unit ?? ""})`;
  };
  const serviceName = (id: string) =>
    (services.data ?? []).find((s) => s.id === id)?.name ?? id.slice(0, 8);
  const batchName = (id: string) =>
    (batches.data ?? []).find((b) => b.id === id)?.name ?? id.slice(0, 8);

  const batchCost = inputs.reduce((sum, row) => {
    const d = (deliveries.data ?? []).find((x) => x.id === row.delivery_id);
    return sum + Number(row.quantity || 0) * Number(d?.unit_price ?? 0);
  }, 0);

  async function saveService() {
    setSaving(true);
    const { error } = await rpc("coop_set_service_type", {
      p_name: serviceForm.name.trim(),
      p_fee: Number(serviceForm.fee),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.productionPage.serviceSaved"));
    setServiceForm(emptyService);
    qc.invalidateQueries({ queryKey: ["coop-service-types"] });
  }

  async function chargeFee() {
    if (!feeMember || !feeService)
      return toast.error(t("cooperative.productionPage.selectMemberService"));
    setSaving(true);
    const { error } = await rpc("coop_charge_service_fee", {
      p_member_id: feeMember,
      p_service_type_id: feeService,
      p_deduct_from_produce: feeDeduct,
      p_payment_method: feeDeduct ? null : feeForm.payment_method,
      p_reference_no: feeForm.reference_no.trim() || null,
      p_service_date: feeForm.service_date || null,
      p_note: feeForm.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.productionPage.feeRecorded"));
    setFeeForm(emptyFee);
    invalidate();
  }

  async function recordProduction() {
    if (inputs.length === 0) return toast.error(t("cooperative.productionPage.addInput"));
    setSaving(true);
    const { error } = await rpc("coop_record_production", {
      p_name: batchForm.name.trim(),
      p_output_unit: batchForm.output_unit.trim(),
      p_output_quantity: Number(batchForm.output_quantity),
      p_input_deliveries: inputs.map((i) => ({
        delivery_id: i.delivery_id,
        quantity: Number(i.quantity),
      })),
      p_production_date: batchForm.production_date || null,
      p_note: batchForm.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.productionPage.batchRecorded"));
    setBatchForm(emptyBatch);
    setInputs([]);
    invalidate();
  }

  async function sellFinished() {
    if (!saleBatch) return toast.error(t("cooperative.productionPage.selectBatch"));
    setSaving(true);
    const { error } = await rpc("coop_sell_finished", {
      p_batch_id: saleBatch,
      p_quantity: Number(saleForm.quantity),
      p_unit_price: Number(saleForm.unit_price),
      p_payment_method: saleForm.payment_method,
      p_reference_no: saleForm.reference_no.trim() || null,
      p_sale_date: saleForm.sale_date || null,
      p_note: saleForm.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.productionPage.saleRecorded"));
    setSaleForm(emptySale);
    invalidate();
  }

  async function reverse() {
    if (!reversing) return;
    setSaving(true);
    const fn =
      reversing.kind === "fee"
        ? "coop_reverse_service_fee"
        : reversing.kind === "batch"
          ? "coop_reverse_production"
          : "coop_reverse_finished_sale";
    const { error } = await rpc(fn, {
      [`p_${reversing.kind}_id`]: reversing.id,
      p_reason: reason.trim(),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.productionPage.reversed"));
    setReversing(null);
    setReason("");
    invalidate();
  }

  const selectedBatch = (batches.data ?? []).find((b) => b.id === saleBatch);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("cooperative.production")}</h1>
          <p className="text-sm text-muted-foreground">{t("cooperative.productionDesc")}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/finance">{t("nav.finance")}</Link>
        </Button>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Factory className="h-4 w-4" /> {t("cooperative.productionPage.services")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            {(services.data ?? []).map((s) => (
              <div key={s.id} className="rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{s.name}</span>
                  <Badge variant={s.is_active ? "default" : "secondary"} className="text-[10px]">
                    {s.is_active
                      ? t("cooperative.agriPage.active")
                      : t("cooperative.agriPage.inactive")}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatCurrency(Number(s.fee), currency)}
                </p>
              </div>
            ))}
          </div>
          {canManage && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label>{t("cooperative.productionPage.serviceName")}</Label>
                <Input
                  value={serviceForm.name}
                  onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })}
                  className="w-44"
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.productionPage.fee")}</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={serviceForm.fee}
                  onChange={(e) => setServiceForm({ ...serviceForm, fee: e.target.value })}
                  className="w-32"
                />
              </div>
              <Button onClick={saveService} disabled={saving} className="gap-1">
                <Plus className="h-4 w-4" /> {t("cooperative.productionPage.saveService")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("cooperative.productionPage.chargeFee")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>{t("cooperative.sharesPage.member")}</Label>
              <Select value={feeMember} onValueChange={setFeeMember}>
                <SelectTrigger>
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
            <div className="space-y-1">
              <Label>{t("cooperative.productionPage.service")}</Label>
              <Select value={feeService} onValueChange={setFeeService}>
                <SelectTrigger>
                  <SelectValue placeholder={t("cooperative.productionPage.selectService")} />
                </SelectTrigger>
                <SelectContent>
                  {(services.data ?? [])
                    .filter((s) => s.is_active)
                    .map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name} ({formatCurrency(Number(s.fee), currency)})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="fee-deduct"
                type="checkbox"
                checked={feeDeduct}
                onChange={(e) => setFeeDeduct(e.target.checked)}
              />
              <Label htmlFor="fee-deduct">{t("cooperative.productionPage.deductProduce")}</Label>
            </div>
            {!feeDeduct && (
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.method")}</Label>
                <Select
                  value={feeForm.payment_method}
                  onValueChange={(v) => setFeeForm({ ...feeForm, payment_method: v })}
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
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.date")}</Label>
                <Input
                  type="date"
                  value={feeForm.service_date}
                  onChange={(e) => setFeeForm({ ...feeForm, service_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.reference")}</Label>
                <Input
                  value={feeForm.reference_no}
                  onChange={(e) => setFeeForm({ ...feeForm, reference_no: e.target.value })}
                />
              </div>
            </div>
            {canManage && (
              <Button onClick={chargeFee} disabled={saving} className="gap-2">
                <Plus className="h-4 w-4" /> {t("cooperative.productionPage.chargeFee")}
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("cooperative.productionPage.sellFinished")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>{t("cooperative.productionPage.batch")}</Label>
              <Select value={saleBatch} onValueChange={setSaleBatch}>
                <SelectTrigger>
                  <SelectValue placeholder={t("cooperative.productionPage.selectBatch")} />
                </SelectTrigger>
                <SelectContent>
                  {(batches.data ?? [])
                    .filter((b) => !b.voided_at && b.output_quantity - b.quantity_sold > 0)
                    .map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} ({(b.output_quantity - b.quantity_sold).toFixed(2)} {b.output_unit}
                        )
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
                  value={saleForm.quantity}
                  onChange={(e) => setSaleForm({ ...saleForm, quantity: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.productionPage.unitPrice")}</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={saleForm.unit_price}
                  onChange={(e) => setSaleForm({ ...saleForm, unit_price: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.method")}</Label>
                <Select
                  value={saleForm.payment_method}
                  onValueChange={(v) => setSaleForm({ ...saleForm, payment_method: v })}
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
                  value={saleForm.sale_date}
                  onChange={(e) => setSaleForm({ ...saleForm, sale_date: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("cooperative.sharesPage.reference")}</Label>
              <Input
                value={saleForm.reference_no}
                onChange={(e) => setSaleForm({ ...saleForm, reference_no: e.target.value })}
              />
            </div>
            {selectedBatch && saleForm.quantity && saleForm.unit_price && (
              <p className="text-sm font-medium">
                {t("cooperative.sharesPage.total")}:{" "}
                {formatCurrency(Number(saleForm.quantity) * Number(saleForm.unit_price), currency)}
                {" · "}
                {t("cooperative.productionPage.cost")}:{" "}
                {formatCurrency(
                  Number(saleForm.quantity) * Number(selectedBatch.unit_cost),
                  currency,
                )}
              </p>
            )}
            {canManage && (
              <Button onClick={sellFinished} disabled={saving} className="gap-2">
                <Plus className="h-4 w-4" /> {t("cooperative.productionPage.sellFinished")}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("cooperative.productionPage.recordProduction")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>{t("cooperative.productionPage.batchName")}</Label>
              <Input
                value={batchForm.name}
                onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{t("cooperative.agriPage.unit")}</Label>
              <Input
                value={batchForm.output_unit}
                onChange={(e) => setBatchForm({ ...batchForm, output_unit: e.target.value })}
                placeholder={t("cooperative.agriPage.unitHint")}
              />
            </div>
            <div className="space-y-1">
              <Label>{t("cooperative.productionPage.outputQuantity")}</Label>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={batchForm.output_quantity}
                onChange={(e) => setBatchForm({ ...batchForm, output_quantity: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t("cooperative.productionPage.inputs")}</Label>
            {inputs.map((row, index) => (
              <div key={index} className="flex flex-wrap items-end gap-2">
                <div className="flex-1 space-y-1">
                  <Select
                    value={row.delivery_id}
                    onValueChange={(v) =>
                      setInputs(inputs.map((x, i) => (i === index ? { ...x, delivery_id: v } : x)))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("cooperative.productionPage.selectDelivery")} />
                    </SelectTrigger>
                    <SelectContent>
                      {availableDeliveries.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {deliveryLabel(d)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("cooperative.agriPage.quantity")}</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={row.quantity}
                    onChange={(e) =>
                      setInputs(
                        inputs.map((x, i) =>
                          i === index ? { ...x, quantity: e.target.value } : x,
                        ),
                      )
                    }
                    className="w-28"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setInputs(inputs.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {canManage && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setInputs([...inputs, { delivery_id: "", quantity: "" }])}
                className="gap-1"
              >
                <Plus className="h-3 w-3" /> {t("cooperative.productionPage.addInput")}
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("cooperative.agriPage.date")}</Label>
              <Input
                type="date"
                value={batchForm.production_date}
                onChange={(e) => setBatchForm({ ...batchForm, production_date: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{t("common.note")}</Label>
              <Input
                value={batchForm.note}
                onChange={(e) => setBatchForm({ ...batchForm, note: e.target.value })}
              />
            </div>
          </div>
          <p className="text-sm font-medium">
            {t("cooperative.productionPage.cost")}: {formatCurrency(batchCost, currency)}
          </p>
          {canManage && (
            <Button onClick={recordProduction} disabled={saving} className="gap-2">
              <Plus className="h-4 w-4" /> {t("cooperative.productionPage.recordProduction")}
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("cooperative.productionPage.batches")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {(batches.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("cooperative.agriPage.date")}</th>
                  <th className="p-2">{t("cooperative.productionPage.batchName")}</th>
                  <th className="p-2 text-right">
                    {t("cooperative.productionPage.outputQuantity")}
                  </th>
                  <th className="p-2 text-right">{t("cooperative.productionPage.cost")}</th>
                  <th className="p-2 text-right">{t("cooperative.productionPage.unitCost")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                  {canManage && <th className="p-2" />}
                </tr>
              </thead>
              <tbody>
                {(batches.data ?? []).map((b) => (
                  <tr key={b.id} className="border-t">
                    <td className="p-2 whitespace-nowrap">{b.production_date}</td>
                    <td className="p-2 whitespace-nowrap">{b.name}</td>
                    <td className="p-2 text-right">
                      {b.quantity_sold} / {b.output_quantity} {b.output_unit}
                    </td>
                    <td className="p-2 text-right font-medium">
                      {formatCurrency(Number(b.total_cost), currency)}
                    </td>
                    <td className="p-2 text-right">
                      {formatCurrency(Number(b.unit_cost), currency)}
                    </td>
                    <td className="p-2">
                      {b.voided_at ? (
                        <Badge variant="secondary" title={b.voided_reason ?? ""}>
                          {t("cooperative.sharesPage.reversed")}
                        </Badge>
                      ) : (
                        <Badge>{t("cooperative.sharesPage.active")}</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="p-2">
                        {!b.voided_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReversing({ kind: "batch", id: b.id });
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

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("cooperative.productionPage.serviceFees")}
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {(fees.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2">{t("cooperative.agriPage.date")}</th>
                    <th className="p-2">{t("cooperative.sharesPage.member")}</th>
                    <th className="p-2">{t("cooperative.productionPage.service")}</th>
                    <th className="p-2 text-right">{t("cooperative.sharesPage.amount")}</th>
                    <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                    {canManage && <th className="p-2" />}
                  </tr>
                </thead>
                <tbody>
                  {(fees.data ?? []).map((f) => (
                    <tr key={f.id} className="border-t">
                      <td className="p-2 whitespace-nowrap">{f.service_date}</td>
                      <td className="p-2 whitespace-nowrap">{memberName(f.member_id)}</td>
                      <td className="p-2 whitespace-nowrap">
                        {serviceName(f.service_type_id)}
                        {f.deduct_from_produce && (
                          <span className="block text-[10px] text-muted-foreground">
                            {t("cooperative.productionPage.deductProduce")}
                          </span>
                        )}
                      </td>
                      <td className="p-2 text-right font-medium">
                        {formatCurrency(Number(f.amount), currency)}
                      </td>
                      <td className="p-2">
                        {f.voided_at ? (
                          <Badge variant="secondary" title={f.voided_reason ?? ""}>
                            {t("cooperative.sharesPage.reversed")}
                          </Badge>
                        ) : (
                          <Badge>{t("cooperative.sharesPage.active")}</Badge>
                        )}
                      </td>
                      {canManage && (
                        <td className="p-2">
                          {!f.voided_at && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setReversing({ kind: "fee", id: f.id });
                                setReason("");
                              }}
                              className="gap-1"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {t("cooperative.sharesPage.reverse")}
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
            <CardTitle className="text-base">
              {t("cooperative.productionPage.finishedSales")}
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {(sales.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2">{t("cooperative.agriPage.date")}</th>
                    <th className="p-2">{t("cooperative.productionPage.batch")}</th>
                    <th className="p-2 text-right">{t("cooperative.agriPage.quantity")}</th>
                    <th className="p-2 text-right">{t("cooperative.sharesPage.amount")}</th>
                    <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                    {canManage && <th className="p-2" />}
                  </tr>
                </thead>
                <tbody>
                  {(sales.data ?? []).map((s) => (
                    <tr key={s.id} className="border-t">
                      <td className="p-2 whitespace-nowrap">{s.sale_date}</td>
                      <td className="p-2 whitespace-nowrap">{batchName(s.batch_id)}</td>
                      <td className="p-2 text-right">{s.quantity}</td>
                      <td className="p-2 text-right font-medium">
                        {formatCurrency(Number(s.amount), currency)}
                      </td>
                      <td className="p-2">
                        {s.voided_at ? (
                          <Badge variant="secondary" title={s.voided_reason ?? ""}>
                            {t("cooperative.sharesPage.reversed")}
                          </Badge>
                        ) : (
                          <Badge>{t("cooperative.sharesPage.active")}</Badge>
                        )}
                      </td>
                      {canManage && (
                        <td className="p-2">
                          {!s.voided_at && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setReversing({ kind: "sale", id: s.id });
                                setReason("");
                              }}
                              className="gap-1"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {t("cooperative.sharesPage.reverse")}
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
      </div>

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
