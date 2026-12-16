import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Plus, Search, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/useDepartments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/cooperative_/members")({
  head: () => ({
    meta: [
      { title: "Cooperative Members — Elshadai" },
      { name: "description", content: "Cooperative member register: registration, search, status and membership history." },
      { property: "og:title", content: "Cooperative Members — Elshadai" },
      { property: "og:description", content: "Cooperative member register: registration, search, status and membership history." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CoopMembersPage,
});

export type CoopMember = {
  id: string;
  member_number: string;
  full_name: string;
  phone: string | null;
  national_id: string | null;
  address: string | null;
  membership_date: string;
  status: "active" | "inactive" | "suspended";
  role_label: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  deactivated_at: string | null;
  deactivation_reason: string | null;
};

export function useCoopMembers() {
  return useQuery({
    queryKey: ["coop-members"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_members")
        .select("id, member_number, full_name, phone, national_id, address, membership_date, status, role_label, notes, created_at, updated_at, deactivated_at, deactivation_reason")
        .order("member_number");
      if (error) throw error;
      return (data ?? []) as CoopMember[];
    },
  });
}

const emptyForm = { full_name: "", phone: "", national_id: "", address: "", membership_date: "", role_label: "", notes: "" };

function CoopMembersPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canManage = !!me?.isManager;
  const members = useCoopMembers();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (members.data ?? []).filter((m) => {
      if (status !== "all" && m.status !== status) return false;
      if (!needle) return true;
      return (
        m.full_name.toLowerCase().includes(needle) ||
        m.member_number.toLowerCase().includes(needle) ||
        (m.phone ?? "").toLowerCase().includes(needle)
      );
    });
  }, [members.data, q, status]);

  async function register() {
    if (!form.full_name.trim()) {
      toast.error(t("cooperative.membersPage.nameRequired"));
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc("coop_register_member", {
      p_full_name: form.full_name.trim(),
      p_phone: form.phone.trim() || undefined,
      p_national_id: form.national_id.trim() || undefined,
      p_address: form.address.trim() || undefined,
      p_membership_date: form.membership_date || undefined,
      p_role_label: form.role_label.trim() || undefined,
      p_notes: form.notes.trim() || undefined,
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(t("cooperative.membersPage.registered"));
    setOpen(false);
    setForm(emptyForm);
    qc.invalidateQueries({ queryKey: ["coop-members"] });
    qc.invalidateQueries({ queryKey: ["coop-member-stats"] });
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("cooperative.membersPage.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("cooperative.membersDesc")}</p>
        </div>
        {canManage && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button><Plus className="mr-1 h-4 w-4" />{t("cooperative.membersPage.register")}</Button>
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{t("cooperative.membersPage.registerTitle")}</DialogTitle>
              </DialogHeader>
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
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>{t("cooperative.membersPage.membershipDate")}</Label>
                    <Input type="date" value={form.membership_date} onChange={(e) => setForm({ ...form, membership_date: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("cooperative.membersPage.roleLabel")}</Label>
                    <Input value={form.role_label} onChange={(e) => setForm({ ...form, role_label: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>{t("cooperative.membersPage.notes")}</Label>
                  <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
                </div>
              </div>
              <DialogFooter>
                <Button onClick={register} disabled={saving}>{t("common.save")}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </header>

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder={t("cooperative.membersPage.search")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("cooperative.membersPage.all")}</SelectItem>
            <SelectItem value="active">{t("cooperative.membersPage.active")}</SelectItem>
            <SelectItem value="inactive">{t("cooperative.membersPage.inactive")}</SelectItem>
            <SelectItem value="suspended">{t("cooperative.membersPage.suspended")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {members.isLoading ? (
        <p className="text-sm text-muted-foreground">…</p>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <Users className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t("cooperative.membersPage.noMembers")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((m) => (
            <Link key={m.id} to="/cooperative/members/$id" params={{ id: m.id }}>
              <Card className="transition-colors hover:bg-muted/50">
                <CardContent className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{m.full_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.member_number}
                      {m.phone ? ` · ${m.phone}` : ""}
                      {m.role_label ? ` · ${m.role_label}` : ""}
                    </p>
                  </div>
                  <Badge variant={m.status === "active" ? "default" : m.status === "suspended" ? "destructive" : "secondary"}>
                    {t(`cooperative.membersPage.${m.status}`)}
                  </Badge>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
