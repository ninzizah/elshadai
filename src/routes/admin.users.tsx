import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [{ title: "Users — Admin" }] }),
  component: AdminUsers,
});

function AdminUsers() {
  const { t } = useTranslation();
  const [q, setQ] = useState("");

  // Users are represented by their business owner records (1 login per business v1).
  const businesses = useQuery({
    queryKey: ["admin-users-businesses"],
    queryFn: async () => (await supabase.from("businesses").select("*").order("created_at", { ascending: false })).data ?? [],
  });
  const roles = useQuery({
    queryKey: ["admin-users-roles"],
    queryFn: async () => (await supabase.from("user_roles").select("user_id, role")).data ?? [],
  });

  const roleMap = useMemo(() => {
    const m = new Map<string, string[]>();
    (roles.data ?? []).forEach((r: any) => {
      const arr = m.get(r.user_id) ?? [];
      arr.push(r.role);
      m.set(r.user_id, arr);
    });
    return m;
  }, [roles.data]);

  const filtered = useMemo(() => {
    const term = q.toLowerCase();
    return (businesses.data ?? []).filter((b: any) =>
      !q ||
      (b.owner_name ?? "").toLowerCase().includes(term) ||
      (b.phone ?? "").toLowerCase().includes(term) ||
      (b.email ?? "").toLowerCase().includes(term) ||
      (b.name ?? "").toLowerCase().includes(term),
    );
  }, [businesses.data, q]);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t("admin.users")}</h1>
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input placeholder={t("common.search")} value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
      </div>
      <div className="grid gap-2">
        {filtered.map((b: any) => {
          const userRoles = roleMap.get(b.owner_id) ?? [];
          return (
            <Card key={b.id}>
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium">{b.owner_name}</div>
                  <div className="text-xs text-muted-foreground">{b.phone}{b.email ? ` · ${b.email}` : ""} · {b.country}</div>
                  <div className="text-xs text-muted-foreground">{b.name} · {t("admin.createdAt")}: {new Date(b.created_at).toLocaleDateString()}</div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {userRoles.map((r) => <Badge key={r} variant={r === "admin" ? "default" : "secondary"}>{r}</Badge>)}
                  {b.status === "suspended" && <Badge variant="destructive">{t("admin.suspended")}</Badge>}
                </div>
              </CardContent>
            </Card>
          );
        })}
        {filtered.length === 0 && <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{t("common.empty")}</CardContent></Card>}
      </div>
    </div>
  );
}