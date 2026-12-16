import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BarChart3, Plus, Search, Sparkles, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DupDialog, NoAccess, checkDuplicates, db, useChurchRoles, type DupCandidate, type Person } from "@/components/church/people-shared";

export const Route = createFileRoute("/_authenticated/church-people_/visitors")({
  head: () => ({
    meta: [
      { title: "Newcomers & visitors — Elshadai" },
      { name: "description", content: "The church's private newcomer and visitor records." },
      { property: "og:title", content: "Newcomers & visitors — Elshadai" },
      { property: "og:description", content: "The church's private newcomer and visitor records." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: VisitorsPage,
});

const FOLLOW_UPS = ["not_contacted", "contacted", "interested", "joined", "no_followup"] as const;

type VisitorRow = {
  id: string;
  visitor_number: string;
  year_first_visited: number | null;
  first_visit_date: string | null;
  invited_by: string | null;
  follow_up_status: string;
  church_people: Person;
};

function VisitorsPage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { canEdit, isLoading } = useChurchRoles();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);

  const list = useQuery({
    queryKey: ["church-visitors"],
    queryFn: async () => {
      const { data, error } = await db
        .from("church_visitors")
        .select("id, visitor_number, year_first_visited, first_visit_date, invited_by, follow_up_status, church_people!inner(id, person_number, full_name, phone, address, created_at)")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as VisitorRow[];
    },
    enabled: canEdit,
  });

  const memberPersonIds = useQuery({
    queryKey: ["church-member-person-ids"],
    queryFn: async () => {
      const { data, error } = await db.from("church_members").select("person_id").limit(2000);
      if (error) throw error;
      return new Set((data ?? []).map((r: any) => r.person_id));
    },
    enabled: canEdit,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return list.data ?? [];
    return (list.data ?? []).filter((v) =>
      v.church_people.full_name.toLowerCase().includes(q) ||
      (v.church_people.phone ?? "").toLowerCase().includes(q) ||
      v.visitor_number.toLowerCase().includes(q)
    );
  }, [list.data, search]);

  async function setFollowUp(v: VisitorRow, status: string) {
    const { error } = await db.rpc("church_update_visitor", {
      p_visitor_id: v.id,
      p_year_first_visited: v.year_first_visited,
      p_first_visit_date: v.first_visit_date,
      p_invited_by: v.invited_by,
      p_follow_up_status: status,
    });
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["church-visitors"] });
  }

  async function convert(v: VisitorRow) {
    const { data, error } = await db.rpc("church_convert_visitor", {
      p_visitor_id: v.id,
      p_membership_date: null,
      p_year_joined: v.year_first_visited,
    });
    if (error) return toast.error(error.message);
    toast.success(t("church.people.converted"));
    qc.invalidateQueries({ queryKey: ["church-visitors"] });
    qc.invalidateQueries({ queryKey: ["church-members"] });
    qc.invalidateQueries({ queryKey: ["church-people-count"] });
    navigate({ to: "/church-people/members/$id", params: { id: data } });
  }

  if (!isLoading && !canEdit) return <NoAccess />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Sparkles className="mt-1 h-7 w-7 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">{t("church.people.visitors")}</h1>
            <p className="text-muted-foreground">{(list.data ?? []).length.toLocaleString(i18n.language)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link to="/reports" search={{ category: "visitors" }}>
              <BarChart3 className="mr-1 h-4 w-4" />{t("church.reports.viewReports")}
            </Link>
          </Button>
          <Button size="lg" onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-5 w-5" />
            {t("church.people.addVisitor")}
          </Button>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
        <Input className="h-12 pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("church.people.search")} />
      </div>

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <p className="p-6 text-muted-foreground">{t("church.people.empty")}</p>
          ) : (
            <ul className="divide-y">
              {filtered.map((v) => {
                const isMember = memberPersonIds.data?.has(v.church_people.id);
                return (
                  <li key={v.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="break-words font-medium">{v.church_people.full_name}</div>
                        <div className="text-sm text-muted-foreground">
                          {v.visitor_number}
                          {v.church_people.phone ? ` · ${v.church_people.phone}` : ""}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {v.first_visit_date
                            ? new Date(v.first_visit_date + "T00:00:00").toLocaleDateString(i18n.language, { day: "numeric", month: "long", year: "numeric" })
                            : v.year_first_visited ?? "—"}
                          {v.invited_by ? ` · ${t("church.people.invitedBy")}: ${v.invited_by}` : ""}
                        </div>
                      </div>
                      {!isMember && (
                        <Button variant="outline" onClick={() => convert(v)}>
                          <UserPlus className="mr-2 h-4 w-4" />
                          {t("church.people.convertToMember")}
                        </Button>
                      )}
                      {isMember && <span className="shrink-0 text-sm text-muted-foreground">{t("church.people.alreadyMember")}</span>}
                    </div>
                    <Select value={v.follow_up_status} onValueChange={(s) => setFollowUp(v, s)}>
                      <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FOLLOW_UPS.map((s) => <SelectItem key={s} value={s}>{t(`church.people.followUpStatuses.${s}`)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {adding && <VisitorDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function VisitorDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [year, setYear] = useState("");
  const [date, setDate] = useState("");
  const [invitedBy, setInvitedBy] = useState("");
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
      const { error } = await db.rpc("church_register_visitor", {
        p_full_name: fullName.trim(),
        p_phone: phone.trim() || null,
        p_address: address.trim() || null,
        p_year_first_visited: year ? Number(year) : null,
        p_first_visit_date: date || null,
        p_invited_by: invitedBy.trim() || null,
        p_person_id: personId,
      });
      if (error) throw error;
      toast.success(t("church.people.saved"));
      qc.invalidateQueries({ queryKey: ["church-visitors"] });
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
          <DialogHeader><DialogTitle>{t("church.people.addVisitor")}</DialogTitle></DialogHeader>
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
                <Label>{t("church.people.invitedBy")}</Label>
                <Input className="h-12" maxLength={120} value={invitedBy} onChange={(e) => setInvitedBy(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("church.people.yearFirstVisited")}</Label>
                <Input className="h-12" inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} />
              </div>
              <div className="space-y-2">
                <Label>{t("church.people.firstVisitDate")}</Label>
                <Input className="h-12" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>
            <p className="text-sm text-muted-foreground">{t("church.people.yearOnly")}</p>
            <div className="space-y-2">
              <Label>{t("church.people.address")}</Label>
              <Input className="h-12" maxLength={200} value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button size="lg" onClick={() => submit(null, false)} disabled={busy}>{busy ? t("common.saving") : t("common.save")}</Button>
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
