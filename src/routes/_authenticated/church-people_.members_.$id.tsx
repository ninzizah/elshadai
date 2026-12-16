import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Pencil, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NoAccess, db, useChurchRoles, type Person } from "@/components/church/people-shared";

export const Route = createFileRoute("/_authenticated/church-people_/members_/$id")({
  head: () => ({
    meta: [
      { title: "Member profile — Elshadai" },
      { name: "description", content: "A church member's profile, baptism and visitor history." },
      { property: "og:title", content: "Member profile — Elshadai" },
      { property: "og:description", content: "A church member's profile, baptism and visitor history." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MemberProfile,
});

const STATUSES = ["active", "inactive", "transferred", "deceased"] as const;

type MemberDetail = {
  id: string;
  member_number: string;
  status: string;
  membership_date: string | null;
  year_joined: number | null;
  church_people: Person;
};

function MemberProfile() {
  const { id } = Route.useParams();
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { canEdit, isPastor, isLoading } = useChurchRoles();
  const [editing, setEditing] = useState(false);

  const member = useQuery({
    queryKey: ["church-member", id],
    queryFn: async () => {
      const { data, error } = await db
        .from("church_members")
        .select("id, member_number, status, membership_date, year_joined, church_people!inner(id, person_number, full_name, phone, address, created_at)")
        .eq("id", id)
        .single();
      if (error) throw error;
      return data as MemberDetail;
    },
    enabled: canEdit,
  });
  const personId = member.data?.church_people.id;

  const baptisms = useQuery({
    queryKey: ["church-person-baptisms", personId],
    enabled: !!personId,
    queryFn: async () => {
      const { data, error } = await db
        .from("church_baptisms")
        .select("id, baptism_number, baptism_date, location, minister, notes")
        .eq("person_id", personId)
        .order("baptism_date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const visitor = useQuery({
    queryKey: ["church-person-visitor", personId],
    enabled: !!personId,
    queryFn: async () => {
      const { data, error } = await db
        .from("church_visitors")
        .select("id, visitor_number, year_first_visited, first_visit_date, invited_by, follow_up_status")
        .eq("person_id", personId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const notes = useQuery({
    queryKey: ["church-person-notes", personId],
    enabled: !!personId && isPastor,
    queryFn: async () => {
      const { data, error } = await db.rpc("church_get_person_notes", { p_person_id: personId });
      if (error) throw error;
      return data as string | null;
    },
  });

  async function setStatus(s: string) {
    const { error } = await db.rpc("church_set_member_status", { p_member_id: id, p_status: s });
    if (error) return toast.error(error.message);
    toast.success(t("church.people.saved"));
    qc.invalidateQueries({ queryKey: ["church-member", id] });
    qc.invalidateQueries({ queryKey: ["church-members"] });
  }

  if (!isLoading && !canEdit) return <NoAccess />;
  const m = member.data;
  if (member.isError || (member.isSuccess && !m)) {
    return <div className="mx-auto max-w-3xl"><p className="text-muted-foreground">{t("church.people.empty")}</p></div>;
  }
  if (!m) return <div className="mx-auto max-w-3xl"><p className="text-muted-foreground">{t("common.loading")}</p></div>;
  const p = m.church_people;
  const fmtDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(i18n.language, { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to="/church-people/members" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />
        {t("church.people.members")}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <User className="mt-1 h-7 w-7 text-primary" />
          <div>
            <h1 className="break-words text-2xl font-bold">{p.full_name}</h1>
            <p className="text-muted-foreground">{m.member_number} · {p.person_number}</p>
          </div>
        </div>
        <Button variant="outline" onClick={() => setEditing(true)}>
          <Pencil className="mr-2 h-4 w-4" />
          {t("common.edit")}
        </Button>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">{t("church.people.profile")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t("church.people.phone")} value={p.phone} />
            <Field label={t("church.people.address")} value={p.address} />
            <Field label={t("church.people.membershipDate")} value={m.membership_date ? fmtDate(m.membership_date) : null} />
            <Field label={t("church.people.yearJoined")} value={m.year_joined?.toString() ?? null} />
          </div>
          <div className="space-y-2 pt-2">
            <Label>{t("church.people.status")}</Label>
            <Select value={m.status} onValueChange={setStatus}>
              <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
              <SelectContent>
                {STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`church.people.statuses.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {isPastor && (
            <div className="space-y-1 pt-2">
              <Label>{t("church.people.notes")}</Label>
              <p className="whitespace-pre-wrap break-words rounded-lg border p-3 text-sm text-muted-foreground">
                {notes.data || "—"}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">{t("church.people.baptismHistory")}</CardTitle></CardHeader>
        <CardContent>
          {(baptisms.data ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("church.people.empty")}</p>
          ) : (
            <ul className="divide-y">
              {baptisms.data!.map((b: any) => (
                <li key={b.id} className="py-3">
                  <div className="font-medium">{fmtDate(b.baptism_date)}</div>
                  <div className="text-sm text-muted-foreground">
                    {b.baptism_number}
                    {b.location ? ` · ${b.location}` : ""}
                    {b.minister ? ` · ${b.minister}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {visitor.data && (
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("church.people.visitorHistory")}</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div>{visitor.data.visitor_number} · {t(`church.people.followUpStatuses.${visitor.data.follow_up_status}`)}</div>
            <div className="text-muted-foreground">
              {visitor.data.first_visit_date
                ? fmtDate(visitor.data.first_visit_date)
                : visitor.data.year_first_visited ?? "—"}
              {visitor.data.invited_by ? ` · ${visitor.data.invited_by}` : ""}
            </div>
          </CardContent>
        </Card>
      )}

      {editing && (
        <EditMemberDialog member={m} isPastor={isPastor} currentNotes={notes.data ?? ""} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="break-words font-medium">{value || "—"}</div>
    </div>
  );
}

function EditMemberDialog({ member, isPastor, currentNotes, onClose }: { member: MemberDetail; isPastor: boolean; currentNotes: string; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const p = member.church_people;
  const [fullName, setFullName] = useState(p.full_name);
  const [phone, setPhone] = useState(p.phone ?? "");
  const [address, setAddress] = useState(p.address ?? "");
  const [membershipDate, setMembershipDate] = useState(member.membership_date ?? "");
  const [yearJoined, setYearJoined] = useState(member.year_joined?.toString() ?? "");
  const [notes, setNotes] = useState(currentNotes);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!fullName.trim()) return toast.error(t("church.people.nameRequired"));
    setBusy(true);
    const { error } = await db.rpc("church_update_member", {
      p_person_id: p.id,
      p_full_name: fullName.trim(),
      p_phone: phone.trim() || null,
      p_address: address.trim() || null,
      p_membership_date: membershipDate || null,
      p_year_joined: yearJoined ? Number(yearJoined) : null,
      p_notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("church.people.saved"));
    qc.invalidateQueries({ queryKey: ["church-member", member.id] });
    qc.invalidateQueries({ queryKey: ["church-members"] });
    qc.invalidateQueries({ queryKey: ["church-person-notes", p.id] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{t("church.people.editMember")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("church.people.fullName")} *</Label>
            <Input className="h-12" maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t("church.people.phone")}</Label>
              <Input className="h-12" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t("church.people.yearJoined")}</Label>
              <Input className="h-12" inputMode="numeric" maxLength={4} value={yearJoined} onChange={(e) => setYearJoined(e.target.value.replace(/\D/g, ""))} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t("church.people.membershipDate")}</Label>
            <Input className="h-12" type="date" value={membershipDate} onChange={(e) => setMembershipDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>{t("church.people.address")}</Label>
            <Input className="h-12" maxLength={200} value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          {isPastor && (
            <div className="space-y-2">
              <Label>{t("church.people.notes")}</Label>
              <Textarea maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button size="lg" onClick={save} disabled={busy}>{busy ? t("common.saving") : t("common.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
