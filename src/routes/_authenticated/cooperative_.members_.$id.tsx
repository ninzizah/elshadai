import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, FileText, Pencil, UserX, UserCheck, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/useDepartments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import type { CoopMember } from "./cooperative_.members";

export const Route = createFileRoute("/_authenticated/cooperative_/members_/$id")({
  head: () => ({
    meta: [
      { title: "Member Profile — Elshadai" },
      { name: "description", content: "Cooperative member profile, documents and activity history." },
      { property: "og:title", content: "Member Profile — Elshadai" },
      { property: "og:description", content: "Cooperative member profile, documents and activity history." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CoopMemberProfile,
});

type DocRow = { id: string; title: string; note: string | null; created_at: string };
type AuditRow = { id: string; action: string; actor_name: string | null; created_at: string };

function CoopMemberProfile() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canManage = !!me?.isManager;

  const member = useQuery({
    queryKey: ["coop-member", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_members")
        .select("id, member_number, full_name, phone, national_id, address, membership_date, status, role_label, notes, created_at, updated_at, deactivated_at, deactivation_reason")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data as CoopMember | null;
    },
  });

  const docs = useQuery({
    queryKey: ["coop-member-docs", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_member_documents")
        .select("id, title, note, created_at")
        .eq("member_id", id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DocRow[];
    },
  });

  // Audit history is manager/owner-only in the database; other members simply see none.
  const history = useQuery({
    queryKey: ["coop-member-audit", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("audit_log")
        .select("id, action, actor_name, created_at")
        .eq("entity_type", "coop_member")
        .eq("entity_id", id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) return [] as AuditRow[];
      return (data ?? []) as AuditRow[];
    },
  });

  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ full_name: "", phone: "", national_id: "", address: "", role_label: "", notes: "" });
  const [newStatus, setNewStatus] = useState<string>("active");
  const [reason, setReason] = useState("");
  const [docForm, setDocForm] = useState({ title: "", note: "" });

  const m = member.data;

  function openEdit() {
    if (!m) return;
    setForm({
      full_name: m.full_name,
      phone: m.phone ?? "",
      national_id: m.national_id ?? "",
      address: m.address ?? "",
      role_label: m.role_label ?? "",
      notes: m.notes ?? "",
    });
    setEditOpen(true);
  }

  async function saveEdit() {
    if (!m) return;
    setSaving(true);
    const { error } = await supabase.rpc("coop_update_member", {
      p_member_id: m.id,
      p_full_name: form.full_name.trim(),
      p_phone: form.phone.trim() || undefined,
      p_national_id: form.national_id.trim() || undefined,
      p_address: form.address.trim() || undefined,
      p_role_label: form.role_label.trim() || undefined,
      p_notes: form.notes.trim() || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.membersPage.updated"));
    setEditOpen(false);
    qc.invalidateQueries({ queryKey: ["coop-member", id] });
    qc.invalidateQueries({ queryKey: ["coop-members"] });
    qc.invalidateQueries({ queryKey: ["coop-member-audit", id] });
  }

  async function saveStatus() {
    if (!m) return;
    setSaving(true);
    const { error } = await supabase.rpc("coop_set_member_status", {
      p_member_id: m.id,
      p_status: newStatus,
      p_reason: reason.trim() || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.membersPage.statusChanged"));
    setStatusOpen(false);
    setReason("");
    qc.invalidateQueries({ queryKey: ["coop-member", id] });
    qc.invalidateQueries({ queryKey: ["coop-members"] });
    qc.invalidateQueries({ queryKey: ["coop-member-stats"] });
    qc.invalidateQueries({ queryKey: ["coop-member-audit", id] });
  }

  async function saveDoc() {
    if (!m) return;
    setSaving(true);
    const { error } = await supabase.rpc("coop_add_member_document", {
      p_member_id: m.id,
      p_title: docForm.title.trim(),
      p_note: docForm.note.trim() || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.membersPage.docAdded"));
    setDocOpen(false);
    setDocForm({ title: "", note: "" });
    qc.invalidateQueries({ queryKey: ["coop-member-docs", id] });
  }

  if (member.isLoading) {
    return <div className="p-4 text-sm text-muted-foreground">…</div>;
  }
  if (!m) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <Link to="/cooperative/members" className="inline-flex items-center gap-1 text-sm text-primary">
          <ArrowLeft className="h-4 w-4" />{t("cooperative.membersPage.backToMembers")}
        </Link>
        <p className="text-sm text-muted-foreground">{t("cooperative.membersPage.notFound")}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 pb-24">
      <Link to="/cooperative/members" className="inline-flex items-center gap-1 text-sm text-primary">
        <ArrowLeft className="h-4 w-4" />{t("cooperative.membersPage.backToMembers")}
      </Link>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-xl">{m.full_name}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              {m.member_number} · {t("cooperative.membersPage.memberSince")} {m.membership_date}
            </p>
          </div>
          <Badge variant={m.status === "active" ? "default" : m.status === "suspended" ? "destructive" : "secondary"}>
            {t(`cooperative.membersPage.${m.status}`)}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {m.phone && <p><span className="text-muted-foreground">{t("cooperative.membersPage.phone")}:</span> {m.phone}</p>}
          {m.national_id && <p><span className="text-muted-foreground">{t("cooperative.membersPage.nationalId")}:</span> {m.national_id}</p>}
          {m.address && <p><span className="text-muted-foreground">{t("cooperative.membersPage.address")}:</span> {m.address}</p>}
          {m.role_label && <p><span className="text-muted-foreground">{t("cooperative.membersPage.roleLabel")}:</span> {m.role_label}</p>}
          {m.notes && <p><span className="text-muted-foreground">{t("cooperative.membersPage.notes")}:</span> {m.notes}</p>}
          {m.status !== "active" && m.deactivation_reason && (
            <p><span className="text-muted-foreground">{t("cooperative.membersPage.reason")}:</span> {m.deactivation_reason}</p>
          )}
          {canManage && (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={openEdit}>
                <Pencil className="mr-1 h-4 w-4" />{t("cooperative.membersPage.edit")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => { setNewStatus(m.status === "active" ? "inactive" : "active"); setStatusOpen(true); }}>
                {m.status === "active"
                  ? <><UserX className="mr-1 h-4 w-4" />{t("cooperative.membersPage.deactivate")}</>
                  : <><UserCheck className="mr-1 h-4 w-4" />{t("cooperative.membersPage.reactivate")}</>}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("cooperative.membersPage.documents")}</CardTitle>
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setDocOpen(true)}>
              <Plus className="mr-1 h-4 w-4" />{t("cooperative.membersPage.addDocument")}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          {(docs.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("cooperative.membersPage.noDocuments")}</p>
          ) : (
            (docs.data ?? []).map((d) => (
              <div key={d.id} className="flex items-start gap-2 rounded-md border p-2 text-sm">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div>
                  <p className="font-medium">{d.title}</p>
                  {d.note && <p className="text-muted-foreground">{d.note}</p>}
                  <p className="text-xs text-muted-foreground">{new Date(d.created_at).toLocaleString()}</p>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("cooperative.membersPage.history")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {(history.data ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("cooperative.membersPage.noHistory")}</p>
          ) : (
            (history.data ?? []).map((h) => (
              <p key={h.id} className="border-b py-1 last:border-0">
                <span className="font-medium">{t(`cooperative.membersPage.audit.${h.action}`, h.action)}</span>
                {h.actor_name ? ` · ${h.actor_name}` : ""} · {new Date(h.created_at).toLocaleString()}
              </p>
            ))
          )}
        </CardContent>
      </Card>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t("cooperative.membersPage.editTitle")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("cooperative.membersPage.fullName")} *</Label>
              <Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{t("cooperative.membersPage.phone")}</Label>
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.membersPage.nationalId")}</Label>
                <Input value={form.national_id} onChange={(e) => setForm({ ...form, national_id: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("cooperative.membersPage.address")}</Label>
              <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>{t("cooperative.membersPage.roleLabel")}</Label>
              <Input value={form.role_label} onChange={(e) => setForm({ ...form, role_label: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>{t("cooperative.membersPage.notes")}</Label>
              <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveEdit} disabled={saving}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={statusOpen} onOpenChange={setStatusOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("cooperative.membersPage.statusTitle")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Select value={newStatus} onValueChange={setNewStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">{t("cooperative.membersPage.active")}</SelectItem>
                <SelectItem value="inactive">{t("cooperative.membersPage.inactive")}</SelectItem>
                <SelectItem value="suspended">{t("cooperative.membersPage.suspended")}</SelectItem>
              </SelectContent>
            </Select>
            {newStatus !== "active" && (
              <div className="space-y-1">
                <Label>{t("cooperative.membersPage.reason")}</Label>
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button onClick={saveStatus} disabled={saving}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={docOpen} onOpenChange={setDocOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("cooperative.membersPage.addDocument")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("cooperative.membersPage.docTitle")} *</Label>
              <Input value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>{t("cooperative.membersPage.docNote")}</Label>
              <Textarea value={docForm.note} onChange={(e) => setDocForm({ ...docForm, note: e.target.value })} rows={3} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveDoc} disabled={saving || !docForm.title.trim()}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
