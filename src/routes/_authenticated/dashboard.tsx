import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useBusiness } from "@/hooks/useBusiness";
import { useDepartments, useMe } from "@/hooks/useDepartments";
import { usePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { formatCurrency, formatNumber, marginPct } from "@/lib/format";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  AlertTriangle,
  TrendingUp,
  ShoppingCart,
  Receipt,
  Wallet,
  PiggyBank,
  ChevronRight,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useOrgType } from "@/hooks/useBusiness";
import { orgAllows } from "@/lib/org-types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Elshadai" },
      {
        name: "description",
        content: "See sales, profit, money held and department performance at a glance.",
      },
      { property: "og:title", content: "Dashboard — Elshadai" },
      {
        property: "og:description",
        content: "See sales, profit, money held and department performance at a glance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

type PeriodKey = "today" | "week" | "month";

function periodStart(period: PeriodKey) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (period === "week") d.setDate(d.getDate() - 6);
  if (period === "month") d.setDate(d.getDate() - 29);
  return d;
}

function Dashboard() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  // Workers get a calm view: what was sold and what needs attention. Money and
  // profit figures are for managers and the owner.
  const canSeeMoney = !me || me.isOwner || me.isManager;
  const currency = business?.currency ?? "RWF";
  const [period, setPeriod] = useState<PeriodKey>("today");

  const start = periodStart(period);
  const trendStart = (() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - 6);
    return d < start ? d : start;
  })();
  const fetchFrom = trendStart.toISOString();
  const startMs = start.getTime();

  const { data: departments = [] } = useDepartments();
  const { data: paymentAccounts = [] } = usePaymentAccounts();

  const sales = useQuery({
    queryKey: ["dash-sales", fetchFrom],
    queryFn: async () => {
      const { data } = await supabase
        .from("sales")
        .select(
          "total, profit, created_at, department_id, payment_method, payment_account_id, is_credit",
        )
        .gte("created_at", fetchFrom);
      const { data: bev } = await supabase
        .from("restaurant_sales")
        .select(
          "total, profit, sold_at, department_id, payment_method, payment_account_id, is_credit",
        )
        .gte("sold_at", fetchFrom);
      return [
        ...(data ?? []).map((s) => ({ ...s, at: s.created_at })),
        ...(bev ?? []).map((s) => ({ ...s, at: s.sold_at })),
      ];
    },
  });

  const expenses = useQuery({
    queryKey: ["dash-expenses", fetchFrom],
    queryFn: async () => {
      const { data } = await supabase
        .from("expenses")
        .select("amount, created_at, department_id")
        .is("voided_at", null)
        .gte("created_at", fetchFrom);
      return data ?? [];
    },
  });

  const products = useQuery({
    queryKey: ["dash-products"],
    queryFn: async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, quantity, min_stock_level, buying_price");
      return data ?? [];
    },
  });

  const debts = useQuery({
    queryKey: ["dash-debts"],
    queryFn: async () => {
      const { data } = await supabase
        .from("customer_debts")
        .select("customer_id, remaining, due_date")
        .gt("remaining", 0);
      return data ?? [];
    },
  });

  const inPeriod = useMemo(
    () => (sales.data ?? []).filter((s) => new Date(s.at).getTime() >= startMs),
    [sales.data, startMs],
  );
  const expensesInPeriod = useMemo(
    () => (expenses.data ?? []).filter((e) => new Date(e.created_at).getTime() >= startMs),
    [expenses.data, startMs],
  );

  const revenue = inPeriod.reduce((s, x) => s + Number(x.total), 0);
  const grossProfit = inPeriod.reduce((s, x) => s + Number(x.profit), 0);
  const expenseTotal = expensesInPeriod.reduce((s, x) => s + Number(x.amount), 0);
  const netProfit = grossProfit - expenseTotal;

  // Where the money is held: by payment method, with the named accounts under it.
  const moneyHeld = useMemo(() => {
    const byMethod = new Map<
      string,
      { method: string; total: number; accounts: Map<string, number> }
    >();
    for (const s of inPeriod) {
      const method = (s as any).is_credit ? "credit" : ((s as any).payment_method ?? "cash");
      const entry = byMethod.get(method) ?? {
        method,
        total: 0,
        accounts: new Map<string, number>(),
      };
      entry.total += Number(s.total);
      const accId = (s as any).payment_account_id as string | null;
      const accName =
        (accId && paymentAccounts.find((a) => a.id === accId)?.name) || t("accounts.notSpecified");
      entry.accounts.set(accName, (entry.accounts.get(accName) ?? 0) + Number(s.total));
      byMethod.set(method, entry);
    }
    return [...byMethod.values()].sort((a, b) => b.total - a.total);
  }, [inPeriod, paymentAccounts, t]);

  // Where the revenue came from: by department.
  const byDepartment = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; revenue: number; profit: number; expenses: number }
    >();
    const nameOf = (id: string | null) =>
      (id && departments.find((d) => d.id === id)?.name) || t("dashboard.unassigned");
    for (const s of inPeriod) {
      const id = ((s as any).department_id as string | null) ?? "none";
      const row = map.get(id) ?? {
        id,
        name: nameOf((s as any).department_id),
        revenue: 0,
        profit: 0,
        expenses: 0,
      };
      row.revenue += Number(s.total);
      row.profit += Number(s.profit);
      map.set(id, row);
    }
    for (const e of expensesInPeriod) {
      const id = ((e as any).department_id as string | null) ?? "none";
      const row = map.get(id) ?? {
        id,
        name: nameOf((e as any).department_id),
        revenue: 0,
        profit: 0,
        expenses: 0,
      };
      row.expenses += Number(e.amount);
      map.set(id, row);
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue);
  }, [inPeriod, expensesInPeriod, departments, t]);

  const trend = useMemo(() => {
    const days: Record<string, { day: string; sales: number; profit: number }> = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      d.setHours(0, 0, 0, 0);
      days[d.toISOString().slice(5, 10)] = {
        day: d.toISOString().slice(5, 10),
        sales: 0,
        profit: 0,
      };
    }
    for (const s of sales.data ?? []) {
      const key = new Date(s.at).toISOString().slice(5, 10);
      if (days[key]) {
        days[key].sales += Number(s.total);
        days[key].profit += Number(s.profit);
      }
    }
    return Object.values(days);
  }, [sales.data]);

  const outstanding = (debts.data ?? []).reduce((s, d) => s + Number(d.remaining), 0);
  const todayIso = new Date().toISOString().slice(0, 10);
  const overdue = (debts.data ?? []).filter((d) => d.due_date && d.due_date < todayIso);
  const outOfStock = (products.data ?? []).filter((p) => Number(p.quantity) <= 0);
  const lowStock = (products.data ?? []).filter(
    (p) =>
      Number(p.quantity) > 0 &&
      Number(p.min_stock_level) > 0 &&
      Number(p.quantity) <= Number(p.min_stock_level),
  );

  const attention: { key: string; text: string; to: string }[] = [];
  if (outOfStock.length)
    attention.push({
      key: "oos",
      text: t("dashboard.attentionOutOfStock", { count: outOfStock.length }),
      to: "/inventory",
    });
  if (lowStock.length)
    attention.push({
      key: "low",
      text: t("dashboard.attentionLowStock", { count: lowStock.length }),
      to: "/inventory",
    });
  if (overdue.length)
    attention.push({
      key: "overdue",
      text: t("dashboard.attentionOverdue", { count: overdue.length }),
      to: "/customers",
    });
  if (canSeeMoney && netProfit < 0)
    attention.push({
      key: "loss",
      text: t("dashboard.attentionLoss", { amount: formatCurrency(Math.abs(netProfit), currency) }),
      to: "/expenses",
    });

  const periods: PeriodKey[] = ["today", "week", "month"];

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">{t("nav.dashboard")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {canSeeMoney ? t("dashboard.subtitle") : t("dashboard.workerHint")}
          </p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          {periods.map((p) => (
            <Button
              key={p}
              size="sm"
              variant={period === p ? "default" : "outline"}
              className="flex-1 sm:flex-none"
              onClick={() => setPeriod(p)}
            >
              {t(`dashboard.period.${p}`)}
            </Button>
          ))}
        </div>
      </div>

      {/* How much did we sell / make */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BigStat
          icon={<ShoppingCart className="h-5 w-5" />}
          label={t("dashboard.revenue")}
          value={formatCurrency(revenue, currency)}
          hint={t("dashboard.revenueHint")}
        />
        {canSeeMoney && (
          <>
            <BigStat
              icon={<TrendingUp className="h-5 w-5" />}
              label={t("dashboard.grossProfit")}
              value={formatCurrency(grossProfit, currency)}
              hint={
                revenue
                  ? `${marginPct(grossProfit, revenue).toFixed(1)}% ${t("dashboard.margin")}`
                  : undefined
              }
            />
            <BigStat
              icon={<Receipt className="h-5 w-5" />}
              label={t("dashboard.expenses")}
              value={formatCurrency(expenseTotal, currency)}
              hint={t("dashboard.expensesHint")}
            />
            <BigStat
              icon={<PiggyBank className="h-5 w-5" />}
              label={t("dashboard.netProfit")}
              value={formatCurrency(netProfit, currency)}
              hint={t("dashboard.netProfitHint")}
              tone={netProfit < 0 ? "bad" : "good"}
            />
          </>
        )}
      </div>

      {/* What needs attention */}
      {attention.length > 0 && (
        <Card className="border-warning/40 bg-warning/5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-warning" />
              {t("dashboard.needsAttention")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {attention.map((a) => (
                <li key={a.key}>
                  <Link
                    to={a.to}
                    className="flex items-center justify-between gap-3 py-3 text-sm hover:text-primary"
                  >
                    <span>{a.text}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 opacity-60" />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {canSeeMoney && (
        <>
          {/* Department performance */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.departmentPerformance")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("dashboard.departmentHint")}</p>
            </CardHeader>
            <CardContent>
              {byDepartment.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t("common.empty")}
                </p>
              ) : (
                <ul className="space-y-3">
                  {byDepartment.map((d) => {
                    const share = revenue ? (d.revenue / revenue) * 100 : 0;
                    return (
                      <li key={d.id} className="rounded-lg border p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="font-medium">{d.name}</span>
                          <span className="text-lg font-semibold">
                            {formatCurrency(d.revenue, currency)}
                          </span>
                        </div>
                        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.max(share, 2)}%` }}
                          />
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                          <span>
                            {t("dashboard.share")}: {share.toFixed(0)}%
                          </span>
                          <span>
                            {t("dashboard.grossProfit")}: {formatCurrency(d.profit, currency)}
                          </span>
                          <span>
                            {t("dashboard.expenses")}: {formatCurrency(d.expenses, currency)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Where the money is */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("dashboard.whereMoneyIs")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("dashboard.whereMoneyIsHint")}</p>
              </CardHeader>
              <CardContent>
                {moneyHeld.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    {t("common.empty")}
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {moneyHeld.map((m) => (
                      <li key={m.method} className="rounded-lg border p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="font-medium">{t(`payment.${m.method}`)}</span>
                          <span className="font-semibold">{formatCurrency(m.total, currency)}</span>
                        </div>
                        {m.method === "credit" && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {t("dashboard.creditHint")}
                          </p>
                        )}
                        <ul className="mt-2 space-y-1">
                          {[...m.accounts.entries()].map(([name, amount]) => (
                            <li
                              key={name}
                              className="flex justify-between gap-4 text-xs text-muted-foreground"
                            >
                              <span className="truncate">{name}</span>
                              <span className="shrink-0">{formatCurrency(amount, currency)}</span>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 flex items-center justify-between gap-4 rounded-lg bg-muted/60 p-4 text-sm">
                  <span className="flex items-center gap-2">
                    <Wallet className="h-4 w-4" />
                    {t("dashboard.outstandingDebt")}
                  </span>
                  <span className="font-semibold">{formatCurrency(outstanding, currency)}</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("dashboard.trend7d")}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("dashboard.trendHint")}</p>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="day"
                      stroke="var(--muted-foreground)"
                      fontSize={12}
                      tickMargin={8}
                    />
                    <YAxis
                      stroke="var(--muted-foreground)"
                      fontSize={12}
                      width={56}
                      tickFormatter={(v) => formatNumber(v)}
                    />
                    <Tooltip formatter={(v: number) => formatCurrency(v, currency)} />
                    <Line
                      type="monotone"
                      dataKey="sales"
                      stroke="var(--primary)"
                      strokeWidth={2.5}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="profit"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <CoopRoadmap />

      <div className="flex flex-wrap gap-3">
        <Button asChild size="lg">
          <Link to="/sales">{t("nav.sales")}</Link>
        </Button>
        {canSeeMoney && (
          <Button asChild size="lg" variant="outline">
            <Link to="/reports" search={{ category: undefined }}>
              {t("nav.reports")}
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

const COOP_MODULES = [
  { key: "members", to: "/cooperative/members", ready: true },
  { key: "shares", to: "/cooperative/shares", ready: true },
  { key: "agri", to: "/cooperative/agri", ready: true },
  { key: "production", to: "/cooperative/production", ready: true },
  { key: "finance", to: "/finance", ready: true },
  { key: "payments", to: "/cooperative/payments", ready: true },
  { key: "stock", to: "/assets", ready: true },
  { key: "governance", to: "/cooperative/governance", ready: true },
  { key: "reports", to: "/reports", ready: true },
  { key: "settings", to: "/settings", ready: true },
] as const;

function CoopRoadmap() {
  const { t } = useTranslation();
  const { org } = useOrgType();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("cooperative.title")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("cooperative.subtitle")}</p>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {COOP_MODULES.map((m) => {
          const body = (
            <div className={`rounded-lg border p-4 ${m.to ? "hover:bg-muted/40" : "opacity-80"}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{t(`cooperative.${m.key}`)}</p>
                <Badge variant={m.to ? "default" : "secondary"} className="text-[10px]">
                  {t(m.to ? "cooperative.ready" : "cooperative.soon")}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{t(`cooperative.${m.key}Desc`)}</p>
            </div>
          );
          const canOpen = !!m.to && orgAllows(org, m.to);
          return canOpen ? (
            <Link key={m.key} to={m.to!}>
              {body}
            </Link>
          ) : (
            <div key={m.key}>{body}</div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function BigStat({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: "good" | "bad";
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {icon}
          <span>{label}</span>
        </div>
        <div
          className={`mt-3 text-2xl font-bold tracking-tight sm:text-3xl ${tone === "bad" ? "text-destructive" : ""}`}
        >
          {value}
        </div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
