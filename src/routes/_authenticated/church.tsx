import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Church, ShieldCheck, CalendarDays, Music, MonitorUp, Palette } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

export const Route = createFileRoute("/_authenticated/church")({
  head: () => ({
    meta: [
      { title: "Church — Elshadai" },
      { name: "description", content: "Your church's home: who serves in which role, kept private to your church." },
      { property: "og:title", content: "Church — Elshadai" },
      { property: "og:description", content: "Church home and roles for pastors, secretaries, choir leaders, preachers and projection." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChurchHome,
});

export const CHURCH_ROLES = ["pastor", "secretary", "choir_leader", "preacher", "projection_operator"] as const;
const db = supabase as any;

function ChurchHome() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const [busy, setBusy] = useState(false);

  const mine = useQuery({
    queryKey: ["my-church-roles"],
    queryFn: async () => {
      const { data, error } = await db.rpc("my_church_roles");
      if (error) throw error;
      return (data ?? []) as string[];
    },
  });
  const isPastor = (mine.data ?? []).includes("pastor");

  const people = useQuery({
    queryKey: ["church-people"],
    enabled: !!business,
    queryFn: async () => {
      const [staff, roles] = await Promise.all([
        supabase.from("staff_profiles").select("user_id, full_name, is_active").eq("is_active", true).order("full_name"),
        db.from("church_user_roles").select("user_id, role"),
      ]);
      if (staff.error) throw staff.error;
      if (roles.error) throw roles.error;
      const list = [{ user_id: business!.owner_id, full_name: business!.owner_name }, ...(staff.data ?? [])]
        .filter((p, i, a) => a.findIndex((x) => x.user_id === p.user_id) === i);
      return list.map((p) => ({
        ...p,
        roles: new Set<string>((roles.data ?? []).filter((r: any) => r.user_id === p.user_id).map((r: any) => r.role)),
      }));
    },
  });

  async function toggle(user: string, role: string, grant: boolean) {
    setBusy(true);
    const { error } = await db.rpc("church_set_role", { _user: user, _role: role, _grant: grant });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("church.roleSaved"));
    qc.invalidateQueries({ queryKey: ["church-people"] });
    qc.invalidateQueries({ queryKey: ["my-church-roles"] });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="flex items-start gap-3 border-b pb-5">
        <Church className="mt-1 h-7 w-7 text-primary" />
        <div>
          <h1 className="text-3xl">{business?.name ?? t("church.home")}</h1>
          <p className="text-muted-foreground">{t("church.subtitle")}</p>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl">{t("appearance.quick")}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            { to: "/church-services", icon: CalendarDays, label: t("appearance.openServices") },
            { to: "/church-worship", icon: Music, label: t("appearance.openWorship") },
            { to: "/church-worship/projector", icon: MonitorUp, label: t("appearance.openProjector") },
            { to: "/church-appearance", icon: Palette, label: t("appearance.openAppearance") },
          ].map((x) => (
            <Link key={x.to} to={x.to} className="group flex min-h-20 items-center gap-4 rounded-md border bg-card p-4 transition-colors hover:border-primary">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/25 text-primary"><x.icon className="h-5 w-5" /></span>
              <span className="text-lg font-medium">{x.label}</span>
            </Link>
          ))}
        </div>
      </section>

      <Card>
        <CardHeader><CardTitle className="text-lg">{t("church.myRoles")}</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {(mine.data ?? []).length === 0
            ? <span className="text-muted-foreground">{t("church.noRoles")}</span>
            : mine.data!.map((r) => <Badge key={r} className="text-sm">{t(`church.roles.${r}`)}</Badge>)}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="h-5 w-5" />{t("church.rolesTitle")}</CardTitle>
          <p className="text-sm text-muted-foreground">{isPastor ? t("church.rolesHint") : t("church.rolesPastorOnly")}</p>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {(people.data ?? []).map((p) => {
              const isOwner = p.user_id === business?.owner_id;
              return (
                <li key={p.user_id} className="space-y-3 rounded-lg border p-4">
                  <div className="font-medium">{p.full_name}</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {CHURCH_ROLES.map((r) => {
                      const on = p.roles.has(r) || (isOwner && r === "pastor");
                      const fixed = isOwner && r === "pastor";
                      return (
                        <label key={r} className="flex min-h-11 items-center gap-3 rounded-md border px-3">
                          <Checkbox checked={on} disabled={!isPastor || busy || fixed} onCheckedChange={(v) => toggle(p.user_id, r, !!v)} />
                          <span>{t(`church.roles.${r}`)}</span>
                        </label>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
          {isPastor && <p className="pt-4 text-sm text-muted-foreground">{t("church.addPeopleHint")}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
