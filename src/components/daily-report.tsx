import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrency, formatNumber } from "@/lib/format";
import i18n, { LANG_LABELS, SUPPORTED_LANGS, type LangCode } from "@/lib/i18n";
import { useBusiness } from "@/hooks/useBusiness";
import { ChevronDown, ChevronUp, FileDown, AlertTriangle } from "lucide-react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

type DayState = {
  date: string;
  sales: number;
  cost_of_sales: number;
  expenses: number;
  profit: number;
  money_received: number;
  money_total: number;
  customer_credit: number;
  supplier_debts: number;
  inventory_value: number;
  sale_count: number;
  credit_sale_count: number;
  expense_count: number;
  produced: number;
  wasted: number;
};

type StockRow = { product_id: string; name: string; unit: string; quantity: number; value: number };
type ActivityRow = {
  sold_at: string;
  item_name: string;
  quantity: number;
  unit: string | null;
  amount: number;
  payment_method: string;
  department: string | null;
};

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function prevDay(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function DailyReport() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const [date, setDate] = useState(todayIso);
  const [lang, setLang] = useState<LangCode>(() => (i18n.language.slice(0, 2) as LangCode) || "en");
  const [showActivity, setShowActivity] = useState(false);
  const [showStock, setShowStock] = useState(false);

  // Wording of the report itself follows the chosen report language.
  const rt = useMemo(() => i18n.getFixedT(lang), [lang]);

  const day = useQuery({
    queryKey: ["day-state", date],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_day_state", { p_date: date });
      if (error) throw error;
      return (data ?? null) as DayState | null;
    },
  });

  const yesterday = useQuery({
    queryKey: ["day-state", prevDay(date)],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("business_day_state", { p_date: prevDay(date) });
      if (error) throw error;
      return (data ?? null) as DayState | null;
    },
  });

  const stock = useQuery({
    queryKey: ["day-stock", date],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("day_stock_position", { p_date: date });
      if (error) throw error;
      return (data ?? []) as StockRow[];
    },
  });

  const minLevels = useQuery({
    queryKey: ["product-min-levels"],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id, min_stock_level");
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 5 * 60_000,
  });

  const activity = useQuery({
    queryKey: ["day-activity", date],
    enabled: showActivity,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("day_sales_activity", { p_date: date });
      if (error) throw error;
      return (data ?? []) as ActivityRow[];
    },
  });

  const d = day.data;

  const happened = useMemo(() => {
    if (!d) return [];
    const out: string[] = [];
    if (d.sale_count) out.push(rt("reports.day.salesRecorded", { count: d.sale_count }));
    if (d.produced) out.push(rt("reports.day.producedItems", { qty: formatNumber(d.produced, 2) }));
    if (d.expense_count) out.push(rt("reports.day.expensesRecorded", { count: d.expense_count }));
    if (d.credit_sale_count) out.push(rt("reports.day.creditSales", { count: d.credit_sale_count }));
    if (d.wasted) out.push(rt("reports.day.wasteRecorded", { qty: formatNumber(d.wasted, 2) }));
    return out;
  }, [d, rt]);

  const lowStock = useMemo(() => {
    const mins = new Map((minLevels.data ?? []).map((p: any) => [p.id, Number(p.min_stock_level ?? 0)]));
    return (stock.data ?? []).filter((s) => {
      const min = mins.get(s.product_id) ?? 0;
      return min > 0 && Number(s.quantity) <= min;
    });
  }, [stock.data, minLevels.data]);

  const attention = useMemo(() => {
    if (!d) return [];
    const out: string[] = [];
    for (const s of lowStock.slice(0, 5)) {
      out.push(rt("reports.day.attentionLowStock", { name: s.name }));
    }
    const prev = yesterday.data;
    if (prev && d.customer_credit > prev.customer_credit) {
      out.push(
        rt("reports.day.attentionCredit", {
          amount: formatCurrency(d.customer_credit - prev.customer_credit, currency),
        }),
      );
    }
    if (d.wasted > 0) out.push(rt("reports.day.attentionWaste", { qty: formatNumber(d.wasted, 2) }));
    if (d.profit < 0) out.push(rt("reports.day.attentionLoss"));
    return out;
  }, [d, lowStock, yesterday.data, rt, currency]);

  function downloadPdf() {
    if (!d) return;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(`${business?.name ?? ""} — ${rt("reports.day.title")}`, 14, 20);
    doc.setFontSize(10);
    doc.text(date, 14, 27);

    autoTable(doc, {
      startY: 34,
      head: [[rt("reports.day.title"), ""]],
      body: [
        [rt("reports.salesTotal"), formatCurrency(d.sales, currency)],
        [rt("common.profit"), formatCurrency(d.profit, currency)],
        [rt("reports.expensesTotal"), formatCurrency(d.expenses, currency)],
        [rt("reports.day.moneyReceived"), formatCurrency(d.money_received, currency)],
        [rt("reports.day.customerCredit"), formatCurrency(d.customer_credit, currency)],
        [rt("reports.day.inventoryValue"), formatCurrency(d.inventory_value, currency)],
      ],
    });

    if (happened.length) {
      autoTable(doc, { head: [[rt("reports.day.happened")]], body: happened.map((h) => [h]) });
    }
    if (attention.length) {
      autoTable(doc, { head: [[rt("reports.day.attention")]], body: attention.map((a) => [a]) });
    }
    autoTable(doc, {
      head: [[rt("reports.day.stockTitle"), rt("inventory.stock"), rt("dashboard.inventoryValue")]],
      body: (stock.data ?? []).map((s) => [
        s.name,
        `${formatNumber(Number(s.quantity), 2)} ${s.unit}`,
        formatCurrency(Number(s.value), currency),
      ]),
    });

    doc.save(`elshadai-${date}.pdf`);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-3 sm:items-end">
          <div>
            <Label className="text-xs">{t("reports.day.pickDate")}</Label>
            <Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">{t("reports.day.language")}</Label>
            <Select value={lang} onValueChange={(v) => setLang(v as LangCode)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {SUPPORTED_LANGS.map((l) => (
                  <SelectItem key={l} value={l}>{LANG_LABELS[l]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={downloadPdf} variant="outline" className="gap-2" disabled={!d}>
            <FileDown className="h-4 w-4" /> {t("reports.day.download")}
          </Button>
        </CardContent>
      </Card>

      {day.isLoading ? (
        <div className="text-sm text-muted-foreground">{t("common.loading")}</div>
      ) : !d ? (
        <div className="text-sm text-muted-foreground">{t("reports.day.noData")}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <Big label={rt("reports.salesTotal")} value={formatCurrency(d.sales, currency)} />
            <Big label={rt("common.profit")} value={formatCurrency(d.profit, currency)} />
            <Big label={rt("reports.expensesTotal")} value={formatCurrency(d.expenses, currency)} />
            <Big label={rt("reports.day.moneyReceived")} value={formatCurrency(d.money_received, currency)} />
            <Big label={rt("reports.day.customerCredit")} value={formatCurrency(d.customer_credit, currency)} />
            <Big label={rt("reports.day.inventoryValue")} value={formatCurrency(d.inventory_value, currency)} />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{rt("reports.day.happened")}</CardTitle>
            </CardHeader>
            <CardContent>
              {happened.length === 0 ? (
                <div className="text-sm text-muted-foreground">{rt("reports.day.quietDay")}</div>
              ) : (
                <ul className="space-y-2 text-sm">
                  {happened.map((h) => (
                    <li key={h} className="leading-relaxed">{h}</li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {attention.length > 0 && (
            <Card className="border-destructive/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{rt("reports.day.attention")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {attention.map((a) => (
                    <li key={a} className="flex items-start gap-2 leading-relaxed">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                      <span>{a}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{rt("reports.day.activityTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button variant="outline" className="gap-2" onClick={() => setShowActivity((v) => !v)}>
                {showActivity ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                {showActivity ? t("reports.day.hideActivity") : t("reports.day.viewActivity")}
              </Button>
              {showActivity &&
                (activity.isLoading ? (
                  <div className="text-sm text-muted-foreground">{t("common.loading")}</div>
                ) : (activity.data ?? []).length === 0 ? (
                  <div className="text-sm text-muted-foreground">{rt("reports.day.noActivity")}</div>
                ) : (
                  <ul className="space-y-2">
                    {activity.data!.map((a, i) => (
                      <li key={i} className="rounded-lg border p-3 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-medium">
                            {new Date(a.sold_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} — {a.item_name}
                          </span>
                          <span className="font-semibold">{formatCurrency(Number(a.amount), currency)}</span>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {formatNumber(Number(a.quantity), 2)} {a.unit ?? ""} ·{" "}
                          {rt(`payment.${a.payment_method}`, { defaultValue: a.payment_method })}
                          {a.department ? ` · ${a.department}` : ""}
                        </div>
                      </li>
                    ))}
                  </ul>
                ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{rt("reports.day.stockTitle")}</CardTitle>
              <p className="text-sm text-muted-foreground">{rt("reports.day.stockHint")}</p>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button variant="outline" className="gap-2" onClick={() => setShowStock((v) => !v)}>
                {showStock ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                {showStock ? t("reports.day.hideStock") : t("reports.day.viewStock")}
              </Button>
              {showStock &&
                ((stock.data ?? []).length === 0 ? (
                  <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
                ) : (
                  <ul className="space-y-2">
                    {stock.data!.map((s) => (
                      <li key={s.product_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                        <span className="min-w-0 break-words font-medium">{s.name}</span>
                        <span className="text-muted-foreground">
                          {formatNumber(Number(s.quantity), 2)} {s.unit} · {formatCurrency(Number(s.value), currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-lg font-bold break-words sm:text-xl">{value}</div>
      </CardContent>
    </Card>
  );
}
