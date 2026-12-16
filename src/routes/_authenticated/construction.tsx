import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency } from "@/lib/format";
import { AlertTriangle, HardHat, Plus, Truck } from "lucide-react";
import {
  todayIso,
  useConstructionMode,
  useProjectExpenses,
  useProjects,
  usePurchases,
  type Project,
} from "@/hooks/useConstruction";
import { NewProjectDialog } from "@/components/construction/new-project-dialog";
import { useState } from "react";

export const Route = createFileRoute("/_authenticated/construction")({
  head: () => ({
    meta: [
      { title: "Construction projects — Elshadai" },
      { name: "description", content: "Every building project, its progress, budget, spending and what needs attention." },
      { property: "og:title", content: "Construction projects — Elshadai" },
      { property: "og:description", content: "Track project progress, money spent and problems in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ConstructionHome,
});

function ConstructionHome() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const { canManage } = useConstructionMode();
  const [open, setOpen] = useState(false);

  const projects = useProjects();
  const purchases = usePurchases();
  const expenses = useProjectExpenses();
  const today = todayIso();

  const stages = useQuery({
    queryKey: ["construction-stages-all"],
    queryFn: async () => {
      const { data, error } = await supabase.from("construction_stages").select("project_id, progress_pct, weight");
      if (error) throw error;
      return data ?? [];
    },
  });
  const materials = useQuery({
    queryKey: ["construction-materials-all"],
    queryFn: async () => {
      const { data, error } = await supabase.from("construction_materials").select("id, project_id, name, unit, min_qty");
      if (error) throw error;
      return data ?? [];
    },
  });
  const usage = useQuery({
    queryKey: ["construction-usage-all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("construction_material_usage")
        .select("material_id, quantity, voided_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const activity = useQuery({
    queryKey: ["construction-activity-all"],
    queryFn: async () => {
      const { data, error } = await supabase.from("construction_activity").select("project_id, activity_date");
      if (error) throw error;
      return data ?? [];
    },
  });

  const list = projects.data ?? [];
  const livePurchases = (purchases.data ?? []).filter((p) => !p.voided_at);
  const liveExpenses = (expenses.data ?? []).filter((e) => !e.voided_at);

  const progressOf = (id: string) => {
    const rows = (stages.data ?? []).filter((s: any) => s.project_id === id);
    const weight = rows.reduce((s: number, r: any) => s + Math.max(0, Number(r.weight)), 0);
    if (!weight) return 0;
    return Math.round(rows.reduce((s: number, r: any) => s + Number(r.progress_pct) * Math.max(0, Number(r.weight)), 0) / weight);
  };
  const spentOf = (id: string) =>
    livePurchases.filter((p) => p.project_id === id).reduce((s, p) => s + Number(p.amount), 0) +
    liveExpenses.filter((e) => e.project_id === id).reduce((s, e) => s + Number(e.amount), 0);

  const active = list.filter((p) => p.status === "active");
  const completed = list.filter((p) => p.status === "completed");
  const totalBudget = list.reduce((s, p) => s + Number(p.budget), 0);
  const totalSpent = list.reduce((s, p) => s + spentOf(p.id), 0);
  const overall = list.length ? Math.round(list.reduce((s, p) => s + progressOf(p.id), 0) / list.length) : 0;

  const alerts: string[] = [];
  for (const p of list) {
    if (p.status === "completed") continue;
    const prog = progressOf(p.id);
    const spent = spentOf(p.id);
    const budget = Number(p.budget);
    if (p.expected_end_date && p.expected_end_date < today && prog < 100) {
      alerts.push(t("construction.alerts.behind", { project: p.name, date: p.expected_end_date }));
    }
    if (budget > 0 && spent > budget) {
      alerts.push(t("construction.alerts.overspent", { project: p.name, amount: formatCurrency(spent - budget, currency) }));
    } else if (budget > 0 && spent / budget >= 0.9) {
      alerts.push(t("construction.alerts.nearBudget", { project: p.name, pct: Math.round((spent / budget) * 100) }));
    }
    const last = (activity.data ?? [])
      .filter((a: any) => a.project_id === p.id)
      .map((a: any) => a.activity_date)
      .sort()
      .pop();
    if (p.status === "active" && (!last || last < today)) {
      alerts.push(t("construction.alerts.noActivity", { project: p.name }));
    }
    if (prog >= 90 && prog < 100) alerts.push(t("construction.alerts.nearDone", { project: p.name, pct: prog }));
    for (const m of (materials.data ?? []).filter((m: any) => m.project_id === p.id)) {
      if (Number((m as any).min_qty) <= 0) continue;
      const bought = livePurchases
        .filter((x) => x.material_id === (m as any).id)
        .reduce((s, x) => s + Number(x.quantity), 0);
      const used = (usage.data ?? [])
        .filter((u: any) => u.material_id === (m as any).id && !u.voided_at)
        .reduce((s: number, u: any) => s + Number(u.quantity), 0);
      if (bought - used <= Number((m as any).min_qty)) {
        alerts.push(
          t("construction.alerts.lowMaterial", {
            project: p.name,
            material: (m as any).name,
            qty: bought - used,
            unit: (m as any).unit,
          }),
        );
      }
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("construction.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("construction.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to="/construction-suppliers">
              <Truck className="mr-2 h-4 w-4" />
              {t("construction.suppliers.title")}
            </Link>
          </Button>
          {canManage && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              {t("construction.newProject")}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label={t("construction.activeProjects")} value={String(active.length)} hint={t("construction.completedProjects", { count: completed.length })} />
        <Stat label={t("construction.totalBudget")} value={formatCurrency(totalBudget, currency)} hint={t("construction.totalSpentHint", { amount: formatCurrency(totalSpent, currency) })} />
        <Stat label={t("construction.remaining")} value={formatCurrency(totalBudget - totalSpent, currency)} hint={t("construction.overallProgress", { pct: overall })} />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4" />
            {t("construction.attention")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("construction.allGood")}</p>
          ) : (
            <ul className="space-y-2">
              {alerts.map((a) => (
                <li key={a} className="rounded-md border bg-muted/40 p-3 text-sm leading-relaxed">
                  {a}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold">{t("construction.projects")}</h2>
        {list.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">{t("construction.noProjects")}</CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {list.map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                currency={currency}
                progress={progressOf(p.id)}
                spent={spentOf(p.id)}
              />
            ))}
          </div>
        )}
      </div>

      <NewProjectDialog
        open={open}
        onOpenChange={setOpen}
        onSaved={async () => {
          await qc.invalidateQueries({ queryKey: ["construction-projects"] });
          await qc.invalidateQueries({ queryKey: ["construction-stages-all"] });
        }}
      />
    </div>
  );
}

function ProjectCard({
  project,
  currency,
  progress,
  spent,
}: {
  project: Project;
  currency: string;
  progress: number;
  spent: number;
}) {
  const { t } = useTranslation();
  const budget = Number(project.budget);
  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <Link to="/construction/$id" params={{ id: project.id }} className="text-base font-semibold hover:underline">
              {project.name}
            </Link>
            <p className="text-sm text-muted-foreground">
              {[project.beneficiary, project.location].filter(Boolean).join(" · ") || t("construction.noDetails")}
            </p>
          </div>
          <Badge variant={project.status === "completed" ? "secondary" : "default"}>
            {t(`construction.status.${project.status}`)}
          </Badge>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t("construction.progress")}</span>
            <span className="font-medium">{progress}%</span>
          </div>
          <Progress value={progress} />
        </div>

        <div className="grid grid-cols-3 gap-3 text-sm">
          <div>
            <div className="text-xs text-muted-foreground">{t("construction.budget")}</div>
            <div className="font-medium">{formatCurrency(budget, currency)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{t("construction.spent")}</div>
            <div className="font-medium">{formatCurrency(spent, currency)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{t("construction.remaining")}</div>
            <div className="font-medium">{formatCurrency(budget - spent, currency)}</div>
          </div>
        </div>

        <Button variant="outline" size="sm" asChild className="w-full">
          <Link to="/construction/$id" params={{ id: project.id }}>
            <HardHat className="mr-2 h-4 w-4" />
            {t("construction.openProject")}
          </Link>
        </Button>
      </CardContent>
    </Card>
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
