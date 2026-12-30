import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState, useMemo } from "react";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import { formatCurrency, formatNumber, marginPct } from "@/lib/format";
import { FileDown, Save } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { DailyReport } from "@/components/daily-report";
import { ChurchReports, REPORT_CATEGORIES } from "@/components/church/church-reports";
import { useOrgType } from "@/hooks/useBusiness";

export const Route = createFileRoute("/_authenticated/reports")({
  validateSearch: (s: Record<string, unknown>) => ({
    category:
      typeof s.category === "string" &&
      (REPORT_CATEGORIES as readonly string[]).includes(s.category)
        ? s.category
        : undefined,
  }),
  head: () => ({ meta: [{ title: "Reports — Elshadai" }] }),
  component: ReportsRouter,
});

// Churches get the dedicated Church Reports Centre; every other organisation
// keeps the existing shop reports untouched.
function ReportsRouter() {
  const { org } = useOrgType();
  if (org === "church") return <ChurchReports />;
  return <Reports />;
}

type Range = "daily" | "weekly" | "monthly" | "yearly";

function rangeStart(r: Range) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (r === "daily") return d;
  if (r === "weekly") {
    const s = new Date(d);
    s.setDate(d.getDate() - 6);
    return s;
  }
  if (r === "monthly") {
    const s = new Date(d);
    s.setMonth(d.getMonth() - 1);
    return s;
  }
  const s = new Date(d);
  s.setFullYear(d.getFullYear() - 1);
  return s;
}

function Reports() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const currency = business?.currency ?? "RWF";
  const [range, setRange] = useState<Range>("daily");
  const [view, setView] = useState<"day" | "period">("day");
  const qc = useQueryClient();
  const [dateFilter, setDateFilter] = useState("");
  const [savingDay, setSavingDay] = useState(false);

  const from = useMemo(() => rangeStart(range).toISOString(), [range]);

  const sales = useQuery({
    queryKey: ["report-sales", range],
    queryFn: async () =>
      (
        await supabase
          .from("sales")
          .select(
            "total, profit, created_at, sale_items(product_name, quantity, line_total, line_profit)",
          )
          .gte("created_at", from)
      ).data ?? [],
  });
  // Beverage sales are recorded separately but count as revenue in every report.
  const bevSales = useQuery({
    queryKey: ["report-bev-sales", range],
    queryFn: async () =>
      (
        await supabase
          .from("restaurant_sales")
          .select("total, profit, cost, quantity, item_name, sold_at")
          .gte("sold_at", from)
      ).data ?? [],
  });
  const expenses = useQuery({
    queryKey: ["report-expenses", range],
    queryFn: async () =>
      (
        await supabase
          .from("expenses")
          .select("amount, category, category_name, created_at")
          .is("voided_at", null)
          .gte("created_at", from)
      ).data ?? [],
  });
  const purchases = useQuery({
    queryKey: ["report-purchases", range],
    queryFn: async () =>
      (
        await supabase
          .from("inventory_purchases")
          .select("total_cost, created_at")
          .gte("created_at", from)
      ).data ?? [],
  });
  const products = useQuery({
    queryKey: ["report-products"],
    queryFn: async () =>
      (
        await supabase
          .from("products")
          .select("name, quantity, buying_price, min_stock_level, unit")
      ).data ?? [],
  });
  const savedReports = useQuery({
    queryKey: ["daily-reports"],
    queryFn: async () =>
      (
        await supabase
          .from("daily_reports")
          .select("*")
          .order("report_date", { ascending: false })
          .limit(180)
      ).data ?? [],
  });

  const bevTotal = (bevSales.data ?? []).reduce((s, x) => s + Number(x.total), 0);
  const bevProfit = (bevSales.data ?? []).reduce((s, x) => s + Number(x.profit), 0);
  const salesTotal = (sales.data ?? []).reduce((s, x) => s + Number(x.total), 0) + bevTotal;
  const profitTotal = (sales.data ?? []).reduce((s, x) => s + Number(x.profit), 0) + bevProfit;
  const expensesTotal = (expenses.data ?? []).reduce((s, x) => s + Number(x.amount), 0);
  const purchasesTotal = (purchases.data ?? []).reduce((s, x) => s + Number(x.total_cost), 0);
  const netProfit = profitTotal - expensesTotal;

  /** Store this period's figures so they can be looked up later. */
  async function saveSnapshot() {
    if (!business?.id) return;
    setSavingDay(true);
    const d = new Date();
    const asOf = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const fromDate = rangeStart(range).toISOString().slice(0, 10);
    const reportDate = range === "daily" ? asOf : `${asOf}-${range}`;
    const { error } = await supabase.from("daily_reports").upsert(
      {
        business_id: business.id,
        report_date: reportDate,
        data: {
          range,
          from: fromDate,
          to: asOf,
          sales: salesTotal,
          profit: profitTotal,
          expenses: expensesTotal,
          purchases: purchasesTotal,
          beverageSales: bevTotal,
          beverageProfit: bevProfit,
          netProfit,
          currency,
          savedAt: new Date().toISOString(),
        },
      },
      { onConflict: "business_id,report_date" },
    );
    setSavingDay(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(t("reports.savedOk"));
    await qc.invalidateQueries({ queryKey: ["daily-reports"] });
  }

  const visibleSaved = (savedReports.data ?? []).filter((r: { report_date: string }) =>
    dateFilter ? String(r.report_date).includes(dateFilter) : true,
  );

  const topProducts = useMemo(() => {
    const totals: Record<string, { name: string; qty: number; total: number; profit: number }> = {};
    for (const s of sales.data ?? []) {
      for (const it of (
        s as {
          sale_items?: Array<{
            product_name: string;
            quantity: number;
            line_total: number;
            line_profit: number;
          }>;
        }
      ).sale_items ?? []) {
        totals[it.product_name] ??= { name: it.product_name, qty: 0, total: 0, profit: 0 };
        totals[it.product_name].qty += Number(it.quantity);
        totals[it.product_name].total += Number(it.line_total);
        totals[it.product_name].profit += Number(it.line_profit);
      }
    }
    for (const b of bevSales.data ?? []) {
      totals[b.item_name] ??= { name: b.item_name, qty: 0, total: 0, profit: 0 };
      totals[b.item_name].qty += Number(b.quantity);
      totals[b.item_name].total += Number(b.total);
      totals[b.item_name].profit += Number(b.profit);
    }
    return Object.values(totals)
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [sales.data, bevSales.data]);

  function exportPdf() {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(`${business?.name ?? "Report"} — ${t(`reports.${range}`)}`, 14, 20);
    doc.setFontSize(10);
    doc.text(new Date().toLocaleString(), 14, 27);

    autoTable(doc, {
      startY: 35,
      head: [["Metric", "Value"]],
      body: [
        [t("reports.salesTotal"), formatCurrency(salesTotal, currency)],
        [t("nav.beverageSales"), formatCurrency(bevTotal, currency)],
        [t("reports.expensesTotal"), formatCurrency(expensesTotal, currency)],
        [t("reports.purchasesTotal"), formatCurrency(purchasesTotal, currency)],
        [t("common.profit"), formatCurrency(profitTotal, currency)],
        [t("reports.netProfit"), formatCurrency(netProfit, currency)],
        [t("common.margin"), `${salesTotal ? marginPct(profitTotal, salesTotal).toFixed(1) : 0}%`],
      ],
    });

    autoTable(doc, {
      head: [[t("reports.topProducts"), "Qty", t("common.total"), t("common.profit")]],
      body: topProducts.map((p) => [
        p.name,
        formatNumber(p.qty, 2),
        formatCurrency(p.total, currency),
        formatCurrency(p.profit, currency),
      ]),
    });

    autoTable(doc, {
      head: [
        [
          t("reports.inventoryStatus"),
          t("inventory.stock"),
          t("inventory.buyingPrice"),
          t("dashboard.inventoryValue"),
        ],
      ],
      body: (products.data ?? []).map(
        (p: { name: string; quantity: number; unit: string; buying_price: number }) => [
          p.name,
          `${formatNumber(Number(p.quantity), 2)} ${p.unit}`,
          formatCurrency(Number(p.buying_price), currency),
          formatCurrency(Number(p.quantity) * Number(p.buying_price), currency),
        ],
      ),
    });

    doc.save(`elshadai-report-${range}-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("reports.title")}</h1>

      <Tabs value={view} onValueChange={(v) => setView(v as "day" | "period")}>
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="day">{t("reports.day.tab")}</TabsTrigger>
          <TabsTrigger value="period">{t("reports.periodTab")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {view === "day" ? (
        <DailyReport />
      ) : (
        <div className="space-y-6">
          <div className="flex justify-end">
            <Button onClick={exportPdf} variant="outline">
              <FileDown className="mr-2 h-4 w-4" />
              {t("reports.exportPdf")}
            </Button>
          </div>

          <Tabs value={range} onValueChange={(v) => setRange(v as Range)}>
            <TabsList className="h-auto flex-wrap justify-start gap-1">
              <TabsTrigger value="daily">{t("reports.daily")}</TabsTrigger>
              <TabsTrigger value="weekly">{t("reports.weekly")}</TabsTrigger>
              <TabsTrigger value="monthly">{t("reports.monthly")}</TabsTrigger>
              <TabsTrigger value="yearly">{t("reports.yearly")}</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Metric label={t("reports.salesTotal")} value={formatCurrency(salesTotal, currency)} />
            <Metric label={t("nav.beverageSales")} value={formatCurrency(bevTotal, currency)} />
            <Metric
              label={t("reports.expensesTotal")}
              value={formatCurrency(expensesTotal, currency)}
            />
            <Metric
              label={t("reports.purchasesTotal")}
              value={formatCurrency(purchasesTotal, currency)}
              sub={t("reports.purchasesHint")}
            />
            <Metric
              label={t("common.profit")}
              value={formatCurrency(profitTotal, currency)}
              sub={salesTotal ? `${marginPct(profitTotal, salesTotal).toFixed(1)}%` : undefined}
            />
            <Metric label={t("reports.netProfit")} value={formatCurrency(netProfit, currency)} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("reports.topProducts")}</CardTitle>
            </CardHeader>
            <CardContent>
              {topProducts.length === 0 ? (
                <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
              ) : (
                <ul className="space-y-2">
                  {topProducts.map((p) => (
                    <li key={p.name} className="flex justify-between text-sm">
                      <span className="truncate">{p.name}</span>
                      <span className="text-muted-foreground">
                        {formatNumber(p.qty, 2)} · {formatCurrency(p.total, currency)} ·{" "}
                        {formatCurrency(p.profit, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("reports.inventoryStatus")}</CardTitle>
            </CardHeader>
            <CardContent>
              {(products.data ?? []).length === 0 ? (
                <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
              ) : (
                <ul className="space-y-1">
                  {products.data!.map(
                    (p: { name: string; quantity: number; unit: string; buying_price: number }) => (
                      <li key={p.name} className="flex justify-between text-sm">
                        <span className="truncate">{p.name}</span>
                        <span className="text-muted-foreground">
                          {formatNumber(Number(p.quantity), 2)} {p.unit} ·{" "}
                          {formatCurrency(Number(p.quantity) * Number(p.buying_price), currency)}
                        </span>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("reports.savedTitle")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("reports.savedSubtitle")}</p>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {!me?.isAuditor && (
                  <Button onClick={saveSnapshot} disabled={savingDay} className="gap-2">
                    <Save className="h-4 w-4" /> {t("reports.saveSnapshot")}
                  </Button>
                )}
                <Input
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  placeholder={t("reports.searchDate")}
                  className="w-48"
                />
              </div>
              {visibleSaved.length === 0 ? (
                <div className="text-sm text-muted-foreground">{t("reports.noSaved")}</div>
              ) : (
                <ul className="space-y-2">
                  {visibleSaved.map(
                    (r: { id: string; report_date: string; data?: Record<string, unknown> }) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium">{r.report_date}</div>
                          <div className="text-xs text-muted-foreground">
                            {String(r.data?.range ?? "daily")} ·{" "}
                            {String(r.data?.from ?? r.report_date)} →{" "}
                            {String(r.data?.to ?? r.report_date)}
                          </div>
                        </div>
                        <span className="text-muted-foreground">
                          {t("reports.salesTotal")}{" "}
                          {formatCurrency(Number(r.data?.sales ?? 0), currency)} ·{" "}
                          {t("reports.netProfit")}{" "}
                          {formatCurrency(Number(r.data?.netProfit ?? 0), currency)}
                        </span>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-xl font-bold">{value}</div>
        {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}
