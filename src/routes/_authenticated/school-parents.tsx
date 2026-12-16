import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useStudents } from "@/hooks/useSchool";
import { normalizePhone } from "@/lib/phone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { KeyRound, Plus, UserPlus, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/school-parents")({
  head: () => ({
    meta: [
      { title: "Parents & guardians — Elshadai" },
      { name: "description", content: "Create parent and guardian accounts, link them to students and manage their access." },
      { property: "og:title", content: "Parents & guardians — Elshadai" },
      { property: "og:description", content: "Parent accounts, activation codes and linked children." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ParentsPage,
});

type Parent = {
  id: string; full_name: string; phone: string; relationship: string | null; status: string;
  code_expires_at: string | null; has_code: boolean; activated_at: string | null; user_id: string | null;
  students: string[];
};

const db = supabase as any;

function useParents() {
  return useQuery({
    queryKey: ["parents"],
    queryFn: async (): Promise<Parent[]> => {
      const { data, error } = await db
        .from("parent_accounts")
        .select("id, full_name, phone, relationship, status, code_expires_at, code_hash, activated_at, user_id, parent_students(student_id)")
        .order("full_name");
      if (error) throw error;
      return (data ?? []).map((p: any) => ({
        ...p,
        has_code: !!p.code_hash && !!p.code_expires_at && new Date(p.code_expires_at) > new Date(),
        students: (p.parent_students ?? []).map((s: any) => s.student_id),
      }));
    },
  });
}

function ParentsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const parents = useParents();
  const students = useStudents();
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [linkFor, setLinkFor] = useState<Parent | null>(null);
  const [code, setCode] = useState<{ name: string; phone: string; code: string } | null>(null);
  const studentName = useMemo(
    () => new Map((students.data ?? []).map((s) => [s.id, `${s.full_name}${s.class_name ? " — " + s.class_name : ""}`])),
    [students.data],
  );
  const refresh = () => qc.invalidateQueries({ queryKey: ["parents"] });

  const issue = useMutation({
    mutationFn: async ({ p, reset }: { p: Parent; reset: boolean }) => {
      const { data, error } = await db.rpc(reset ? "parent_reset_pin" : "parent_issue_code", { _parent_id: p.id, _valid_hours: 72 });
      if (error) throw error;
      return { name: p.full_name, phone: p.phone, code: data as string };
    },
    onSuccess: (c) => { setCode(c); refresh(); },
    onError: () => toast.error(t("common.error")),
  });
  const revoke = useMutation({
    mutationFn: async (p: Parent) => { const { error } = await db.rpc("parent_revoke_code", { _parent_id: p.id }); if (error) throw error; },
    onSuccess: () => { toast.success(t("parents.codeRevoked")); refresh(); },
  });
  const setStatus = useMutation({
    mutationFn: async ({ p, status }: { p: Parent; status: string }) => {
      const { error } = await db.from("parent_accounts").update({ status }).eq("id", p.id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });

  const list = (parents.data ?? []).filter((p) =>
    !search || p.full_name.toLowerCase().includes(search.toLowerCase()) || p.phone.includes(search.replace(/\D/g, "")),
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("parents.title")}</h1>
          <p className="text-muted-foreground">{t("parents.subtitle")}</p>
        </div>
        <Button size="lg" onClick={() => setAddOpen(true)}><UserPlus className="mr-2 h-5 w-5" />{t("parents.add")}</Button>
      </div>
      <Input placeholder={t("parents.search")} value={search} onChange={(e) => setSearch(e.target.value)} className="h-12" />

      {list.length === 0 && <p className="py-10 text-center text-muted-foreground">{t("parents.empty")}</p>}
      <div className="space-y-4">
        {list.map((p) => (
          <Card key={p.id}>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-lg">{p.full_name}</CardTitle>
                <Badge variant={p.status === "active" ? "default" : p.status === "disabled" ? "destructive" : "secondary"}>
                  {t(`parents.status.${p.status}`)}
                </Badge>
              </div>
              <div className="text-sm text-muted-foreground">
                +{p.phone}{p.relationship ? ` · ${p.relationship}` : ""}
                {p.activated_at ? ` · ${t("parents.verified")}` : ""}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="mb-2 text-sm font-medium">{t("parents.children")}</div>
                <div className="flex flex-wrap gap-2">
                  {p.students.length === 0 && <span className="text-sm text-muted-foreground">{t("parents.noChildren")}</span>}
                  {p.students.map((id) => <Badge key={id} variant="outline" className="text-sm">{studentName.get(id) ?? "—"}</Badge>)}
                  <Button variant="ghost" size="sm" onClick={() => setLinkFor(p)}><Plus className="mr-1 h-4 w-4" />{t("parents.changeChildren")}</Button>
                </div>
              </div>
              {p.has_code && (
                <p className="text-sm text-muted-foreground">
                  {t("parents.codeWaiting", { date: new Date(p.code_expires_at!).toLocaleString() })}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {p.status !== "disabled" && !p.user_id && (
                  <Button onClick={() => issue.mutate({ p, reset: false })} disabled={issue.isPending}>
                    <KeyRound className="mr-2 h-4 w-4" />{p.has_code ? t("parents.newCode") : t("parents.generateCode")}
                  </Button>
                )}
                {p.status !== "disabled" && p.user_id && (
                  <Button variant="outline" onClick={() => issue.mutate({ p, reset: true })} disabled={issue.isPending}>
                    <KeyRound className="mr-2 h-4 w-4" />{t("parents.resetPin")}
                  </Button>
                )}
                {p.has_code && <Button variant="outline" onClick={() => revoke.mutate(p)}>{t("parents.revokeCode")}</Button>}
                {p.status === "disabled" ? (
                  <Button variant="outline" onClick={() => setStatus.mutate({ p, status: p.user_id ? "active" : "pending" })}>{t("parents.activate")}</Button>
                ) : (
                  <Button variant="outline" className="text-destructive" onClick={() => setStatus.mutate({ p, status: "disabled" })}>{t("parents.deactivate")}</Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <AddParentDialog open={addOpen} onOpenChange={setAddOpen} businessId={business?.id} onDone={refresh} />
      {linkFor && <LinkChildrenDialog parent={linkFor} businessId={business?.id} onClose={() => { setLinkFor(null); refresh(); }} />}
      <Dialog open={!!code} onOpenChange={(o) => !o && setCode(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("parents.codeTitle")}</DialogTitle></DialogHeader>
          {code && (
            <div className="space-y-4">
              <p>{t("parents.codeGive", { name: code.name, phone: "+" + code.phone })}</p>
              <div className="rounded-lg bg-muted p-6 text-center font-mono text-4xl tracking-[0.3em]">{code.code}</div>
              <p className="text-sm text-muted-foreground">{t("parents.codeOnce")}</p>
              <p className="text-sm text-muted-foreground">{t("parents.codeWhere", { url: window.location.origin + "/parent" })}</p>
            </div>
          )}
          <DialogFooter><Button onClick={() => setCode(null)}>{t("common.close")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddParentDialog({ open, onOpenChange, businessId, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; businessId?: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [rel, setRel] = useState("");
  const [saving, setSaving] = useState(false);
  async function save() {
    const p = normalizePhone(phone);
    if (!name.trim() || p.length < 9 || !businessId) { toast.error(t("parents.fillAll")); return; }
    setSaving(true);
    const { error } = await db.from("parent_accounts").insert({ business_id: businessId, full_name: name.trim(), phone: p, relationship: rel.trim() || null });
    setSaving(false);
    if (error) { toast.error(error.code === "23505" ? t("parents.phoneExists") : t("common.error")); return; }
    setName(""); setPhone(""); setRel(""); onOpenChange(false); onDone();
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("parents.add")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2"><Label>{t("parents.name")}</Label><Input className="h-12" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("parents.phone")}</Label><Input className="h-12" inputMode="tel" placeholder="+250 7XX XXX XXX" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("parents.relationship")}</Label><Input className="h-12" placeholder={t("parents.relationshipHint")} value={rel} onChange={(e) => setRel(e.target.value)} /></div>
        </div>
        <DialogFooter><Button size="lg" onClick={save} disabled={saving}>{saving ? t("common.saving") : t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LinkChildrenDialog({ parent, businessId, onClose }: { parent: Parent; businessId?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const students = useStudents();
  const [q, setQ] = useState("");
  const [linked, setLinked] = useState<string[]>(parent.students);
  async function toggle(id: string) {
    if (linked.includes(id)) {
      const { error } = await db.from("parent_students").delete().eq("parent_id", parent.id).eq("student_id", id);
      if (!error) setLinked(linked.filter((x) => x !== id));
    } else {
      const { error } = await db.from("parent_students").insert({ parent_id: parent.id, student_id: id, business_id: businessId });
      if (!error) setLinked([...linked, id]); else toast.error(t("common.error"));
    }
  }
  const list = (students.data ?? []).filter((s) => !q || s.full_name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{t("parents.childrenOf", { name: parent.full_name })}</DialogTitle></DialogHeader>
        <Input className="h-12" placeholder={t("parents.searchStudent")} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="space-y-2">
          {list.map((s) => {
            const on = linked.includes(s.id);
            return (
              <button key={s.id} type="button" onClick={() => toggle(s.id)}
                className={`flex w-full items-center justify-between rounded-lg border p-4 text-left ${on ? "border-primary bg-primary/5" : ""}`}>
                <span><span className="font-medium">{s.full_name}</span>{s.class_name ? <span className="text-muted-foreground"> — {s.class_name}</span> : null}</span>
                {on ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
        <DialogFooter><Button onClick={onClose}>{t("common.close")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
