import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BarChart3, Droplets, Pencil, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DupDialog, NoAccess, checkDuplicates, db, useChurchRoles, type DupCandidate, type Person } from "@/components/church/people-shared";

export const Route = createFileRoute("/_authenticated/church-people_/baptisms")({
  head: () => ({
    meta: [
      { title: "Baptism records — Elshadai" },
      { name: "description", content: "The church's private baptism records." },
      { property: "og:title", content: "Baptism records — Elshadai" },
      { property: "og:description", content: "The church's private baptism records." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BaptismsPage,
});

type BaptismRow = {
  id: string;
  baptism_number: string;
  baptism_date: string;
  location: string | null;
  minister: string | null;
  notes: string | null;
  church_people: Person;
};

function BaptismsPage() {
  const { t, i18n } = useTranslation();
  const { canEdit, isLoading } = useChurchRoles();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<BaptismRow | null>(null);

  const list = useQuery({
    queryKey: ["church-baptisms"],
    queryFn: async () => {
      const { data, error } = await db
        .from("church_baptisms")
        .select("id, baptism_number, baptism_date, location, minister, notes, church_people!inner(id, person_number, full_name, phone, address, created_at)")
        .order("baptism_date", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as BaptismRow[];
    },
    enabled: canEdit,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return list.data ?? [];
    return (list.data ?? []).filter((b) =>
      b.church_people.full_name.toLowerCase().includes(q) ||
      (b.church_people.phone ?? "").toLowerCase().includes(q) ||
      b.baptism_number.toLowerCase().includes(q)
    );
  }, [list.data, search]);

  if (!isLoading && !canEdit) return <NoAccess />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Droplets className="mt-1 h-7 w-7 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">{t("church.people.baptisms")}</h1>
            <p className="text-muted-foreground">{(list.data ?? []).length.toLocaleString(i18n.language)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link to="/reports" search={{ category: "baptisms" }}>
              <BarChart3 className="mr-1 h-4 w-4" />{t("church.reports.viewReports")}
            </Link>
          </Button>
          <Button size="lg" onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-5 w-5" />
            {t("church.people.addBaptism")}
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
              {filtered.map((b) => (
                <li key={b.id} className="flex items-start justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="break-words font-medium">{b.church_people.full_name}</div>
                    <div className="text-sm text-muted-foreground">
                      {b.baptism_number} · {new Date(b.baptism_date + "T00:00:00").toLocaleDateString(i18n.language, { day: "numeric", month: "long", year: "numeric" })}
                    </div>
                    {(b.location || b.minister) && (
                      <div className="text-sm text-muted-foreground">{[b.location, b.minister].filter(Boolean).join(" · ")}</div>
                    )}
                  </div>
                  <Button variant="ghost" onClick={() => setEditing(b)} aria-label={t("common.edit")}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {adding && <BaptismDialog onClose={() => setAdding(false)} />}
      {editing && <EditBaptismDialog baptism={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BaptismDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [personId, setPersonId] = useState("");
  const [personSearch, setPersonSearch] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState("");
  const [location, setLocation] = useState("");
  const [minister, setMinister] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState<DupCandidate[] | null>(null);

  const people = useQuery({
    queryKey: ["church-people-all"],
    queryFn: async () => {
      const { data, error } = await db
        .from("church_people")
        .select("id, person_number, full_name, phone, address, created_at")
        .order("full_name")
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as Person[];
    },
  });

  const peopleFiltered = useMemo(() => {
    const q = personSearch.trim().toLowerCase();
    if (!q) return people.data ?? [];
    return (people.data ?? []).filter((p) =>
      p.full_name.toLowerCase().includes(q) || (p.phone ?? "").toLowerCase().includes(q) || p.person_number.toLowerCase().includes(q)
    );
  }, [people.data, personSearch]);

  async function submit(linkPersonId: string | null, skipDupCheck: boolean) {
    if (!date) return toast.error(t("church.people.dateRequired"));
    if (mode === "existing" && !linkPersonId && !personId) return toast.error(t("church.people.pickPerson"));
    if (mode === "new" && !linkPersonId && !fullName.trim()) return toast.error(t("church.people.nameRequired"));
    setBusy(true);
    try {
      if (mode === "new" && !linkPersonId && !skipDupCheck) {
        const found = await checkDuplicates(fullName, phone.trim() || null);
        if (found.length > 0) {
          setDups(found);
          setBusy(false);
          return;
        }
      }
      const { error } = await db.rpc("church_register_baptism", {
        p_baptism_date: date,
        p_full_name: mode === "new" ? fullName.trim() : null,
        p_phone: mode === "new" ? phone.trim() || null : null,
        p_location: location.trim() || null,
        p_minister: minister.trim() || null,
        p_notes: notes.trim() || null,
        p_person_id: linkPersonId ?? (mode === "existing" ? personId : null),
      });
      if (error) throw error;
      toast.success(t("church.people.saved"));
      qc.invalidateQueries({ queryKey: ["church-baptisms"] });
      qc.invalidateQueries({ queryKey: ["church-people-count"] });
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
          <DialogHeader><DialogTitle>{t("church.people.addBaptism")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button variant={mode === "existing" ? "default" : "outline"} onClick={() => setMode("existing")}>{t("church.people.linkExisting")}</Button>
              <Button variant={mode === "new" ? "default" : "outline"} onClick={() => setMode("new")}>{t("church.people.newPerson")}</Button>
            </div>
            {mode === "existing" ? (
              <div className="space-y-2">
                <Label>{t("church.people.pickPerson")}</Label>
                <Input className="h-12" value={personSearch} onChange={(e) => setPersonSearch(e.target.value)} placeholder={t("church.people.search")} />
                <Select value={personId} onValueChange={setPersonId}>
                  <SelectTrigger className="h-12"><SelectValue placeholder={t("church.people.pickPerson")} /></SelectTrigger>
                  <SelectContent>
                    {peopleFiltered.slice(0, 50).map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.full_name} ({p.person_number})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t("church.people.fullName")} *</Label>
                  <Input className="h-12" maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>{t("church.people.phone")}</Label>
                  <Input className="h-12" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label>{t("church.people.baptismDate")} *</Label>
              <Input className="h-12" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("church.people.baptismLocation")}</Label>
                <Input className="h-12" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>{t("church.people.minister")}</Label>
                <Input className="h-12" maxLength={120} value={minister} onChange={(e) => setMinister(e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>{t("church.people.notes")}</Label>
              <Textarea maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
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

function EditBaptismDialog({ baptism, onClose }: { baptism: BaptismRow; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [date, setDate] = useState(baptism.baptism_date);
  const [location, setLocation] = useState(baptism.location ?? "");
  const [minister, setMinister] = useState(baptism.minister ?? "");
  const [notes, setNotes] = useState(baptism.notes ?? "");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!date) return toast.error(t("church.people.dateRequired"));
    setBusy(true);
    const { error } = await db.rpc("church_update_baptism", {
      p_baptism_id: baptism.id,
      p_baptism_date: date,
      p_location: location.trim() || null,
      p_minister: minister.trim() || null,
      p_notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("church.people.saved"));
    qc.invalidateQueries({ queryKey: ["church-baptisms"] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{t("church.people.editBaptism")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <p className="font-medium">{baptism.church_people.full_name}</p>
          <div className="space-y-2">
            <Label>{t("church.people.baptismDate")} *</Label>
            <Input className="h-12" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t("church.people.baptismLocation")}</Label>
              <Input className="h-12" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t("church.people.minister")}</Label>
              <Input className="h-12" maxLength={120} value={minister} onChange={(e) => setMinister(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t("church.people.notes")}</Label>
            <Textarea maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button size="lg" onClick={save} disabled={busy}>{busy ? t("common.saving") : t("common.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
