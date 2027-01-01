import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import { formatCurrency } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { FileDown, Lock } from "lucide-react";
import { jsPDF } from "jspdf";
import { toast } from "sonner";
import autoTable from "jspdf-autotable";
import { StartingPosition } from "@/components/starting-position";
import { FinancialHealth } from "@/components/financial-health";
import { PayrollSummary } from "@/components/payroll-summary";
import { orgTypeOf } from "@/lib/org-types";
import { FinanceControls } from "@/components/finance/finance-controls";

export const Route = createFileRoute("/_authenticated/finance")({
  head: () => ({
    meta: [
      { title: "Financial Center — Elshadai" },
      {
        name: "description",
        content:
          "Journal, ledger, trial balance, income statement, balance sheet and cash flow for your business.",
      },
      { property: "og:title", content: "Financial Center — Elshadai" },
      {
        property: "og:description",
        content: "Trustworthy accounting records generated automatically from your daily activity.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Finance,
});

type TbRow = {
  account_id: string;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "revenue" | "expense";
  is_cash: boolean;
  debit: number;
  credit: number;
  balance: number;
};

type JournalRow = {
  entry_id: string;
  entry_date: string;
  memo: string;
  source_type: string;
  source_id: string | null;
  reversed_at: string | null;
  reverses_entry_id: string | null;
  lines: { code: string; name: string; debit: number; credit: number; memo: string | null }[];
  total: number;
  total_count: number;
};

type TraceRow = {
  entry: {
    id: string;
    entry_date: string;
    memo: string;
    source_type: string;
    source_id: string | null;
    reversed_at: string | null;
    reverses_entry_id: string | null;
    created_at: string;
  };
  lines: { code: string; name: string; debit: number; credit: number; memo: string | null }[];
  source_documents: {
    entity_type: string;
    entity_id: string | null;
    action: string;
    before_data: unknown;
    after_data: unknown;
    reason: string | null;
    created_at: string;
  }[];
  audit_events: {
    id: string;
    actor_name: string | null;
    entity_type: string;
    action: string;
    reason: string | null;
    journal_id: string | null;
    created_at: string;
  }[];
  reversals: {
    id: string;
    entry_date: string;
    memo: string;
    source_type: string;
    relation: string;
  }[];
};

type CashRow = { bucket: string; inflow: number; outflow: number };

type CashPosition = {
  opening: number;
  inflow: number;
  outflow: number;
  closing: number;
  accounts_total: number;
};

type CoverageRow = {
  source_type: string;
  active_journals: number;
  reversed_journals: number;
  audit_rows: number;
  journals_missing_audit: number;
};

// The generated types do not know about the new accounting routines yet.
const rpc = (name: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      n: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);

function isoDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Period = "month" | "quarter" | "year" | "all";

function periodStart(p: Period): string | null {
  if (p === "all") return null;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p === "month") d.setDate(1);
  else if (p === "quarter") d.setMonth(d.getMonth() - 3);
  else d.setMonth(0, 1);
  return isoDay(d);
}

function num(v: unknown) {
  return Number(v ?? 0);
}

function Finance() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const currency = business?.currency ?? "RWF";
  const [period, setPeriod] = useState<Period>("month");
  const [periodReason, setPeriodReason] = useState("");
  const [asOf, setAsOf] = useState(isoDay(new Date()));
  const [ledgerAccount, setLedgerAccount] = useState<TbRow | null>(null);
  const [traceEntryId, setTraceEntryId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const from = periodStart(period);
  const to = isoDay(new Date());
  const isOwner = me ? me.isOwner : true;
  const canReadFinance = isOwner || !!(me && me.isAuditor);

  const periodTb = useQuery({
    queryKey: ["gl-tb", from, to],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await rpc("gl_trial_balance", { p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      return (data as TbRow[]) ?? [];
    },
  });

  const cumulativeTb = useQuery({
    queryKey: ["gl-tb-cumulative", asOf],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await rpc("gl_trial_balance", { p_from: null, p_to: asOf });
      if (error) throw new Error(error.message);
      return (data as TbRow[]) ?? [];
    },
  });

  const journal = useQuery({
    queryKey: ["gl-journal", from, to],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await rpc("gl_journal", { p_from: from, p_to: to, p_limit: 1000 });
      if (error) throw new Error(error.message);
      return (data as JournalRow[]) ?? [];
    },
  });

  const cash = useQuery({
    queryKey: ["gl-cash", from, to],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await rpc("gl_cash_flow", { p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      return (data as CashRow[]) ?? [];
    },
  });

  const cashPosition = useQuery({
    queryKey: ["gl-cash-position", from, to],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await rpc("gl_cash_position", { p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      return ((data as CashPosition[]) ?? [])[0] ?? null;
    },
  });

  const ledger = useQuery({
    queryKey: ["gl-ledger", ledgerAccount?.account_id, from, to],
    enabled: !!ledgerAccount,
    queryFn: async () => {
      const { data, error } = await rpc("gl_ledger", {
        p_account_id: ledgerAccount!.account_id,
        p_from: from,
        p_to: to,
        p_limit: 1000,
      });
      if (error) throw new Error(error.message);
      return (
        (data as {
          entry_id: string;
          entry_date: string;
          memo: string;
          source_type: string;
          source_id: string | null;
          reversed_at: string | null;
          reverses_entry_id: string | null;
          line_memo: string | null;
          debit: number;
          credit: number;
        }[]) ?? []
      );
    },
  });

  const trace = useQuery({
    queryKey: ["finance-trace", traceEntryId],
    enabled: !!traceEntryId,
    queryFn: async () => {
      const { data, error } = await rpc("finance_entry_trace", { p_entry_id: traceEntryId });
      if (error) throw new Error(error.message);
      return ((data as TraceRow[]) ?? [])[0] ?? null;
    },
  });

  const coverage = useQuery({
    queryKey: ["finance-coverage"],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await rpc("finance_coverage_check", {});
      if (error) throw new Error(error.message);
      return (data as CoverageRow[]) ?? [];
    },
  });

  const exceptions = useQuery({
    queryKey: ["finance-exceptions"],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await rpc("finance_exceptions", {});
      if (error) throw new Error(error.message);
      return (
        (data as {
          kind: string;
          severity: string;
          source_type: string | null;
          source_id: string | null;
          entry_id: string | null;
          detail: string;
          detected_at: string;
        }[]) ?? []
      );
    },
  });

  const periods = useQuery({
    queryKey: ["accounting-periods"],
    enabled: canReadFinance,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("accounting_periods")
        .select(
          "id,period_start,period_end,status,closed_at,closed_reason,reopened_at,reopen_reason",
        )
        .order("period_start", { ascending: false })
        .limit(24);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        period_start: string;
        period_end: string;
        status: string;
        closed_at: string | null;
        closed_reason: string | null;
        reopened_at: string | null;
        reopen_reason: string | null;
      }>;
    },
  });

  async function closePeriod() {
    if (!from || !to) {
      toast.error(t("finance.periodRangeNeeded"));
      return;
    }
    const { error } = await rpc("close_accounting_period", {
      p_start: from,
      p_end: to,
      p_reason: periodReason || null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(t("finance.periodClosed"));
    setPeriodReason("");
    await qc.invalidateQueries({ queryKey: ["accounting-periods"] });
  }
  async function reopenPeriod() {
    if (!from || !to) {
      toast.error(t("finance.periodRangeNeeded"));
      return;
    }
    if (!periodReason.trim()) {
      toast.error(t("finance.periodReasonNeeded"));
      return;
    }
    const { error } = await rpc("reopen_accounting_period", {
      p_start: from,
      p_end: to,
      p_reason: periodReason.trim(),
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(t("finance.periodReopened"));
    setPeriodReason("");
    await qc.invalidateQueries({ queryKey: ["accounting-periods"] });
  }

  const income = useMemo(() => {
    const rows = periodTb.data ?? [];
    const revenue = rows.filter((r) => r.type === "revenue");
    const cogs = rows.filter((r) => r.type === "expense" && r.code.startsWith("50"));
    const losses = rows.filter((r) => r.type === "expense" && r.code.startsWith("59"));
    const running = rows.filter((r) => r.type === "expense" && r.code.startsWith("6"));
    const sum = (xs: TbRow[]) => xs.reduce((s, r) => s + num(r.balance), 0);
    const revenueTotal = sum(revenue);
    const cogsTotal = sum(cogs);
    const lossTotal = sum(losses);
    const runningTotal = sum(running);
    return {
      revenue,
      cogs,
      losses,
      running,
      revenueTotal,
      cogsTotal,
      lossTotal,
      runningTotal,
      gross: revenueTotal - cogsTotal,
      net: revenueTotal - cogsTotal - lossTotal - runningTotal,
    };
  }, [periodTb.data]);

  const balanceSheet = useMemo(() => {
    const rows = cumulativeTb.data ?? [];
    const sum = (xs: TbRow[]) => xs.reduce((s, r) => s + num(r.balance), 0);
    const assets = rows.filter((r) => r.type === "asset");
    const liabilities = rows.filter((r) => r.type === "liability");
    const equity = rows.filter((r) => r.type === "equity");
    const retained =
      sum(rows.filter((r) => r.type === "revenue")) - sum(rows.filter((r) => r.type === "expense"));
    const assetsTotal = sum(assets);
    const liabilitiesTotal = sum(liabilities);
    const equityTotal = sum(equity) + retained;
    return {
      assets,
      liabilities,
      equity,
      retained,
      assetsTotal,
      liabilitiesTotal,
      equityTotal,
      difference: assetsTotal - (liabilitiesTotal + equityTotal),
    };
  }, [cumulativeTb.data]);

  const cashRows = cash.data ?? [];
  const cashNet = num(cashPosition.data?.inflow) - num(cashPosition.data?.outflow);
  const cashReconciles =
    Math.abs(num(cashPosition.data?.closing) - num(cashPosition.data?.accounts_total)) < 1;
  const cashOnHand = (cumulativeTb.data ?? [])
    .filter((r) => r.is_cash)
    .reduce((s, r) => s + num(r.balance), 0);

  const tbTotals = useMemo(() => {
    const rows = periodTb.data ?? [];
    return {
      debit: rows.reduce((s, r) => s + num(r.debit), 0),
      credit: rows.reduce((s, r) => s + num(r.credit), 0),
    };
  }, [periodTb.data]);

  function exportPdf() {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(`${business?.name ?? ""} — ${t("finance.title")}`, 14, 18);
    doc.setFontSize(10);
    doc.text(`${from ?? "—"} → ${to}`, 14, 25);

    autoTable(doc, {
      startY: 32,
      head: [[t("finance.incomeStatement"), ""]],
      body: [
        [t("finance.revenue"), formatCurrency(income.revenueTotal, currency)],
        [t("finance.cogs"), formatCurrency(income.cogsTotal, currency)],
        [t("finance.grossProfit"), formatCurrency(income.gross, currency)],
        [t("finance.stockLosses"), formatCurrency(income.lossTotal, currency)],
        [t("finance.runningCosts"), formatCurrency(income.runningTotal, currency)],
        [t("finance.netProfit"), formatCurrency(income.net, currency)],
      ],
    });

    autoTable(doc, {
      head: [[`${t("finance.balanceSheet")} (${asOf})`, ""]],
      body: [
        [t("finance.assets"), formatCurrency(balanceSheet.assetsTotal, currency)],
        [t("finance.liabilities"), formatCurrency(balanceSheet.liabilitiesTotal, currency)],
        [t("finance.equity"), formatCurrency(balanceSheet.equityTotal, currency)],
      ],
    });

    autoTable(doc, {
      head: [[t("finance.trialBalance"), t("finance.debit"), t("finance.credit")]],
      body: (periodTb.data ?? []).map((r) => [
        `${r.code} ${r.name}`,
        formatCurrency(num(r.debit), currency),
        formatCurrency(num(r.credit), currency),
      ]),
    });

    doc.save(`elshadai-financials-${to}.pdf`);
  }

  async function exportEvidence() {
    setExporting(true);
    try {
      const { data, error } = await rpc("finance_evidence_package", {
        p_from: from,
        p_to: to,
      });
      if (error) throw new Error(error.message);
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `elshadai-evidence-${from ?? "start"}-${to}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(t("finance.evidenceExported"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("common.error"));
    } finally {
      setExporting(false);
    }
  }

  if (me && !canReadFinance) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
          <Lock className="h-8 w-8 text-muted-foreground" />
          <div className="text-lg font-semibold">{t("finance.ownerOnly")}</div>
          <p className="text-sm text-muted-foreground">{t("finance.ownerOnlyHint")}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("finance.title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("finance.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportEvidence} disabled={exporting} className="gap-2">
            <FileDown className="h-4 w-4" />
            {exporting ? t("common.loading") : t("finance.exportEvidence")}
          </Button>
          <Button variant="outline" onClick={exportPdf} className="gap-2">
            <FileDown className="h-4 w-4" /> {t("finance.export")}
          </Button>
        </div>
      </div>

      <Tabs value={period} onValueChange={(v) => setPeriod(v as Period)}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="month">{t("finance.thisMonth")}</TabsTrigger>
          <TabsTrigger value="quarter">{t("finance.last3Months")}</TabsTrigger>
          <TabsTrigger value="year">{t("finance.thisYear")}</TabsTrigger>
          <TabsTrigger value="all">{t("finance.allTime")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {isOwner && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("finance.periodControlTitle")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("finance.periodControlHint")}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <Input
                value={periodReason}
                onChange={(e) => setPeriodReason(e.target.value)}
                placeholder={t("finance.periodReason")}
                className="max-w-md"
              />
              <Button size="sm" variant="outline" onClick={closePeriod} disabled={!from || !to}>
                {t("finance.closePeriod")}
              </Button>
              <Button size="sm" variant="outline" onClick={reopenPeriod} disabled={!from || !to}>
                {t("finance.reopenPeriod")}
              </Button>
            </div>
            <div className="space-y-1 text-xs">
              {(periods.data ?? []).length === 0 ? (
                <div className="text-muted-foreground">{t("finance.noPeriods")}</div>
              ) : (
                (periods.data ?? []).map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1.5"
                  >
                    <span className="font-medium">
                      {p.period_start} → {p.period_end}
                    </span>
                    <span
                      className={p.status === "closed" ? "text-destructive" : "text-emerald-600"}
                    >
                      {p.status === "closed" ? t("finance.statusClosed") : t("finance.statusOpen")}
                    </span>
                    <span className="text-muted-foreground">
                      {p.status === "closed" ? p.closed_reason || "—" : p.reopen_reason || "—"}
                    </span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label={t("finance.revenue")} value={formatCurrency(income.revenueTotal, currency)} />
        <Kpi label={t("finance.grossProfit")} value={formatCurrency(income.gross, currency)} />
        <Kpi
          label={t("finance.netProfit")}
          value={formatCurrency(income.net, currency)}
          tone={income.net >= 0 ? "good" : "bad"}
        />
        <Kpi
          label={t("finance.cashPosition")}
          value={formatCurrency(cashOnHand, currency)}
          sub={t("finance.cashPositionHint")}
        />
      </div>

      <FinancialHealth currency={currency} />

      {orgTypeOf(business) === "school" && <PayrollSummary currency={currency} />}

      <StartingPosition currency={currency} />

      <Tabs defaultValue="journal">
        <TabsList className="flex flex-wrap justify-start">
          <TabsTrigger value="journal">{t("finance.journal")}</TabsTrigger>
          <TabsTrigger value="trial">{t("finance.trialBalance")}</TabsTrigger>
          <TabsTrigger value="income">{t("finance.incomeStatement")}</TabsTrigger>
          <TabsTrigger value="balance">{t("finance.balanceSheet")}</TabsTrigger>
          <TabsTrigger value="cash">{t("finance.cashFlow")}</TabsTrigger>
          <TabsTrigger value="exceptions">
            {t("finance.exceptions")}
            {(exceptions.data ?? []).length > 0 && (
              <span className="ml-2 rounded-full bg-destructive px-1.5 text-[10px] text-destructive-foreground">
                {(exceptions.data ?? []).length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="controls">{t("finance.controls.title")}</TabsTrigger>
        </TabsList>

        {/* ---------- Journal ---------- */}
        <TabsContent value="journal" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.coverageTitle")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.coverageHint")}</p>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(coverage.data ?? []).length === 0 ? (
                <div className="text-muted-foreground">{t("common.empty")}</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-2 pr-3">{t("audit.entity")}</th>
                        <th className="py-2 pr-3">{t("finance.coverageActive")}</th>
                        <th className="py-2 pr-3">{t("finance.coverageReversed")}</th>
                        <th className="py-2 pr-3">{t("finance.coverageAudit")}</th>
                        <th className="py-2">{t("finance.coverageMissing")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(coverage.data ?? []).map((r) => (
                        <tr key={r.source_type} className="border-b last:border-0">
                          <td className="py-2 pr-3 font-medium">{r.source_type}</td>
                          <td className="py-2 pr-3">{r.active_journals}</td>
                          <td className="py-2 pr-3">{r.reversed_journals}</td>
                          <td className="py-2 pr-3">{r.audit_rows}</td>
                          <td
                            className={`py-2 ${Number(r.journals_missing_audit) > 0 ? "font-semibold text-destructive" : ""}`}
                          >
                            {r.journals_missing_audit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.journal")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.journalHint")}</p>
            </CardHeader>
            <CardContent className="space-y-3">
              {(journal.data ?? []).length === 0 && (
                <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
              )}
              {(journal.data ?? []).map((e) => (
                <div key={e.entry_id} className="rounded-lg border p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-medium">{e.memo}</div>
                    <div className="text-xs text-muted-foreground">{e.entry_date}</div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>{e.source_type}</span>
                    {e.source_id ? <span className="font-mono">{e.source_id}</span> : null}
                    {e.reversed_at ? (
                      <span className="text-destructive">{t("finance.reversed")}</span>
                    ) : null}
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-[11px]"
                      onClick={() => setTraceEntryId(e.entry_id)}
                    >
                      {t("finance.trace")}
                    </Button>
                  </div>
                  <ul className="mt-3 space-y-1.5">
                    {e.lines.map((l, i) => (
                      <li
                        key={i}
                        className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
                      >
                        <span className={num(l.credit) > 0 ? "pl-6 text-muted-foreground" : ""}>
                          {l.code} · {l.name}
                        </span>
                        <span className="tabular-nums">
                          {num(l.debit) > 0
                            ? `${t("finance.debit")} ${formatCurrency(num(l.debit), currency)}`
                            : `${t("finance.credit")} ${formatCurrency(num(l.credit), currency)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {((journal.data ?? [])[0]?.total_count ?? 0) > (journal.data ?? []).length && (
                <div className="text-xs text-muted-foreground">{t("finance.truncated")}</div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="controls" className="mt-4">
          <FinanceControls from={from} to={to} />
        </TabsContent>

        {/* ---------- Trial balance ---------- */}
        <TabsContent value="trial" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.trialBalance")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.trialHint")}</p>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="border-b bg-muted/40 text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t("finance.account")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("finance.debit")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("finance.credit")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(periodTb.data ?? []).map((r) => (
                    <tr
                      key={r.account_id}
                      onClick={() => setLedgerAccount(r)}
                      className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium">{r.name}</div>
                        <div className="text-xs text-muted-foreground">{r.code}</div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCurrency(num(r.debit), currency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCurrency(num(r.credit), currency)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-muted/40 font-semibold">
                    <td className="px-4 py-3">{t("common.total")}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatCurrency(tbTotals.debit, currency)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatCurrency(tbTotals.credit, currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- Income statement ---------- */}
        <TabsContent value="income" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.incomeStatement")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.incomeHint")}</p>
            </CardHeader>
            <CardContent className="space-y-1">
              <SectionLabel>{t("finance.revenue")}</SectionLabel>
              {income.revenue.map((r) => (
                <Line
                  key={r.account_id}
                  label={r.name}
                  value={formatCurrency(num(r.balance), currency)}
                  onClick={() => setLedgerAccount(r)}
                />
              ))}
              <Line
                label={t("finance.totalRevenue")}
                value={formatCurrency(income.revenueTotal, currency)}
                strong
              />

              <SectionLabel>{t("finance.cogs")}</SectionLabel>
              {income.cogs.map((r) => (
                <Line
                  key={r.account_id}
                  label={r.name}
                  value={formatCurrency(num(r.balance), currency)}
                  onClick={() => setLedgerAccount(r)}
                />
              ))}
              <Line
                label={t("finance.grossProfit")}
                value={formatCurrency(income.gross, currency)}
                strong
              />

              <SectionLabel>{t("finance.runningCosts")}</SectionLabel>
              {[...income.running, ...income.losses].map((r) => (
                <Line
                  key={r.account_id}
                  label={r.name}
                  value={formatCurrency(num(r.balance), currency)}
                  onClick={() => setLedgerAccount(r)}
                />
              ))}
              <Line
                label={t("finance.totalCosts")}
                value={formatCurrency(income.runningTotal + income.lossTotal, currency)}
                strong
              />

              <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 rounded-lg border bg-muted/40 p-4">
                <span className="text-sm font-semibold">{t("finance.netProfit")}</span>
                <span
                  className={`text-2xl font-bold ${income.net >= 0 ? "text-emerald-600" : "text-destructive"}`}
                >
                  {formatCurrency(income.net, currency)}
                </span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- Balance sheet ---------- */}
        <TabsContent value="balance" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{t("finance.asOf")}</span>
            <Input
              type="date"
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
              className="w-48"
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("finance.assets")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                {balanceSheet.assets.map((r) => (
                  <Line
                    key={r.account_id}
                    label={r.name}
                    value={formatCurrency(num(r.balance), currency)}
                    onClick={() => setLedgerAccount(r)}
                  />
                ))}
                <Line
                  label={t("finance.totalAssets")}
                  value={formatCurrency(balanceSheet.assetsTotal, currency)}
                  strong
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("finance.liabilitiesEquity")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                <SectionLabel>{t("finance.liabilities")}</SectionLabel>
                {balanceSheet.liabilities.map((r) => (
                  <Line
                    key={r.account_id}
                    label={r.name}
                    value={formatCurrency(num(r.balance), currency)}
                    onClick={() => setLedgerAccount(r)}
                  />
                ))}
                <Line
                  label={t("finance.totalLiabilities")}
                  value={formatCurrency(balanceSheet.liabilitiesTotal, currency)}
                  strong
                />
                <SectionLabel>{t("finance.equity")}</SectionLabel>
                {balanceSheet.equity.map((r) => (
                  <Line
                    key={r.account_id}
                    label={r.name}
                    value={formatCurrency(num(r.balance), currency)}
                    onClick={() => setLedgerAccount(r)}
                  />
                ))}
                <Line
                  label={t("finance.retainedEarnings")}
                  value={formatCurrency(balanceSheet.retained, currency)}
                />
                <Line
                  label={t("finance.totalEquity")}
                  value={formatCurrency(balanceSheet.equityTotal, currency)}
                  strong
                />
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span className="text-muted-foreground">{t("finance.checkLabel")}</span>
              <span
                className={
                  Math.abs(balanceSheet.difference) < 1
                    ? "font-semibold text-emerald-600"
                    : "font-semibold text-destructive"
                }
              >
                {Math.abs(balanceSheet.difference) < 1
                  ? t("finance.checkOk")
                  : `${t("finance.checkOff")} ${formatCurrency(balanceSheet.difference, currency)}`}
              </span>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- Cash flow ---------- */}
        <TabsContent value="cash" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.cashFlow")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.cashFlowHint")}</p>
            </CardHeader>
            <CardContent className="space-y-1">
              <Line
                label={t("finance.openingCash")}
                value={formatCurrency(num(cashPosition.data?.opening), currency)}
                strong
              />

              <SectionLabel>{t("finance.movements")}</SectionLabel>
              {cashRows.length === 0 && (
                <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
              )}
              {cashRows.map((r) => (
                <Line
                  key={r.bucket}
                  label={t(`finance.buckets.${r.bucket}`, { defaultValue: r.bucket })}
                  value={formatCurrency(num(r.inflow) - num(r.outflow), currency)}
                />
              ))}
              <Line
                label={t("finance.moneyIn")}
                value={formatCurrency(num(cashPosition.data?.inflow), currency)}
              />
              <Line
                label={t("finance.moneyOut")}
                value={formatCurrency(num(cashPosition.data?.outflow), currency)}
              />
              <Line label={t("finance.netCash")} value={formatCurrency(cashNet, currency)} strong />

              <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 rounded-lg border bg-muted/40 p-4">
                <span className="text-sm font-semibold">{t("finance.closingCash")}</span>
                <span
                  className={`text-2xl font-bold ${num(cashPosition.data?.closing) >= 0 ? "text-emerald-600" : "text-destructive"}`}
                >
                  {formatCurrency(num(cashPosition.data?.closing), currency)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-4 text-sm">
                <span className="text-muted-foreground">{t("finance.cashCheckLabel")}</span>
                <span
                  className={
                    cashReconciles
                      ? "font-semibold text-emerald-600"
                      : "font-semibold text-destructive"
                  }
                >
                  {cashReconciles
                    ? t("finance.checkOk")
                    : `${t("finance.checkOff")} ${formatCurrency(num(cashPosition.data?.closing) - num(cashPosition.data?.accounts_total), currency)}`}
                </span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="exceptions" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.exceptions")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.exceptionsHint")}</p>
            </CardHeader>
            <CardContent className="space-y-2">
              {(exceptions.data ?? []).length === 0 && (
                <div className="text-sm text-emerald-600">{t("finance.exceptionsClean")}</div>
              )}
              {(exceptions.data ?? []).map((x, i) => (
                <div
                  key={`${x.kind}-${x.entry_id ?? x.source_id ?? i}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      <span
                        className={
                          x.severity === "critical"
                            ? "text-destructive"
                            : x.severity === "high"
                              ? "text-amber-600"
                              : "text-muted-foreground"
                        }
                      >
                        {t(`finance.exceptionKinds.${x.kind}`, { defaultValue: x.kind })}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">{x.detail}</div>
                  </div>
                  {x.entry_id && (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs"
                      onClick={() => setTraceEntryId(x.entry_id)}
                    >
                      {t("finance.trace")}
                    </Button>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- Journal ---------- */}
        <TabsContent value="journal" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.coverageTitle")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.coverageHint")}</p>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(coverage.data ?? []).length === 0 ? (
                <div className="text-muted-foreground">{t("common.empty")}</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-2 pr-3">{t("audit.entity")}</th>
                        <th className="py-2 pr-3">{t("finance.coverageActive")}</th>
                        <th className="py-2 pr-3">{t("finance.coverageReversed")}</th>
                        <th className="py-2 pr-3">{t("finance.coverageAudit")}</th>
                        <th className="py-2">{t("finance.coverageMissing")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(coverage.data ?? []).map((r) => (
                        <tr key={r.source_type} className="border-b last:border-0">
                          <td className="py-2 pr-3 font-medium">{r.source_type}</td>
                          <td className="py-2 pr-3">{r.active_journals}</td>
                          <td className="py-2 pr-3">{r.reversed_journals}</td>
                          <td className="py-2 pr-3">{r.audit_rows}</td>
                          <td
                            className={`py-2 ${Number(r.journals_missing_audit) > 0 ? "font-semibold text-destructive" : ""}`}
                          >
                            {r.journals_missing_audit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("finance.journal")}</CardTitle>
              <p className="text-sm text-muted-foreground">{t("finance.journalHint")}</p>
            </CardHeader>
            <CardContent className="space-y-3">
              {(journal.data ?? []).length === 0 && (
                <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
              )}
              {(journal.data ?? []).map((e) => (
                <div key={e.entry_id} className="rounded-lg border p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-medium">{e.memo}</div>
                    <div className="text-xs text-muted-foreground">{e.entry_date}</div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>{e.source_type}</span>
                    {e.reversed_at ? (
                      <span className="text-destructive">{t("finance.reversed")}</span>
                    ) : null}
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-[11px]"
                      onClick={() => setTraceEntryId(e.entry_id)}
                    >
                      {t("finance.trace")}
                    </Button>
                  </div>
                  <ul className="mt-3 space-y-1.5">
                    {e.lines.map((l, i) => (
                      <li
                        key={i}
                        className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
                      >
                        <span className={num(l.credit) > 0 ? "pl-6 text-muted-foreground" : ""}>
                          {l.code} · {l.name}
                        </span>
                        <span className="tabular-nums">
                          {num(l.debit) > 0
                            ? `${t("finance.debit")} ${formatCurrency(num(l.debit), currency)}`
                            : `${t("finance.credit")} ${formatCurrency(num(l.credit), currency)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {((journal.data ?? [])[0]?.total_count ?? 0) > (journal.data ?? []).length && (
                <div className="text-xs text-muted-foreground">{t("finance.truncated")}</div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Sheet open={!!ledgerAccount} onOpenChange={(o) => !o && setLedgerAccount(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{ledgerAccount?.name}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-2 px-4 pb-8">
            <p className="text-sm text-muted-foreground">{t("finance.ledgerHint")}</p>
            {(ledger.data ?? []).length === 0 && (
              <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
            )}
            {(ledger.data ?? []).length >= 1000 && (
              <div className="text-xs text-muted-foreground">{t("finance.truncated")}</div>
            )}
            {(ledger.data ?? []).map((l, i) => (
              <div
                key={`${l.entry_id}-${i}`}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{l.memo}</div>
                  <div className="text-xs text-muted-foreground">
                    {l.entry_date}
                    {l.line_memo ? ` · ${l.line_memo}` : ""}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 truncate text-[11px] text-muted-foreground">
                    <span>{l.source_type}</span>
                    {l.source_id ? <span className="font-mono">{l.source_id}</span> : null}
                    {l.reversed_at ? (
                      <span className="text-destructive">{t("finance.reversed")}</span>
                    ) : null}
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-[11px]"
                      onClick={() => setTraceEntryId(l.entry_id)}
                    >
                      {t("finance.trace")}
                    </Button>
                  </div>
                </div>
                <span className="tabular-nums">
                  {num(l.debit) > 0
                    ? `+ ${formatCurrency(num(l.debit), currency)}`
                    : `- ${formatCurrency(num(l.credit), currency)}`}
                </span>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
      <Sheet open={!!traceEntryId} onOpenChange={(o) => !o && setTraceEntryId(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{t("finance.traceTitle")}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-4 px-4 pb-8">
            {trace.isLoading && (
              <div className="text-sm text-muted-foreground">{t("common.loading")}</div>
            )}
            {!trace.isLoading && !trace.data && (
              <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
            )}
            {trace.data && (
              <>
                <div className="rounded-md border p-3 text-sm">
                  <div className="font-medium">{trace.data.entry.memo}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {trace.data.entry.entry_date} · {trace.data.entry.source_type}
                    {trace.data.entry.source_id ? ` · ${trace.data.entry.source_id}` : ""}
                  </div>
                  {trace.data.entry.reversed_at && (
                    <div className="mt-1 text-xs text-destructive">{t("finance.reversed")}</div>
                  )}
                  {trace.data.entry.reverses_entry_id && (
                    <div className="mt-1 font-mono text-xs text-muted-foreground">
                      {t("finance.reverses")} {trace.data.entry.reverses_entry_id}
                    </div>
                  )}
                </div>
                <div>
                  <div className="mb-2 text-sm font-medium">{t("finance.journal")}</div>
                  <div className="space-y-1">
                    {trace.data.lines.map((l, i) => (
                      <div key={i} className="flex justify-between gap-2 text-sm">
                        <span>
                          {l.code} · {l.name}
                        </span>
                        <span className="tabular-nums">
                          {num(l.debit) > 0
                            ? `${t("finance.debit")} ${formatCurrency(num(l.debit), currency)}`
                            : `${t("finance.credit")} ${formatCurrency(num(l.credit), currency)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                {trace.data.reversals.length > 0 && (
                  <div>
                    <div className="mb-2 text-sm font-medium">{t("finance.reversalLinks")}</div>
                    {trace.data.reversals.map((r) => (
                      <div key={r.id} className="text-xs text-muted-foreground">
                        {r.entry_date} · {r.memo} · {r.relation}
                      </div>
                    ))}
                  </div>
                )}
                {trace.data.source_documents.length > 0 && (
                  <div>
                    <div className="mb-2 text-sm font-medium">{t("finance.sourceDocuments")}</div>
                    <div className="space-y-2">
                      {trace.data.source_documents.map((d, i) => (
                        <div key={i} className="rounded-md border p-3 text-xs">
                          <div className="font-medium">
                            {d.entity_type} · {d.action}
                            {d.reason ? ` · ${d.reason}` : ""}
                          </div>
                          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-[11px] text-muted-foreground">
                            {JSON.stringify(d.after_data ?? d.before_data, null, 2)}
                          </pre>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {trace.data.audit_events.length > 0 && (
                  <div>
                    <div className="mb-2 text-sm font-medium">{t("finance.traceAudit")}</div>
                    <div className="space-y-1">
                      {trace.data.audit_events.map((a) => (
                        <div key={a.id} className="text-xs text-muted-foreground">
                          {a.created_at} · {a.action} · {a.entity_type}
                          {a.actor_name ? ` · ${a.actor_name}` : ""}
                          {a.reason ? ` · ${a.reason}` : ""}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad";
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div
          className={`mt-2 text-2xl font-bold ${tone === "good" ? "text-emerald-600" : tone === "bad" ? "text-destructive" : ""}`}
        >
          {value}
        </div>
        {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </div>
  );
}

function Line({
  label,
  value,
  strong,
  onClick,
}: {
  label: string;
  value: string;
  strong?: boolean;
  onClick?: () => void;
}) {
  const cls = `flex flex-wrap items-baseline justify-between gap-2 rounded-md px-2 py-2.5 text-sm ${strong ? "font-semibold" : ""} ${onClick ? "cursor-pointer hover:bg-muted/50" : ""}`;
  return (
    <div className={cls} onClick={onClick}>
      <span className="min-w-0 break-words">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
