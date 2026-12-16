import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DupDialog, NoAccess, checkDuplicates, db, useChurchRoles, type DupCandidate, type Person } from "@/components/church/people-shared";

export const Route = createFileRoute("/_authenticated/church-people_/members")({
  head: () => ({
    meta: [
      { title: "Church members — Elshadai" },
      { name: "description", content: "The church's private member directory." },
      { property: "og:title", content: "Church members — Elshadai" },
      { property: "og:description", content: "The church's private member directory." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MembersPage,
});

const STATUSES = ["active", "inactive", "transferred", "deceased"] as const;

type MemberRow = {
  id: string;
  member_number: string;
  status: string;
  membership_date: string | null;
  year_joined: number | null;
  created_at: string;
  church_people: Person;
};

function MembersPage() {
  const { t, i18n } = useTranslation();
  const { canEdit, isPastor, isLoading } = useChurchRoles();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [period, setPeriod] = useState("all");
  const [adding, setAdding] = useState(false);

  const list = useQuery({
    queryKey: ["church-members"],
    queryFn: async () => {
      const { data, error } = await db
        .from("church_members")
        .select("id, member_number, status, membership_date, year_joined, created_at, church_people!inner(id, person_number, full_name, phone, address, created_at)")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as MemberRow[];
    },
    enabled: canEdit,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = new Date();
    return (list.data ?? []).filter((m) => {
      if (status !== "all" && m.status !== status) return false;
      if (period !== "all") {
        const d = new Date(m.created_at);
        if (period === "month" && (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth())) return false;
        if (period === "year" && d.getFullYear() !== now.getFullYear()) return false;
      }
      if (!q) return true;
      const p = m.church_people;
      return (
        p.full_name.toLowerCase().includes(q) ||
        (p.phone ?? "").toLowerCase().includes(q) ||
        m.member_number.toLowerCase().includes(q) ||
        p.person_number.toLowerCase().includes(q)
      );
    });
  }, [list.data, search, status, period]);

  if (!isLoading && !canEdit) return <NoAccess />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Users className="mt-1 h-7 w-7 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">{t("church.people.members")}</h1>
            <p className="text-muted-foreground">{(list.data ?? []).length.toLocaleString(i18n.language)}</p>
          </div>
        </div>
        <Button size="lg" onClick={() => setAdding(true)}>
          <Plus className="mr-2 h-5 w-5" />
          {t("church.people.addMember")}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="relative sm:col-span-1">
          <Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
          <Input className="h-12 pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("church.people.search")} />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-12"><SelectValue placeholder={t("church.people.filterStatus")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("common.all")}</SelectItem>
            {STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`church.people.statuses.${s}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="h-12"><SelectValue placeholder={t("church.people.filterPeriod")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("church.people.allTime")}</SelectItem>
            <SelectItem value="year">{t("church.people.thisYear")}</SelectItem>
            <SelectItem value="month">{t("church.people.thisMonth")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <p className="p-6 text-muted-foreground">{t("church.people.empty")}</p>
          ) : (
            <ul className="divide-y">
              {filtered.map((m) => (
                <li key={m.id}>
                  <Link to="/church-people/members/$id" params={{ id: m.id }} className="flex items-center justify-between gap-3 p-4 transition-colors hover:bg-muted/50">
                    <div className="min-w-0">
                      <div className="break-words font-medium">{m.church_people.full_name}</div>
                      <div className="text-sm text-muted-foreground">
                        {m.member_number}
                        {m.church_people.phone ? ` · ${m.church_people.phone}` : ""}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border px-3 py-1 text-sm">{t(`church.people.statuses.${m.status}`)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {adding && <MemberDialog isPastor={isPastor} onClose={() => setAdding(false)} />}
    </div>
  );
}

export function MemberDialog({ isPastor, onClose }: { isPastor: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [membershipDate, setMembershipDate] = useState("");
  const [yearJoined, setYearJoined] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState<DupCandidate[] | null>(null);

  async function submit(personId: string | null, skipDupCheck: boolean) {
    if (!fullName.trim()) return toast.error(t("church.people.nameRequired"));
    setBusy(true);
    try {
      if (!personId && !skipDupCheck) {
        const found = await checkDuplicates(fullName, phone.trim() || null);
        if (found.length > 0) {
          setDups(found);
          setBusy(false);
          return;
        }
      }
      const { error } = await db.rpc("church_register_member", {
        p_full_name: fullName.trim(),
        p_phone: phone.trim() || null,
        p_address: address.trim() || null,
        p_membership_date: membershipDate || null,
        p_year_joined: yearJoined ? Number(yearJoined) : null,
        p_notes: notes.trim() || null,
        p_person_id: personId,
      });
      if (error) throw error;
      toast.success(t("church.people.saved"));
      qc.invalidateQueries({ queryKey: ["church-members"] });
      qc.invalidateQueries({ queryKey: ["church-people-count"] });
      qc.invalidateQueries({ queryKey: ["church-people-recent"] });
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("church.people.addMember")}</DialogTitle>
          </DialogHeader>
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
            <Button size="lg" onClick={() => submit(null, false)} disabled={busy}>
              {busy ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dups && (
        <DupDialog
          candidates={dups}
          onUse={(pid) => { setDups(null); submit(pid, true); }}
          onNew={() => { setDups(null); submit(null, true); }}
          onCancel={() => setDups(null)}
        />
      )}
    </>
  );
}
