import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";
import { toast } from "sonner";
import { Pencil, UserPlus } from "lucide-react";
import { useActiveDepartments, useMe } from "@/hooks/useDepartments";
import { createStaff, updateStaff } from "@/lib/staff.functions";

export const Route = createFileRoute("/_authenticated/staff")({
  head: () => ({
    meta: [
      { title: "Staff accounts — Elshadai" },
      {
        name: "description",
        content: "Create staff logins, assign departments and roles for your business.",
      },
      { property: "og:title", content: "Staff accounts — Elshadai" },
      {
        property: "og:description",
        content: "Create staff logins, assign departments and roles for your business.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StaffPage,
});

const ASSIGNABLE_ROLES = [
  "manager",
  "cashier",
  "bakery_staff",
  "kitchen_staff",
  "canteen_staff",
  "general_staff",
  "auditor",
] as const;
type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

const NONE = "__none__";

function StaffPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: departments } = useActiveDepartments();
  const create = useServerFn(createStaff);
  const update = useServerFn(updateStaff);

  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AssignableRole>("cashier");
  const [departmentId, setDepartmentId] = useState<string>(NONE);
  const [formError, setFormError] = useState<string | null>(null);

  const [editing, setEditing] = useState<any | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<AssignableRole>("cashier");
  const [editDept, setEditDept] = useState<string>(NONE);
  const [editPassword, setEditPassword] = useState("");

  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("staff_profiles")
        .select("id, full_name, phone, role, is_active, department_id")
        .order("full_name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const createMut = useMutation({
    mutationFn: async () => {
      // Validate here rather than disabling the button: a disabled button gives
      // the owner no reason why nothing happens when they tap it.
      const cleanName = fullName.trim();
      const cleanEmail = email.trim().toLowerCase();
      const cleanPhone = phone.trim();
      if (!cleanName) throw new Error(t("staff.errors.nameRequired"));
      if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) throw new Error(t("staff.errors.emailRequired"));
      if (cleanPhone.replace(/\D/g, "").length < 6)
        throw new Error(t("staff.errors.phoneRequired"));
      if (password.length < 6) throw new Error(t("staff.errors.passwordShort"));
      return create({
        data: {
          fullName: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          password,
          role,
          departmentId: departmentId === NONE ? null : departmentId,
        },
      });
    },
    onSuccess: async () => {
      toast.success(t("staff.created"));
      setOpen(false);
      setFormError(null);
      setFullName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setRole("cashier");
      setDepartmentId(NONE);
      await qc.invalidateQueries({ queryKey: ["staff"] });
    },
    onError: (e: unknown) => {
      const msg = e instanceof Error ? e.message : t("common.error");
      setFormError(msg);
      toast.error(msg);
    },
  });

  function openEdit(s: any) {
    setEditing(s);
    setEditName(s.full_name);
    setEditRole(s.role === "owner" ? "manager" : (s.role as AssignableRole));
    setEditDept(s.department_id ?? NONE);
    setEditPassword("");
  }

  async function saveEdit() {
    if (!editing) return;
    await updateMut.mutateAsync({
      staffId: editing.id,
      fullName: editName,
      role: editRole,
      departmentId: editDept === NONE ? null : editDept,
      ...(editPassword ? { password: editPassword } : {}),
    });
    setEditing(null);
  }

  const updateMut = useMutation({
    mutationFn: async (input: {
      staffId: string;
      isActive?: boolean;
      role?: AssignableRole;
      departmentId?: string | null;
      fullName?: string;
      password?: string;
    }) => update({ data: input }),
    onSuccess: async () => {
      toast.success(t("staff.updated"));
      await qc.invalidateQueries({ queryKey: ["staff"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("common.error")),
  });

  function deptName(id: string | null) {
    if (!id) return t("departments.unassigned");
    return departments.find((d) => d.id === id)?.name ?? t("departments.unassigned");
  }

  if (me && !me.isOwner && !me.isManager) {
    return (
      <div className="rounded border p-4 text-sm text-muted-foreground">
        {t("staff.onlyManagers")}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("staff.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("staff.subtitle")}</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="gap-2">
              <UserPlus className="h-4 w-4" /> {t("staff.add")}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("staff.add")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>{t("staff.fullName")}</Label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={100}
                />
              </div>
              <div>
                <Label>{t("staff.email")}</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={255}
                />
              </div>
              <div>
                <Label>{t("staff.phone")}</Label>
                <Input
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+250 78..."
                />
              </div>
              <div>
                <Label>{t("staff.password")}</Label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={6}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t("staff.passwordHint")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>{t("staff.role")}</Label>
                  <Select value={role} onValueChange={(v) => setRole(v as AssignableRole)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ASSIGNABLE_ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {t(`staff.roles.${r}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t("staff.department")}</Label>
                  <Select value={departmentId} onValueChange={setDepartmentId}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("departments.unassigned")}</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {formError && (
                <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
                  {formError}
                </div>
              )}
              <Button
                className="w-full"
                disabled={createMut.isPending}
                onClick={() => {
                  setFormError(null);
                  createMut.mutate();
                }}
              >
                {createMut.isPending ? t("common.loading") : t("staff.save")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("staff.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          {(staff.data ?? []).length === 0 ? (
            <div className="text-sm text-muted-foreground">{t("staff.empty")}</div>
          ) : (
            <ul className="space-y-2">
              {(staff.data ?? []).map((s: any) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{s.full_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.phone} · {t(`staff.roles.${s.role}`)} · {deptName(s.department_id)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={s.is_active ? "default" : "secondary"}>
                      {s.is_active ? t("staff.active") : t("staff.inactive")}
                    </Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={updateMut.isPending}
                      onClick={() => updateMut.mutate({ staffId: s.id, isActive: !s.is_active })}
                    >
                      {s.is_active ? t("staff.deactivate") : t("staff.activate")}
                    </Button>
                    <Button size="sm" variant="ghost" className="gap-1" onClick={() => openEdit(s)}>
                      <Pencil className="h-3 w-3" /> {t("common.edit")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("staff.editTitle")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>{t("staff.fullName")}</Label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={100}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>{t("staff.role")}</Label>
                <Select value={editRole} onValueChange={(v) => setEditRole(v as AssignableRole)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ASSIGNABLE_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {t(`staff.roles.${r}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t("staff.department")}</Label>
                <Select value={editDept} onValueChange={setEditDept}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("departments.unassigned")}</SelectItem>
                    {departments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>{t("staff.resetPassword")}</Label>
              <Input
                type="password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                minLength={6}
              />
              <p className="mt-1 text-xs text-muted-foreground">{t("staff.newPasswordHint")}</p>
            </div>
            <Button
              className="w-full"
              onClick={saveEdit}
              disabled={updateMut.isPending || !editName.trim()}
            >
              {updateMut.isPending ? t("common.loading") : t("common.save")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
