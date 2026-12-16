import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";
import { monthStartIso } from "@/hooks/useSchool";
import { db, usePayrollRuns, useStaffAdvances } from "@/hooks/usePayroll";

/** Payroll figures for the School Financial Center. Reads the same payroll records — nothing re-entered. */
export function PayrollSummary({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const runs = usePayrollRuns();
  const advances = useStaffAdvances();
  const month = monthStartIso();
  const salaryLabel = t("payroll.budgetCategory");
  const budget = useQuery({
    queryKey: ["school-budgets-salary", month, salaryLabel],
    queryFn: async () => {
      const { data, error } = await db.from("school_budgets").select("category_name, planned_amount").eq("period_month", month);
      if (error) throw error;
      return ((data ?? []) as { category_name: string; planned_amount: number }[])
        .filter((b) => b.category_name.trim().toLowerCase() === salaryLabel.toLowerCase())
        .reduce((s, b) => s + Number(b.planned_amount), 0);
    },
  });
  const current = (runs.data ?? []).find((r) => r.period_month === month && r.status !== "corrected");
  const used = current && (current.status === "approved" || current.status === "paid") ? Number(current.total_gross) : 0;
  const payable = (runs.data ?? []).filter((r) => r.status === "approved").reduce((s, r) => s + Number(r.total_net), 0);
  const owed = (advances.data ?? []).filter((a) => a.status === "paid").reduce((s, a) => s + Number(a.amount) - Number(a.repaid_amount), 0);
  const planned = budget.data ?? 0;
  const items = [
    [t("payroll.thisMonth"), formatCurrency(Number(current?.total_gross ?? 0), currency)],
    [t("payroll.outstandingAdvances"), formatCurrency(owed, currency)],
    [t("payroll.staffPayable"), formatCurrency(payable, currency)],
    [t("payroll.salaryBudgetUsed"), planned > 0 ? formatCurrency(used, currency) + ` (${Math.round((used / planned) * 100)}%)` : formatCurrency(used, currency)],
    [t("payroll.salaryBudgetLeft"), planned > 0 ? formatCurrency(planned - used, currency) : t("payroll.noSalaryBudget")],
  ];
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>{t("payroll.title")}</CardTitle>
        <Link to="/payroll" className="text-sm font-medium text-primary underline-offset-4 hover:underline">{t("payroll.open")}</Link>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {items.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-muted/50 p-3">
            <div className="text-xs text-muted-foreground">{k}</div>
            <div className="text-base font-semibold">{v}</div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
