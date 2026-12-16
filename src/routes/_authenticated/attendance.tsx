import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarCheck } from "lucide-react";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import { formatCurrency, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/attendance")({
  head: () => ({
    meta: [
      { title: "Attendance & performance — Elshadai" },
      { name: "description", content: "Mark who worked each day and see how much each employee sold." },
      { property: "og:title", content: "Attendance & performance — Elshadai" },
      { property: "og:description", content: "Mark who worked each day and see how much each employee sold." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AttendancePage,
});

const STATUSES = ["present", "late", "absent", "leave"] as const;
type Status = (typeof STATUSES)[number];

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function AttendancePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const [date, setDate] = useState(todayIso());
  const [notes, setNotes] = useState<Record<string, string>>({});

  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("staff_profiles")
        .select("id, user_id, full_name, role, is_active")
        .order("full_name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const attendance = useQuery({
    queryKey: ["attendance", date],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("staff_attendance")
        .select("id, staff_id, status, note")
        .eq("work_date", date);
      if (error) throw error;
      return data ?? [];
    },
  });

  // Last 30 days of sales, so each employee's contribution is visible.
  const performance = useQuery({
    queryKey: ["staff-performance"],
    queryFn: async () => {
      const from = new Date();
      from.setDate(from.getDate() - 29);
      from.setHours(0, 0, 0, 0);
      const { data, error } = await supabase
        .from("sales")
        .select("staff_id, total, profit")
        .gte("created_at", from.toISOString());
      if (error) throw error;
      const byStaff: Record<string, { total: number; profit: number; count: number }> = {};
      for (const s of data ?? []) {
        const key = s.staff_id ?? "unknown";
        byStaff[key] ??= { total: 0, profit: 0, count: 0 };
        byStaff[key].total += Number(s.total);
        byStaff[key].profit += Number(s.profit);
        byStaff[key].count += 1;
      }
      return byStaff;
    },
  });

  const attendanceByStaff = useMemo(() => {
    const map: Record<string, { status: Status; note: string | null }> = {};
    for (const a of attendance.data ?? []) map[a.staff_id] = { status: a.status as Status, note: a.note };
    return map;
  }, [attendance.data]);

  const mark = useMutation({
    mutationFn: async ({ staffId, status }: { staffId: string; status: Status }) => {
      const { error } = await supabase.from("staff_attendance").upsert(
        {
          business_id: business!.id,
          staff_id: staffId,
          work_date: date,
          status,
          note: notes[staffId]?.trim() || null,
          recorded_by: me?.userId ?? null,
        },
        { onConflict: "staff_id,work_date" },
      );
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("attendance.saved"));
      await qc.invalidateQueries({ queryKey: ["attendance", date] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("common.error")),
  });

  if (me && !me.isOwner && !me.isManager) {
    return <div className="rounded border p-4 text-sm text-muted-foreground">{t("staff.onlyManagers")}</div>;
  }

  const activeStaff = (staff.data ?? []).filter((s: any) => s.is_active);
  const presentCount = activeStaff.filter((s: any) => {
    const st = attendanceByStaff[s.id]?.status;
    return st === "present" || st === "late";
  }).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("attendance.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("attendance.subtitle")}</p>
        </div>
        <div>
          <Label className="text-xs">{t("attendance.day")}</Label>
          <Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
        <CalendarCheck className="h-4 w-4 shrink-0 text-primary" />
        <span>{t("attendance.summary", { present: presentCount, total: activeStaff.length })}</span>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("attendance.markTitle")}</CardTitle></CardHeader>
        <CardContent>
          {activeStaff.length === 0 ? (
            <div className="text-sm text-muted-foreground">{t("staff.empty")}</div>
          ) : (
            <ul className="space-y-3">
              {activeStaff.map((s: any) => {
                const current = attendanceByStaff[s.id];
                return (
                  <li key={s.id} className="space-y-2 rounded border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{s.full_name}</div>
                        <div className="text-xs text-muted-foreground">{t(`staff.roles.${s.role}`)}</div>
                      </div>
                      {current && (
                        <Badge variant={current.status === "absent" ? "destructive" : "default"}>
                          {t(`attendance.status.${current.status}`)}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {STATUSES.map((st) => (
                        <Button
                          key={st}
                          size="sm"
                          variant={current?.status === st ? "default" : "outline"}
                          disabled={mark.isPending}
                          onClick={() => mark.mutate({ staffId: s.id, status: st })}
                        >
                          {t(`attendance.status.${st}`)}
                        </Button>
                      ))}
                    </div>
                    <Input
                      value={notes[s.id] ?? current?.note ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [s.id]: e.target.value }))}
                      maxLength={200}
                      placeholder={t("attendance.notePlaceholder")}
                      className="h-8 text-sm"
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("attendance.performanceTitle")}</CardTitle>
          <p className="text-sm text-muted-foreground">{t("attendance.performanceHint")}</p>
        </CardHeader>
        <CardContent>
          {activeStaff.length === 0 ? (
            <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
          ) : (
            <ul className="space-y-2">
              {activeStaff.map((s: any) => {
                const p = performance.data?.[s.user_id] ?? { total: 0, profit: 0, count: 0 };
                return (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
                    <span className="font-medium">{s.full_name}</span>
                    <span className="text-muted-foreground">
                      {formatNumber(p.count)} {t("attendance.salesCount")} · {formatCurrency(p.total, currency)} · {t("common.profit")} {formatCurrency(p.profit, currency)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
