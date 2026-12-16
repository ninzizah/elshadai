import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { toast } from "sonner";
import {
  Archive, Baby, CalendarDays, Download, Handshake, Printer, RefreshCw, Users, WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useBusiness } from "@/hooks/useBusiness";
import { useChurchBranding } from "@/hooks/useChurchTheme";
import { NoAccess, db, useChurchRoles } from "@/components/church/people-shared";

export const REPORT_CATEGORIES = ["overview", "membership", "visitors", "baptisms", "services", "activities"] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

type RangeKey = "daily" | "monthly" | "yearly" | "custom";

type Snapshot = {
  id: string;
  report_date: string;
  status: "saved" | "no_activity" | "failed";
  totals: Record<string, number>;
  generated_at: string;
  error: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);

function rangeFor(key: RangeKey, customFrom: string, customTo: string): { from: string; to: string } {
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (key === "daily") return { from: iso(now), to: iso(now) };
  if (key === "monthly") return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
  if (key === "yearly") return { from: iso(new Date(now.getFullYear(), 0, 1)), to: iso(now) };
  return { from: customFrom || iso(now), to: customTo || iso(now) };
}

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return online;
}

/** Local drafts live only on this device and are never labelled as centrally saved. */
const DRAFT_KEY = "church-report-drafts";
type LocalDraft = { savedAt: string; from: string; to: string; report: unknown };

function loadDrafts(): LocalDraft[] {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "[]"); } catch { return []; }
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

export function ChurchReports() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { category?: string };
  const category: ReportCategory = (REPORT_CATEGORIES as readonly string[]).includes(search.category ?? "")
    ? (search.category as ReportCategory)
    : "overview";

  const { data: business } = useBusiness();
  const branding = useChurchBranding(true);
  const { canEdit, isLoading: rolesLoading } = useChurchRoles();
  const online = useOnline();

  const [range, setRange] = useState<RangeKey>("monthly");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [archiveSearch, setArchiveSearch] = useState("");
  const [drafts, setDrafts] = useState<LocalDraft[]>([]);

  useEffect(() => { setDrafts(loadDrafts()); }, []);

  const { from, to } = useMemo(() => rangeFor(range, customFrom, customTo), [range, customFrom, customTo]);

  // Idempotent server-side catch-up: fills missing daily snapshots up to yesterday.
  const catchup = useQuery({
    queryKey: ["church-reports-catchup"],
    enabled: canEdit && online,
    queryFn: async () => {
      const { data, error } = await db.rpc("church_reports_catchup");
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["church-report-snapshots"] });
      return data as { created: number; complete: boolean };
    },
    retry: 1,
  });

  const report = useQuery({
    queryKey: ["church-report", from, to],
    enabled: canEdit,
    queryFn: async () => {
      const { data, error } = await db.rpc("church_report", { p_from: from, p_to: to });
      if (error) throw error;
      return data as any;
    },
  });

  const snapshots = useQuery({
    queryKey: ["church-report-snapshots"],
    enabled: canEdit,
    queryFn: async () => {
      const { data, error } = await db
        .from("church_report_snapshots")
        .select("id, report_date, status, totals, generated_at, error")
        .order("report_date", { ascending: false })
        .limit(120);
      if (error) throw error;
      return (data ?? []) as Snapshot[];
    },
  });

  if (rolesLoading) return null;
  if (!canEdit) return <NoAccess />;

  const r = report.data;
  const fmtDate = (d: string) =>
    new Date(d + "T00:00:00").toLocaleDateString(i18n.language, { day: "numeric", month: "short", year: "numeric" });
  const fmtTime = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const filteredSnapshots = (snapshots.data ?? []).filter(
    (s) => !archiveSearch || s.report_date.includes(archiveSearch) || s.status.includes(archiveSearch.toLowerCase()),
  );
  const lastGenerated = snapshots.data?.[0]?.generated_at;

  const setCategory = (c: ReportCategory) =>
    navigate({ to: "/reports", search: { category: c }, replace: true });

  const saveLocalDraft = () => {
    if (!r) return;
    try {
      const next = [{ savedAt: new Date().toISOString(), from, to, report: r }, ...loadDrafts()].slice(0, 20);
      localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
      setDrafts(next);
      toast.success(t("church.reports.draftSaved"));
    } catch {
      toast.error(t("church.reports.draftFailed"));
    }
  };

  const summaryRows = (): string[][] => {
    if (!r) return [];
    const L = (k: string) => t(`church.reports.${k}`);
    return [
      [L("totalMembers"), String(r.membership?.total ?? 0)],
      [L("newMembers"), String(r.membership?.new_in_period ?? 0)],
      [L("totalVisitors"), String(r.visitors?.total ?? 0)],
      [L("newVisitors"), String(r.visitors?.new_in_period ?? 0)],
      [L("converted"), String(r.visitors?.converted ?? 0)],
      [L("totalBaptisms"), String(r.baptisms?.total ?? 0)],
      [L("baptismsInPeriod"), String(r.baptisms?.in_period ?? 0)],
      [L("servicesHeld"), String(r.services?.count ?? 0)],
      [L("attendanceTotal"), String(r.services?.attendance_total ?? 0)],
      [L("attendanceAvg"), String(r.services?.attendance_avg ?? 0)],
      [L("activitiesHeld"), String(r.activities?.count ?? 0)],
    ];
  };

  const buildPdf = async () => {
    if (!r) return null;
    const doc = new jsPDF();
    let y = 14;
    const logoUrl = branding.data?.logoUrl;
    if (logoUrl) {
      try {
        const res = await fetch(logoUrl);
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result as string);
          fr.onerror = reject;
          fr.readAsDataURL(blob);
        });
        const fmt = blob.type.includes("png") ? "PNG" : blob.type.includes("svg") ? "SVG" : "JPEG";
        doc.addImage(dataUrl, fmt as any, 14, y, 16, 16);
      } catch { /* logo is decorative; skip on failure */ }
    }
    doc.setFontSize(16);
    doc.text(business?.name ?? "", logoUrl ? 34 : 14, y + 7);
    doc.setFontSize(11);
    doc.text(t("church.reports.title"), logoUrl ? 34 : 14, y + 14);
    y += 24;
    doc.setFontSize(9);
    doc.text(`${fmtDate(from)} – ${fmtDate(to)} · ${t("church.reports.generated")}: ${new Date().toLocaleString(i18n.language)}`, 14, y);
    y += 4;
    autoTable(doc, {
      startY: y + 2,
      head: [[t("church.reports.measure"), t("church.reports.value")]],
      body: summaryRows(),
      styles: { fontSize: 9 },
    });
    return doc;
  };

  const downloadPdf = async () => {
    const doc = await buildPdf();
    if (!doc) return;
    doc.save(`church-report-${from}_${to}.pdf`);
  };

  const printReport = async () => {
    const doc = await buildPdf();
    if (!doc) return;
    doc.autoPrint();
    window.open(doc.output("bloburl"), "_blank");
  };

  const statusBadge = (s: Snapshot["status"]) => (
    <Badge variant={s === "saved" ? "default" : s === "failed" ? "destructive" : "secondary"}>
      {t(`church.reports.status.${s}`)}
    </Badge>
  );

  const byKind = (obj: Record<string, number> | undefined) =>
    Object.entries(obj ?? {}).map(([k, v]) => `${t(`church.reports.kinds.${k}`, k)}: ${v}`).join(" · ");

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("church.reports.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("church.reports.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => catchup.refetch()} disabled={!online || catchup.isFetching}>
            <RefreshCw className="mr-1 h-4 w-4" />{t("church.reports.generate")}
          </Button>
          <Button variant="outline" size="sm" onClick={downloadPdf} disabled={!r}>
            <Download className="mr-1 h-4 w-4" />{t("church.reports.pdf")}
          </Button>
          <Button variant="outline" size="sm" onClick={printReport} disabled={!r}>
            <Printer className="mr-1 h-4 w-4" />{t("church.reports.print")}
          </Button>
        </div>
      </div>

      {!online && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t("church.reports.offlineBanner")}</span>
        </div>
      )}

      <p className="text-xs text-muted-foreground">{t("church.reports.autoNote")}</p>

      {/* Period filter */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <Tabs value={range} onValueChange={(v) => setRange(v as RangeKey)}>
            <TabsList>
              <TabsTrigger value="daily">{t("church.reports.range.daily")}</TabsTrigger>
              <TabsTrigger value="monthly">{t("church.reports.range.monthly")}</TabsTrigger>
              <TabsTrigger value="yearly">{t("church.reports.range.yearly")}</TabsTrigger>
              <TabsTrigger value="custom">{t("church.reports.range.custom")}</TabsTrigger>
            </TabsList>
          </Tabs>
          {range === "custom" && (
            <div className="flex items-end gap-2">
              <div>
                <label className="text-xs text-muted-foreground">{t("church.reports.range.from")}</label>
                <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">{t("church.reports.range.to")}</label>
                <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
              </div>
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            {!online && (
              <Button variant="secondary" size="sm" onClick={saveLocalDraft} disabled={!r}>
                {t("church.reports.saveDraft")}
              </Button>
            )}
            {lastGenerated && (
              <span className="text-xs text-muted-foreground">
                {t("church.reports.lastGenerated")}: {fmtTime(lastGenerated)}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Category tabs */}
      <Tabs value={category} onValueChange={(v) => setCategory(v as ReportCategory)}>
        <TabsList className="flex h-auto flex-wrap">
          {REPORT_CATEGORIES.map((c) => (
            <TabsTrigger key={c} value={c}>{t(`church.reports.cats.${c}`)}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {report.isError && (
        <p className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
          {t("church.reports.loadFailed")}
        </p>
      )}

      {r && category === "overview" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Stat label={t("church.reports.totalMembers")} value={r.membership?.total ?? 0} />
          <Stat label={t("church.reports.totalVisitors")} value={r.visitors?.total ?? 0} />
          <Stat label={t("church.reports.totalBaptisms")} value={r.baptisms?.total ?? 0} />
          <Stat label={t("church.reports.servicesHeld")} value={r.services?.count ?? 0} />
          <Stat label={t("church.reports.attendanceTotal")} value={r.services?.attendance_total ?? 0} />
          <Stat label={t("church.reports.attendanceAvg")} value={r.services?.attendance_avg ?? 0} />
          <Stat label={t("church.reports.activitiesHeld")} value={r.activities?.count ?? 0} />
          <Stat label={t("church.reports.converted")} value={r.visitors?.converted ?? 0} />
        </div>
      )}

      {r && category === "membership" && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Users className="h-4 w-4" />{t("church.reports.cats.membership")}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat label={t("church.reports.totalMembers")} value={r.membership?.total ?? 0} />
              <Stat label={t("church.reports.newMembers")} value={r.membership?.new_in_period ?? 0} />
              <Stat label={t("church.reports.byStatus")} value={byKind(r.membership?.by_status) || "—"} />
            </div>
            {(r.membership?.trend ?? []).length > 0 && (
              <div>
                <div className="mb-1 text-sm font-medium">{t("church.reports.trend")}</div>
                <ul className="divide-y rounded-lg border text-sm">
                  {r.membership.trend.slice(-12).map((m: any) => (
                    <li key={m.month} className="flex justify-between p-2">
                      <span>{m.month}</span><span className="tabular-nums">{m.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {r && category === "visitors" && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Handshake className="h-4 w-4" />{t("church.reports.cats.visitors")}</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={t("church.reports.totalVisitors")} value={r.visitors?.total ?? 0} />
            <Stat label={t("church.reports.newVisitors")} value={r.visitors?.new_in_period ?? 0} />
            <Stat label={t("church.reports.converted")} value={r.visitors?.converted ?? 0} />
            <Stat label={t("church.reports.convertedInPeriod")} value={r.visitors?.converted_in_period ?? 0} />
          </CardContent>
        </Card>
      )}

      {r && category === "baptisms" && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Baby className="h-4 w-4" />{t("church.reports.cats.baptisms")}</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label={t("church.reports.totalBaptisms")} value={r.baptisms?.total ?? 0} />
            <Stat label={t("church.reports.baptismsInPeriod")} value={r.baptisms?.in_period ?? 0} />
            <Stat label={t("church.reports.linkedMembers")} value={r.baptisms?.linked_to_members ?? 0} />
          </CardContent>
        </Card>
      )}

      {r && category === "services" && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><CalendarDays className="h-4 w-4" />{t("church.reports.cats.services")}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Stat label={t("church.reports.servicesHeld")} value={r.services?.count ?? 0} />
              <Stat label={t("church.reports.attendanceTotal")} value={r.services?.attendance_total ?? 0} />
              <Stat label={t("church.reports.attendanceAvg")} value={r.services?.attendance_avg ?? 0} />
              <Stat label={t("church.reports.adults")} value={r.services?.adults ?? 0} />
              <Stat label={t("church.reports.children")} value={r.services?.children ?? 0} />
              <Stat label={t("church.reports.byType")} value={byKind(r.services?.by_type) || "—"} />
            </div>
          </CardContent>
        </Card>
      )}

      {r && category === "activities" && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Handshake className="h-4 w-4" />{t("church.reports.cats.activities")}</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label={t("church.reports.activitiesHeld")} value={r.activities?.count ?? 0} />
            <Stat label={t("church.reports.attendanceTotal")} value={r.activities?.attendance_total ?? 0} />
            <Stat label={t("church.reports.byKind")} value={byKind(r.activities?.by_kind) || "—"} />
          </CardContent>
        </Card>
      )}

      {/* Local drafts (this device only) */}
      {drafts.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">{t("church.reports.localDrafts")}</CardTitle></CardHeader>
          <CardContent>
            <p className="mb-2 text-xs text-muted-foreground">{t("church.reports.localDraftsHint")}</p>
            <ul className="divide-y rounded-lg border text-sm">
              {drafts.map((d, i) => (
                <li key={i} className="flex items-center justify-between gap-2 p-2">
                  <span>{fmtDate(d.from)} – {fmtDate(d.to)}</span>
                  <Badge variant="outline">{t("church.reports.status.pending")}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Archive */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Archive className="h-4 w-4" />{t("church.reports.archive")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            placeholder={t("church.reports.archiveSearch")}
            value={archiveSearch}
            onChange={(e) => setArchiveSearch(e.target.value)}
          />
          {filteredSnapshots.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("church.reports.archiveEmpty")}</p>
          ) : (
            <ul className="divide-y rounded-lg border text-sm">
              {filteredSnapshots.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                  <div>
                    <div className="font-medium">{fmtDate(s.report_date)}</div>
                    <div className="text-xs text-muted-foreground">
                      {t("church.reports.generated")}: {fmtTime(s.generated_at)}
                      {s.status === "failed" && s.error ? ` · ${s.error}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {s.status !== "failed" && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {t("church.reports.snapshotLine", {
                          services: s.totals?.services ?? 0,
                          attendance: s.totals?.attendance ?? 0,
                          members: s.totals?.members_registered ?? 0,
                        })}
                      </span>
                    )}
                    {statusBadge(s.status)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
