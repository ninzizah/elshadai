import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, BookUser, Droplets, Sparkles, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { NoAccess, db, useChurchRoles, type Person } from "@/components/church/people-shared";

export const Route = createFileRoute("/_authenticated/church-people")({
  head: () => ({
    meta: [
      { title: "People & Records — Elshadai" },
      { name: "description", content: "Church members, baptism records and newcomers in one private directory." },
      { property: "og:title", content: "People & Records — Elshadai" },
      { property: "og:description", content: "Church members, baptism records and newcomers in one private directory." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PeopleHome,
});

function useCount(table: string) {
  return useQuery({
    queryKey: ["church-people-count", table],
    queryFn: async () => {
      const { count, error } = await db.from(table).select("id", { count: "exact", head: true });
      if (error) throw error;
      return count ?? 0;
    },
  });
}

function PeopleHome() {
  const { t, i18n } = useTranslation();
  const { canEdit, isLoading } = useChurchRoles();
  const members = useCount("church_members");
  const baptisms = useCount("church_baptisms");
  const visitors = useCount("church_visitors");
  const recent = useQuery({
    queryKey: ["church-people-recent"],
    queryFn: async () => {
      const { data, error } = await db
        .from("church_people")
        .select("id, person_number, full_name, phone, address, created_at")
        .order("created_at", { ascending: false })
        .limit(6);
      if (error) throw error;
      return (data ?? []) as Person[];
    },
  });

  if (!isLoading && !canEdit) return <NoAccess />;

  const stats = [
    { label: t("church.people.totalMembers"), value: members.data, icon: Users, to: "/church-people/members" },
    { label: t("church.people.totalBaptisms"), value: baptisms.data, icon: Droplets, to: "/church-people/baptisms" },
    { label: t("church.people.totalVisitors"), value: visitors.data, icon: Sparkles, to: "/church-people/visitors" },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <BookUser className="mt-1 h-7 w-7 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">{t("church.people.title")}</h1>
            <p className="text-muted-foreground">{t("church.people.subtitle")}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link to="/reports" search={{ category: "membership" }}>
            <BarChart3 className="mr-1 h-4 w-4" />{t("church.reports.viewReports")}
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <Link key={s.to} to={s.to}>
            <Card className="h-full transition-colors hover:border-primary">
              <CardContent className="flex items-center gap-3 p-4">
                <s.icon className="h-6 w-6 shrink-0 text-primary" />
                <div>
                  <div className="text-2xl font-semibold">{s.value == null ? "…" : s.value.toLocaleString(i18n.language)}</div>
                  <div className="text-sm text-muted-foreground">{s.label}</div>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t("church.people.recent")}</CardTitle>
        </CardHeader>
        <CardContent>
          {(recent.data ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("church.people.empty")}</p>
          ) : (
            <ul className="divide-y">
              {recent.data!.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="break-words font-medium">{p.full_name}</div>
                    <div className="text-sm text-muted-foreground">{p.person_number}</div>
                  </div>
                  <div className="shrink-0 text-sm text-muted-foreground">
                    {new Date(p.created_at).toLocaleDateString(i18n.language, { day: "numeric", month: "short", year: "numeric" })}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
