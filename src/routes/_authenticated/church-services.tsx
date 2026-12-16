import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BarChart3, Pencil, Plus, Trash2, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/church-services")({
  head: () => ({
    meta: [
      { title: "Services & attendance — Elshadai" },
      { name: "description", content: "Record church services and how many people attended, with weekly and monthly totals." },
      { property: "og:title", content: "Services & attendance — Elshadai" },
      { property: "og:description", content: "Church services, attendance history and simple weekly or monthly summaries." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ServicesPage,
});

const TYPES = ["sunday", "midweek", "prayer", "youth", "special", "other"] as const;
type Service = {
  id: string; service_date: string; service_type: string; title: string | null; notes: string | null;
  adults: number | null; children: number | null; attendance_total: number | null;
};
const db = supabase as any;
const today = () => new Date().toISOString().slice(0, 10);

function weekStart(d: string) {
  const dt = new Date(d + "T00:00:00Z");
  const day = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - day);
  return dt.toISOString().slice(0, 10);
}

function ServicesPage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Service | "new" | null>(null);
  const [period, setPeriod] = useState<"week" | "month">("week");

  const roles = useQuery({
    queryKey: ["my-church-roles"],
    queryFn: async () => { const { data, error } = await db.rpc("my_church_roles"); if (error) throw error; return (data ?? []) as string[]; },
  });
  const canEdit = (roles.data ?? []).some((r) => r === "pastor" || r === "secretary");
  const canDelete = (roles.data ?? []).includes("pastor");

  const list = useQuery({
    queryKey: ["church-services"],
    queryFn: async () => {
      const { data, error } = await db.from("church_services")
        .select("id, service_date, service_type, title, notes, adults, children, attendance_total")
        .order("service_date", { ascending: false }).limit(500);
      if (error) throw error;
      return (data ?? []) as Service[];
    },
  });

  const summary = useMemo(() => {
    const m = new Map<string, { total: number; services: number }>();
    for (const s of list.data ?? []) {
      const k = period === "week" ? weekStart(s.service_date) : s.service_date.slice(0, 7);
      const e = m.get(k) ?? { total: 0, services: 0 };
      e.services += 1; e.total += s.attendance_total ?? 0;
      m.set(k, e);
    }
    return [...m.entries()].slice(0, 8);
  }, [list.data, period]);

  const fmtDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const fmtKey = (k: string) => period === "week"
    ? t("church.services.weekOf", { date: new Date(k + "T00:00:00").toLocaleDateString(i18n.language, { day: "numeric", month: "short" }) })
    : new Date(k + "-01T00:00:00").toLocaleDateString(i18n.language, { month: "long", year: "numeric" });

  async function remove(s: Service) {
    if (!confirm(t("church.services.confirmDelete"))) return;
    const { error } = await db.from("church_services").delete().eq("id", s.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["church-services"] });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Users className="mt-1 h-7 w-7 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">{t("church.services.title")}</h1>
            <p className="text-muted-foreground">{t("church.services.subtitle")}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link to="/reports" search={{ category: "services" }}>
              <BarChart3 className="mr-1 h-4 w-4" />{t("church.reports.viewReports")}
            </Link>
          </Button>
          {canEdit && <Button size="lg" onClick={() => setEdit("new")}><Plus className="mr-2 h-5 w-5" />{t("church.services.add")}</Button>}
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg">{t("church.services.summary")}</CardTitle>
          <div className="grid grid-cols-2 gap-2">
            <Button variant={period === "week" ? "default" : "outline"} onClick={() => setPeriod("week")}>{t("church.services.weekly")}</Button>
            <Button variant={period === "month" ? "default" : "outline"} onClick={() => setPeriod("month")}>{t("church.services.monthly")}</Button>
          </div>
        </CardHeader>
        <CardContent>
          {summary.length === 0 ? <p className="text-muted-foreground">{t("church.services.empty")}</p> : (
            <ul className="divide-y">
              {summary.map(([k, v]) => (
                <li key={k} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <div className="font-medium">{fmtKey(k)}</div>
                    <div className="text-sm text-muted-foreground">{t("church.services.servicesCount", { count: v.services })}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-semibold">{v.total.toLocaleString(i18n.language)}</div>
                    <div className="text-sm text-muted-foreground">{t("church.services.avg", { n: Math.round(v.total / v.services).toLocaleString(i18n.language) })}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">{t("church.services.history")}</CardTitle></CardHeader>
        <CardContent>
          {(list.data ?? []).length === 0 ? <p className="text-muted-foreground">{t("church.services.empty")}</p> : (
            <ul className="space-y-3">
              {list.data!.map((s) => (
                <li key={s.id} className="rounded-lg border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm text-muted-foreground">{fmtDate(s.service_date)}</div>
                      <div className="break-words font-medium">{s.title || t(`church.services.types.${s.service_type}`)}</div>
                      {s.title && <div className="text-sm text-muted-foreground">{t(`church.services.types.${s.service_type}`)}</div>}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-xl font-semibold">{s.attendance_total == null ? "—" : s.attendance_total.toLocaleString(i18n.language)}</div>
                      {(s.adults != null || s.children != null) && (
                        <div className="text-sm text-muted-foreground">{t("church.services.split", { a: s.adults ?? 0, c: s.children ?? 0 })}</div>
                      )}
                    </div>
                  </div>
                  {s.notes && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{s.notes}</p>}
                  {(canEdit || canDelete) && (
                    <div className="mt-3 flex gap-2">
                      {canEdit && <Button variant="outline" onClick={() => setEdit(s)}><Pencil className="mr-2 h-4 w-4" />{t("common.edit")}</Button>}
                      {canDelete && <Button variant="ghost" onClick={() => remove(s)} aria-label={t("common.delete")}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!canEdit && <p className="pt-4 text-sm text-muted-foreground">{t("church.services.readOnly")}</p>}
        </CardContent>
      </Card>

      {edit && <ServiceDialog service={edit === "new" ? null : edit} onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); qc.invalidateQueries({ queryKey: ["church-services"] }); }} />}
    </div>
  );
}

function ServiceDialog({ service, onClose, onSaved }: { service: Service | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [date, setDate] = useState(service?.service_date ?? today());
  const [type, setType] = useState(service?.service_type ?? "sunday");
  const [title, setTitle] = useState(service?.title ?? "");
  const [adults, setAdults] = useState(service?.adults?.toString() ?? "");
  const [children, setChildren] = useState(service?.children?.toString() ?? "");
  const [total, setTotal] = useState(service?.adults == null && service?.children == null ? service?.attendance_total?.toString() ?? "" : "");
  const [notes, setNotes] = useState(service?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const split = adults !== "" || children !== "";
  const toInt = (v: string) => (v === "" ? null : Math.max(0, Math.floor(Number(v))));

  async function save() {
    if (!date) return toast.error(t("church.services.dateRequired"));
    const row = {
      service_date: date, service_type: type, title: title.trim() || null, notes: notes.trim() || null,
      adults: toInt(adults), children: toInt(children), attendance_total: split ? null : toInt(total),
    };
    setBusy(true);
    const { error } = service
      ? await db.from("church_services").update(row).eq("id", service.id)
      : await db.from("church_services").insert(row);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("church.services.saved"));
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{service ? t("church.services.edit") : t("church.services.add")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label>{t("church.services.date")}</Label><Input className="h-12" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="space-y-2">
              <Label>{t("church.services.type")}</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                <SelectContent>{TYPES.map((x) => <SelectItem key={x} value={x}>{t(`church.services.types.${x}`)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2"><Label>{t("church.services.titleLabel")}</Label><Input className="h-12" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-2">
            <Label>{t("church.services.attendance")}</Label>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><span className="text-sm text-muted-foreground">{t("church.services.adults")}</span><Input className="h-12" inputMode="numeric" value={adults} onChange={(e) => setAdults(e.target.value.replace(/\D/g, ""))} /></div>
              <div className="space-y-1"><span className="text-sm text-muted-foreground">{t("church.services.children")}</span><Input className="h-12" inputMode="numeric" value={children} onChange={(e) => setChildren(e.target.value.replace(/\D/g, ""))} /></div>
            </div>
            {split ? (
              <p className="text-sm">{t("church.services.totalIs", { n: (toInt(adults) ?? 0) + (toInt(children) ?? 0) })}</p>
            ) : (
              <div className="space-y-1"><span className="text-sm text-muted-foreground">{t("church.services.orTotal")}</span><Input className="h-12" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ""))} /></div>
            )}
          </div>
          <div className="space-y-2"><Label>{t("church.services.notes")}</Label><Textarea maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <DialogFooter><Button size="lg" onClick={save} disabled={busy}>{busy ? t("common.saving") : t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
