import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/_authenticated/audit")({
  head: () => ({
    meta: [
      { title: "Audit trail — Elshadai" },
      { name: "description", content: "See who changed what in your business, when it happened and why." },
      { property: "og:title", content: "Audit trail — Elshadai" },
      { property: "og:description", content: "See who changed what in your business, when it happened and why." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuditPage,
});

function AuditPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");

  const entries = useQuery({
    queryKey: ["audit-log"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("audit_log")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = entries.data ?? [];
    if (!q) return rows;
    return rows.filter((r: any) =>
      [r.actor_name, r.entity_type, r.action, r.reason].some((v) => (v ?? "").toLowerCase().includes(q)),
    );
  }, [entries.data, search]);

  function label(prefix: string, key: string | null) {
    if (!key) return "—";
    const translated = t(`audit.${prefix}.${key}`, { defaultValue: "" });
    return translated || key;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("audit.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("audit.subtitle")}</p>
      </div>

      <Input
        placeholder={t("audit.search")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="max-w-sm"
      />

      <Card>
        <CardHeader><CardTitle className="text-base">{t("audit.title")}</CardTitle></CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <div className="text-sm text-muted-foreground">{t("audit.empty")}</div>
          ) : (
            <ul className="space-y-3">
              {filtered.map((r: any) => (
                <li key={r.id} className="rounded border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{label("entities", r.entity_type)}</Badge>
                      <span className="font-medium">{label("actions", r.action)}</span>
                    </div>
                    <span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {t("audit.who")}: {r.actor_name || "—"}
                  </div>
                  {r.reason && (
                    <div className="mt-1 text-xs">
                      <span className="text-muted-foreground">{t("audit.why")}: </span>{r.reason}
                    </div>
                  )}
                  {(r.before_data || r.after_data) && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {r.before_data && (
                        <div className="rounded bg-muted/50 p-2 text-[11px]">
                          <div className="mb-1 font-medium">{t("audit.before")}</div>
                          <pre className="whitespace-pre-wrap break-words">{JSON.stringify(r.before_data, null, 1)}</pre>
                        </div>
                      )}
                      {r.after_data && (
                        <div className="rounded bg-muted/50 p-2 text-[11px]">
                          <div className="mb-1 font-medium">{t("audit.after")}</div>
                          <pre className="whitespace-pre-wrap break-words">{JSON.stringify(r.after_data, null, 1)}</pre>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
