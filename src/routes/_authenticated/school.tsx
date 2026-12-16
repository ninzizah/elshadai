import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency } from "@/lib/format";
import {
  monthStartIso,
  todayIso,
  useSchoolPurchases,
  useStudentBalances,
  useStudents,
  useSchoolBudgets,
} from "@/hooks/useSchool";
import { AlertTriangle, GraduationCap, Receipt, Truck, Wallet } from "lucide-react";

export const Route = createFileRoute("/_authenticated/school")({
  head: () => ({
    meta: [
      { title: "School — Elshadai" },
      { name: "description", content: "School fees collected, money still owed, expenses and the school's money position at a glance." },
      { property: "og:title", content: "School — Elshadai" },
      { property: "og:description", content: "Fees, payments, expenses and financial position for your school." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SchoolHome,
});

function SchoolHome() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const month = monthStartIso();
  const today = todayIso();

  const students = useStudents();
  const { map: balances, fees, payments } = useStudentBalances();
  const purchases = useSchoolPurchases();
  const budgets = useSchoolBudgets(month);

  const expenses = useQuery({
    queryKey: ["school-expenses", month],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expenses")
        .select("amount, category_name, created_at")
        .is("voided_at", null)
        .gte("created_at", `${month}T00:00:00`);
      if (error) throw error;
      return data ?? [];
    },
  });

  const livePurchases = (purchases.data ?? []).filter((p) => !p.voided_at);
  const monthPayments = (payments.data ?? []).filter((p) => !p.voided_at && p.paid_on >= month);
  const collected = monthPayments.reduce((s, p) => s + Number(p.amount), 0);
  const outstanding = Object.values(balances).reduce((s, b) => s + Math.max(0, b.balance), 0);
  const monthPurchases = livePurchases.filter((p) => p.purchase_date >= month);
  const spent =
    monthPurchases.reduce((s, p) => s + Number(p.amount), 0) +
    (expenses.data ?? []).reduce((s, e) => s + Number(e.amount), 0);
  const owedToSuppliers = livePurchases.reduce((s, p) => s + Math.max(0, Number(p.amount) - Number(p.amount_paid)), 0);

  const byMethod = monthPayments.reduce<Record<string, number>>((acc, p) => {
    acc[p.method] = (acc[p.method] ?? 0) + Number(p.amount);
    return acc;
  }, {});

  const owing = Object.entries(balances).filter(([, b]) => b.balance > 0).length;
  const overdue = (fees.data ?? []).filter(
    (f) => !f.voided_at && f.kind !== "discount" && f.due_date && f.due_date < today && (balances[f.student_id]?.balance ?? 0) > 0,
  ).length;
  const spentByCategory = [...monthPurchases.map((p) => ({ c: p.category_name, a: Number(p.amount) })),
    ...(expenses.data ?? []).map((e: any) => ({ c: e.category_name, a: Number(e.amount) }))]
    .reduce<Record<string, number>>((acc, r) => {
      if (r.c) acc[r.c] = (acc[r.c] ?? 0) + r.a;
      return acc;
    }, {});
  const overBudget = (budgets.data ?? []).filter((b) => (spentByCategory[b.category_name] ?? 0) > Number(b.planned_amount));

  const alerts: string[] = [];
  if (overdue > 0) alerts.push(t("school.alerts.overdue", { count: overdue }));
  if (outstanding > 0) alerts.push(t("school.alerts.outstanding", { amount: formatCurrency(outstanding, currency), count: owing }));
  if (owedToSuppliers > 0) alerts.push(t("school.alerts.suppliers", { amount: formatCurrency(owedToSuppliers, currency) }));
  for (const b of overBudget) {
    alerts.push(
      t("school.alerts.overBudget", {
        category: b.category_name,
        planned: formatCurrency(Number(b.planned_amount), currency),
        actual: formatCurrency(spentByCategory[b.category_name] ?? 0, currency),
      }),
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("school.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("school.thisMonth")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link to="/students"><GraduationCap className="mr-2 h-4 w-4" />{t("school.nav.students")}</Link></Button>
          <Button variant="outline" asChild><Link to="/school-purchases"><Truck className="mr-2 h-4 w-4" />{t("school.nav.purchases")}</Link></Button>
          <Button variant="outline" asChild><Link to="/school-budget"><Receipt className="mr-2 h-4 w-4" />{t("school.nav.budget")}</Link></Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("school.collected")} value={formatCurrency(collected, currency)} hint={t("school.collectedHint")} />
        <Stat label={t("school.outstanding")} value={formatCurrency(outstanding, currency)} hint={t("school.outstandingHint", { count: owing })} />
        <Stat label={t("school.spent")} value={formatCurrency(spent, currency)} hint={t("school.spentHint")} />
        <Stat label={t("school.studentsCount")} value={String((students.data ?? []).length)} hint={t("school.studentsHint")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base"><Wallet className="h-4 w-4" />{t("school.moneyIn")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {Object.keys(byMethod).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("school.noMoneyIn")}</p>
            ) : (
              Object.entries(byMethod).map(([method, amount]) => (
                <div key={method} className="flex items-center justify-between gap-4 border-b pb-2 last:border-0 last:pb-0">
                  <span className="text-sm">{t(`payment.${method}`, { defaultValue: method })}</span>
                  <span className="text-sm font-semibold">{formatCurrency(amount, currency)}</span>
                </div>
              ))
            )}
            <div className="flex items-center justify-between gap-4 pt-1">
              <span className="text-sm text-muted-foreground">{t("school.owedToSuppliers")}</span>
              <span className="text-sm font-semibold">{formatCurrency(owedToSuppliers, currency)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4" />{t("school.attention")}</CardTitle>
          </CardHeader>
          <CardContent>
            {alerts.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("school.allGood")}</p>
            ) : (
              <ul className="space-y-2">
                {alerts.map((a) => (
                  <li key={a} className="rounded-md border bg-muted/40 p-3 text-sm leading-relaxed">{a}</li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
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
