import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BarChart3, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NoAccess, db, useChurchRoles } from "@/components/church/people-shared";

export const Route = createFileRoute("/_authenticated/church-activities")({
  head: () => ({
    meta: [
      { title: "Fellowships, meetings & events — Elshadai" },
      { name: "description", content: "Record church fellowships, meetings and events with attendance and notes." },
      { property: "og:title", content: "Fellowships, meetings & events — Elshadai" },
      { property: "og:description", content: "Record church fellowships, meetings and events with attendance and notes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ActivitiesPage,
});

const KINDS = ["fellowship", "meeting", "event"] as const;
type Activity = {
  id: string;
  kind: (typeof KINDS)[number];
  activity_date: string;
  title: string;
  attendance: number | null;
  notes: string | null;
};
const today = () => new Date().toISOString().slice(0, 10);

function ActivitiesPage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { canEdit, isPastor, isLoading } = useChurchRoles();
  const [edit, setEdit] = useState<Activity | "new" | null>(null);

  const list = useQuery({
    queryKey: ["church-activities"],
    queryFn: async () => {
      const { data, error } = await db
        .from("church_activities")
        .select("id, kind, activity_date, title, attendance, notes")
        .order("activity_date", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Activity[];
    },
  });

  if (isLoading) return null;

  const fmtDate = (d: string) =>
    new Date(d + "T00:00:00").toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  const remove = async (a: Activity) => {
    if (!confirm(t("church.activities.confirmDelete"))) return;
    const { error } = await db.from("church_activities").delete().eq("id", a.id);
    if (error) return toast.error(error.message);
    toast.success(t("church.activities.deleted"));
    qc.invalidateQueries({ queryKey: ["church-activities"] });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("church.activities.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("church.activities.subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link to="/reports" search={{ category: "activities" }}>
              <BarChart3 className="mr-1 h-4 w-4" />{t("church.reports.viewReports")}
            </Link>
          </Button>
          {canEdit && (
            <Button size="sm" onClick={() => setEdit("new")}>
              <Plus className="mr-1 h-4 w-4" />{t("church.activities.add")}
            </Button>
          )}
        </div>
      </div>

      {!canEdit && <p className="text-sm text-muted-foreground">{t("church.activities.readOnly")}</p>}

      <Card>
        <CardHeader><CardTitle className="text-base">{t("church.activities.title")}</CardTitle></CardHeader>
        <CardContent>
          {(list.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("church.activities.empty")}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {(list.data ?? []).map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <div className="font-medium">{a.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtDate(a.activity_date)} · {t(`church.reports.kinds.${a.kind}`)}
                      {a.attendance != null ? ` · ${t("church.activities.attendance")}: ${a.attendance}` : ""}
                    </div>
                    {a.notes && <div className="mt-1 text-sm text-muted-foreground">{a.notes}</div>}
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <Button variant="ghost" size="icon" onClick={() => setEdit(a)} aria-label={t("church.activities.edit")}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {isPastor && (
                        <Button variant="ghost" size="icon" onClick={() => remove(a)} aria-label={t("common.delete")}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {edit && (
        <ActivityDialog
          activity={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => { setEdit(null); qc.invalidateQueries({ queryKey: ["church-activities"] }); }}
        />
      )}
    </div>
  );
}

function ActivityDialog({ activity, onClose, onSaved }: { activity: Activity | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Activity["kind"]>(activity?.kind ?? "fellowship");
  const [date, setDate] = useState(activity?.activity_date ?? today());
  const [title, setTitle] = useState(activity?.title ?? "");
  const [attendance, setAttendance] = useState(activity?.attendance != null ? String(activity.attendance) : "");
  const [notes, setNotes] = useState(activity?.notes ?? "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!title.trim()) return toast.error(t("church.activities.titleRequired"));
    setBusy(true);
    const row = {
      kind,
      activity_date: date,
      title: title.trim(),
      attendance: attendance === "" ? null : Math.max(0, parseInt(attendance, 10) || 0),
      notes: notes.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = activity
      ? await db.from("church_activities").update(row).eq("id", activity.id)
      : await db.from("church_activities").insert(row);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("church.activities.saved"));
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{activity ? t("church.activities.edit") : t("church.activities.add")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>{t("church.activities.kind")}</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as Activity["kind"])}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {KINDS.map((k) => (
                  <SelectItem key={k} value={k}>{t(`church.reports.kinds.${k}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>{t("church.activities.date")}</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <Label>{t("church.activities.titleLabel")}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <Label>{t("church.activities.attendance")}</Label>
            <Input type="number" min={0} value={attendance} onChange={(e) => setAttendance(e.target.value)} />
          </div>
          <div>
            <Label>{t("church.activities.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button onClick={save} disabled={busy}>{t("common.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
