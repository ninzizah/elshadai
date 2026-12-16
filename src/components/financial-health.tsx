import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCurrency } from "@/lib/format";
import { ChevronDown, ChevronUp, TrendingDown, TrendingUp, Minus } from "lucide-react";

type Flows = {
  revenue: number;
  cogs: number;
  waste: number;
  opex: number;
  expenses_total: number;
  cash_in: number;
  cash_out: number;
  asset_purchases: number;
  owner_funds: number;
};

type Balances = {
  cash: number;
  receivables: number;
  inventory: number;
  fixed_assets: number;
  total_assets: number;
  payables: number;
  loans: number;
  total_liabilities: number;
  contributed_equity: number;
};

type Side = { from: string; to: string; flows: Flows; opening: Balances; closing: Balances };
type Health = { period: string; current: Side; previous: Side };

type PeriodKey = "day" | "week" | "month" | "year";

const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(name, args);

function n(v: unknown) {
  return Number(v ?? 0);
}

/** Only divide when the denominator is real and meaningful. */
function ratio(top: number, bottom: number): number | null {
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null;
  if (Math.abs(bottom) < 1) return null;
  const r = top / bottom;
  return Number.isFinite(r) ? r : null;
}

function daysBetween(a: string, b: string) {
  const d = (new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86400000 + 1;
  return Math.max(1, Math.round(d));
}

function derive(side: Side) {
  const f = side.flows;
  const o = side.opening;
  const c = side.closing;
  const revenue = n(f.revenue);
  const cogs = n(f.cogs);
  const opex = n(f.opex);
  const waste = n(f.waste);
  const gross = revenue - cogs;
  const net = revenue - n(f.expenses_total);
  const currentAssets = n(c.cash) + n(c.receivables) + n(c.inventory);
  const currentLiabilities = n(c.payables);
  const equity = n(c.total_assets) - n(c.total_liabilities);
  const avgInventory = (n(o.inventory) + n(c.inventory)) / 2;
  const avgReceivables = (n(o.receivables) + n(c.receivables)) / 2;
  const avgAssets = (n(o.total_assets) + n(c.total_assets)) / 2;
  const avgEquity = (n(o.total_assets) - n(o.total_liabilities) + equity) / 2;
  const netCash = n(f.cash_in) - n(f.cash_out);
  const days = daysBetween(side.from, side.to);
  // Turnover is only meaningful with positive cost/sales and positive average balances.
  const invTurn = cogs > 0 && avgInventory > 0 ? ratio(cogs, avgInventory) : null;
  const recTurn = revenue > 0 && avgReceivables > 0 ? ratio(revenue, avgReceivables) : null;
  return {
    revenue,
    cogs,
    opex,
    waste,
    gross,
    net,
    currentAssets,
    currentLiabilities,
    equity,
    netCash,
    days,
    ratios: {
      current: ratio(currentAssets, currentLiabilities),
      quick: ratio(n(c.cash) + n(c.receivables), currentLiabilities),
      cash: ratio(n(c.cash), currentLiabilities),
      grossMargin: ratio(gross, revenue),
      netMargin: ratio(net, revenue),
      roa: avgAssets > 0 ? ratio(net, avgAssets) : null,
      roe: avgEquity > 0 ? ratio(net, avgEquity) : null,
      inventoryTurnover: invTurn,
      inventoryDays: invTurn && invTurn > 0 ? days / invTurn : null,
      receivablesTurnover: recTurn,
      collectionDays: recTurn && recTurn > 0 ? days / recTurn : null,
      assetTurnover: revenue > 0 && avgAssets > 0 ? ratio(revenue, avgAssets) : null,
      debtToEquity: equity > 0 ? ratio(n(c.total_liabilities), equity) : null,
      debtRatio: ratio(n(c.total_liabilities), n(c.total_assets)),
      equityRatio: ratio(equity, n(c.total_assets)),
      operatingCash: ratio(netCash, currentLiabilities),
      freeCashFlow: netCash - n(f.asset_purchases),
    },
  };
}

export function FinancialHealth({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<PeriodKey>("month");
  const [showDetail, setShowDetail] = useState(false);

  const q = useQuery({
    queryKey: ["financial-health", period],
    queryFn: async () => {
      const { data, error } = await rpc("financial_health", { p_period: period });
      if (error) throw new Error(error.message);
      return data as Health;
    },
  });

  const view = useMemo(() => {
    if (!q.data) return null;
    const cur = derive(q.data.current);
    const prev = derive(q.data.previous);
    const profitDelta = cur.net - prev.net;
    const drivers = [
      { key: "sales", impact: cur.revenue - prev.revenue, amount: Math.abs(cur.revenue - prev.revenue) },
      { key: "cost", impact: -(cur.cogs - prev.cogs), amount: Math.abs(cur.cogs - prev.cogs) },
      { key: "expenses", impact: -(cur.opex - prev.opex), amount: Math.abs(cur.opex - prev.opex) },
      { key: "waste", impact: -(cur.waste - prev.waste), amount: Math.abs(cur.waste - prev.waste) },
    ]
      .filter((d) => d.amount >= 1)
      .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
    const meaningful = drivers.filter((d) => Math.abs(d.impact) >= Math.max(1, Math.abs(profitDelta) * 0.05)).slice(0, 4);
    return { cur, prev, profitDelta, drivers: meaningful };
  }, [q.data]);

  const fmt = (v: number) => formatCurrency(Math.abs(v), currency);
  const pct = (v: number | null) => (v === null ? null : `${(v * 100).toFixed(1)}%`);
  const num2 = (v: number | null) => (v === null ? null : v.toFixed(2));
  const days0 = (v: number | null) => (v === null ? null : `${Math.round(v)}`);

  if (q.isLoading || !view) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">{t("health.loading")}</CardContent>
      </Card>
    );
  }

  const { cur, prev, profitDelta, drivers } = view;
  const up = profitDelta > 0;
  const flat = Math.abs(profitDelta) < Math.max(1, Math.abs(prev.net) * 0.02);
  const tone = flat ? "flat" : up ? "good" : "bad";
  const periodLabel = t(`health.inPeriod.${period}`);
  const prevLabel = t(`health.previous.${period}`);

  const rows: { group: string; items: { label: string; value: string | null; meaning: string | null }[] }[] = [
    {
      group: t("health.group.liquidity"),
      items: [
        {
          label: t("health.ratio.current"),
          value: num2(cur.ratios.current),
          meaning: cur.ratios.current === null ? null : t("health.mean.current", { amount: formatCurrency(cur.ratios.current, currency) }),
        },
        { label: t("health.ratio.quick"), value: num2(cur.ratios.quick), meaning: cur.ratios.quick === null ? null : t("health.mean.quick", { amount: formatCurrency(cur.ratios.quick, currency) }) },
        { label: t("health.ratio.cash"), value: num2(cur.ratios.cash), meaning: cur.ratios.cash === null ? null : t("health.mean.cash", { amount: formatCurrency(cur.ratios.cash, currency) }) },
      ],
    },
    {
      group: t("health.group.profitability"),
      items: [
        { label: t("health.ratio.grossMargin"), value: pct(cur.ratios.grossMargin), meaning: cur.ratios.grossMargin === null ? null : t("health.mean.grossMargin", { amount: formatCurrency(cur.ratios.grossMargin * 100, currency) }) },
        { label: t("health.ratio.netMargin"), value: pct(cur.ratios.netMargin), meaning: cur.ratios.netMargin === null ? null : t("health.mean.netMargin", { amount: formatCurrency(cur.ratios.netMargin * 100, currency) }) },
        { label: t("health.ratio.roa"), value: pct(cur.ratios.roa), meaning: cur.ratios.roa === null ? null : t("health.mean.roa", { value: pct(cur.ratios.roa) }) },
        { label: t("health.ratio.roe"), value: pct(cur.ratios.roe), meaning: cur.ratios.roe === null ? null : t("health.mean.roe", { value: pct(cur.ratios.roe) }) },
      ],
    },
    {
      group: t("health.group.efficiency"),
      items: [
        { label: t("health.ratio.inventoryTurnover"), value: num2(cur.ratios.inventoryTurnover), meaning: cur.ratios.inventoryTurnover === null ? null : t("health.mean.inventoryTurnover", { value: num2(cur.ratios.inventoryTurnover) }) },
        { label: t("health.ratio.inventoryDays"), value: days0(cur.ratios.inventoryDays), meaning: cur.ratios.inventoryDays === null ? null : t("health.mean.inventoryDays", { value: days0(cur.ratios.inventoryDays) }) },
        { label: t("health.ratio.receivablesTurnover"), value: num2(cur.ratios.receivablesTurnover), meaning: null },
        { label: t("health.ratio.collectionDays"), value: days0(cur.ratios.collectionDays), meaning: cur.ratios.collectionDays === null ? null : t("health.mean.collectionDays", { value: days0(cur.ratios.collectionDays) }) },
        { label: t("health.ratio.assetTurnover"), value: num2(cur.ratios.assetTurnover), meaning: null },
      ],
    },
    {
      group: t("health.group.solvency"),
      items: [
        { label: t("health.ratio.debtToEquity"), value: num2(cur.ratios.debtToEquity), meaning: cur.ratios.debtToEquity === null ? null : t("health.mean.debtToEquity", { amount: formatCurrency(cur.ratios.debtToEquity, currency) }) },
        { label: t("health.ratio.debtRatio"), value: num2(cur.ratios.debtRatio), meaning: cur.ratios.debtRatio === null ? null : t("health.mean.debtRatio", { value: pct(cur.ratios.debtRatio) }) },
        { label: t("health.ratio.equityRatio"), value: num2(cur.ratios.equityRatio), meaning: cur.ratios.equityRatio === null ? null : t("health.mean.equityRatio", { value: pct(cur.ratios.equityRatio) }) },
      ],
    },
    {
      group: t("health.group.cashflow"),
      items: [
        { label: t("health.ratio.operatingCash"), value: num2(cur.ratios.operatingCash), meaning: null },
        { label: t("health.ratio.freeCash"), value: formatCurrency(cur.ratios.freeCashFlow, currency), meaning: t("health.mean.freeCash") },
      ],
    },
  ];

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">{t("health.title")}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t("health.subtitle")}</p>
          </div>
          <Tabs value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
            <TabsList className="flex-wrap">
              <TabsTrigger value="day">{t("health.period.day")}</TabsTrigger>
              <TabsTrigger value="week">{t("health.period.week")}</TabsTrigger>
              <TabsTrigger value="month">{t("health.period.month")}</TabsTrigger>
              <TabsTrigger value="year">{t("health.period.year")}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Headline in plain language */}
        <div
          className={`rounded-lg border p-4 ${
            tone === "good" ? "border-primary/30 bg-primary/5" : tone === "bad" ? "border-destructive/30 bg-destructive/5" : "bg-muted/40"
          }`}
        >
          <div className="flex items-start gap-3">
            {tone === "good" ? (
              <TrendingUp className="mt-0.5 h-5 w-5 text-primary" />
            ) : tone === "bad" ? (
              <TrendingDown className="mt-0.5 h-5 w-5 text-destructive" />
            ) : (
              <Minus className="mt-0.5 h-5 w-5 text-muted-foreground" />
            )}
            <div className="min-w-0 space-y-1">
              <div className="text-base font-semibold">
                {tone === "good" ? t("health.headline.up", { period: periodLabel }) : tone === "bad" ? t("health.headline.down", { period: periodLabel }) : t("health.headline.flat", { period: periodLabel })}
              </div>
              <p className="text-sm text-muted-foreground">
                {t("health.headline.detail", {
                  now: formatCurrency(cur.net, currency),
                  before: formatCurrency(prev.net, currency),
                  previous: prevLabel,
                })}
              </p>
            </div>
          </div>
        </div>

        {/* Why */}
        {drivers.length > 0 && (
          <div className="space-y-3">
            <div className="text-sm font-semibold">{t("health.why")}</div>
            <div className="grid gap-3 sm:grid-cols-2">
              {drivers.map((d) => {
                const worse = d.impact < 0;
                const key = `health.driver.${d.key}.${worse ? "bad" : "good"}`;
                return (
                  <div key={d.key} className="rounded-lg border p-3">
                    <div className="text-sm font-medium">{t(`health.driverTitle.${d.key}`)}</div>
                    <p className="mt-1 text-sm text-muted-foreground">{t(key, { amount: fmt(d.impact) })}</p>
                  </div>
                );
              })}
            </div>
            <p className="text-sm">
              <span className="font-semibold">{t("health.mainReason")}</span>{" "}
              {t(`health.driverTitle.${drivers[0].key}`).toLowerCase()}
            </p>
          </div>
        )}

        {/* Plain-language position */}
        <div className="grid gap-3 sm:grid-cols-2">
          <PlainCard
            title={t("health.plain.marginTitle")}
            text={cur.ratios.netMargin === null ? t("health.notEnough") : t("health.mean.netMargin", { amount: formatCurrency(cur.ratios.netMargin * 100, currency) })}
          />
          <PlainCard
            title={t("health.plain.shortTermTitle")}
            text={cur.ratios.current === null ? t("health.notEnough") : t("health.mean.current", { amount: formatCurrency(cur.ratios.current, currency) })}
          />
        </div>

        <div>
          <Button variant="ghost" size="sm" className="gap-2 px-0" onClick={() => setShowDetail((s) => !s)}>
            {showDetail ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {t("health.detail")}
          </Button>
          {showDetail && (
            <div className="mt-3 space-y-5">
              {rows.map((g) => (
                <div key={g.group} className="space-y-2">
                  <div className="text-sm font-semibold">{g.group}</div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {g.items.map((it) => (
                      <div key={it.label} className="rounded-lg border p-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-medium">{it.label}</span>
                          <span className={`text-sm ${it.value === null ? "text-muted-foreground" : "font-semibold"}`}>
                            {it.value ?? t("health.notEnough")}
                          </span>
                        </div>
                        {it.value !== null && it.meaning && <p className="mt-1 text-xs text-muted-foreground">{it.meaning}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function PlainCard({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-sm font-medium">{title}</div>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
