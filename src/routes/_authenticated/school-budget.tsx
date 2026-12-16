import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Loader2, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency } from "@/lib/format";
import { usePayrollRuns } from "@/hooks/usePayroll";
import { monthStartIso, useSchoolBudgets, useSchoolPurchases } from "@/hooks/useSchool";

export const Route = createFileRoute("/_authenticated/school-budget")({
  head: () => ({
    meta: [
      { title: "School budget — Elshadai" },
      { name: "description", content: "Compare planned school spending with what was actually spent each month, with early warnings." },
      { property: "og:title", content: "School budget — Elshadai" },
      { property: "og:description", content: "Planned versus actual spending for your school, month by month." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SchoolBudget,
});

function monthEnd(monthIso: string) {
  const d = new Date(monthIso);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
}

function SchoolBudget() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthStartIso().slice(0, 7));
  const monthIso = `${month}-01`;
  const budgets = useSchoolBudgets(monthIso);
  const purchases = useSchoolPurchases();
  const payrollRuns = usePayrollRuns();

  const [category, setCategory] = useState("");
  const [planned, setPlanned] = useState("");

  const expenses = useQuery({
    queryKey: ["school-budget-expenses", monthIso],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expenses")
        .select("amount, category_name, created_at")
        .is("voided_at", null)
        .gte("created_at", `${monthIso}T00:00:00`)
        .lte("created_at", `${monthEnd(monthIso)}T23:59:59`);
      if (error) throw error;
      return data ?? [];
    },
  });

  const actual = useMemo(() => {
    const out: Record<string, number> = {};
    const end = monthEnd(monthIso);
    for (const p of purchases.data ?? []) {
      if (p.voided_at) continue;
      if (p.purchase_date < monthIso || p.purchase_date > end) continue;
      const key = p.category_name || t("school.budget.uncategorised");
      out[key] = (out[key] ?? 0) + Number(p.amount);
    }
    for (const e of (expenses.data ?? []) as any[]) {
      const key = e.category_name || t("school.budget.uncategorised");
      out[key] = (out[key] ?? 0) + Number(e.amount);
    }
    // Approved payroll counts as salary spending for its month.
    const run = (payrollRuns.data ?? []).find((r) => r.period_month === monthIso && (r.status === "approved" || r.status === "paid"));
    if (run) {
      const label = t("payroll.budgetCategory");
      const key = (budgets.data ?? []).find((b) => b.category_name.trim().toLowerCase() === label.toLowerCase())?.category_name ?? label;
      out[key] = (out[key] ?? 0) + Number(run.total_gross);
    }
    return out;
  }, [purchases.data, expenses.data, payrollRuns.data, budgets.data, monthIso, t]);

  const rows = useMemo(() => {
    const names = new Set<string>([...(budgets.data ?? []).map((b) => b.category_name), ...Object.keys(actual)]);
    return [...names].sort().map((name) => {
      const plan = Number((budgets.data ?? []).find((b) => b.category_name === name)?.planned_amount ?? 0);
      const spent = actual[name] ?? 0;
      return { name, plan, spent, pct: plan > 0 ? Math.min(200, (spent / plan) * 100) : 0 };
    });
  }, [budgets.data, actual]);

  const totalPlan = rows.reduce((s, r) => s + r.plan, 0);
  const totalSpent = rows.reduce((s, r) => s + r.spent, 0);

  const save = useMutation({
    mutationFn: async () => {
      if (!category.trim()) throw new Error(t("school.budget.categoryRequired"));
      if (!(Number(planned) >= 0) || planned === "") throw new Error(t("school.invalidAmount"));
      const { error } = await supabase.from("school_budgets").upsert(
        {
          business_id: business!.id,
          period_month: monthIso,
          category_name: category.trim(),
          planned_amount: Number(planned),
        },
        { onConflict: "business_id,period_month,category_name" },
      );
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("common.success"));
      setCategory(""); setPlanned("");
      await qc.invalidateQueries({ queryKey: ["school-budgets", monthIso] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("school.budget.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("school.budget.subtitle")}</p>
        </div>
        <div className="space-y-2">
          <Label>{t("school.budget.month")}</Label>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-48" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t("school.budget.planned")} value={formatCurrency(totalPlan, currency)} />
        <Stat label={t("school.budget.actual")} value={formatCurrency(totalSpent, currency)} />
        <Stat
          label={t("school.budget.difference")}
          value={formatCurrency(totalPlan - totalSpent, currency)}
          hint={totalSpent > totalPlan ? t("school.budget.overSummary") : t("school.budget.withinSummary")}
        />
      </div>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">{t("school.budget.setPlan")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-2">
            <Label>{t("school.budget.category")}</Label>
            <Input value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>{t("school.budget.plannedAmount")}</Label>
            <Input value={planned} onChange={(e) => setPlanned(e.target.value)} inputMode="decimal" />
          </div>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            {t("common.save")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">{t("school.budget.comparison")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            rows.map((r) => (
              <div key={r.name} className="space-y-2 rounded-lg border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{r.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {formatCurrency(r.spent, currency)} / {r.plan > 0 ? formatCurrency(r.plan, currency) : t("school.budget.noPlan")}
                  </span>
                </div>
                {r.plan > 0 && <Progress value={r.pct} />}
                {r.plan > 0 && r.spent > r.plan && (
                  <p className="text-sm text-destructive">
                    {t("school.budget.over", { amount: formatCurrency(r.spent - r.plan, currency) })}
                  </p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 p-5">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="text-2xl font-bold leading-tight">{value}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}
