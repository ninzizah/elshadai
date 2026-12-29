import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/audit")({
  head: () => ({
    meta: [
      { title: "Audit trail — Elshadai" },
      {
        name: "description",
        content: "See who changed what in your business, when it happened and why.",
      },
      { property: "og:title", content: "Audit trail — Elshadai" },
      {
        property: "og:description",
        content: "See who changed what in your business, when it happened and why.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuditPage,
});

const PAGE_SIZE = 50;

function AuditPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("all");
  const [entityType, setEntityType] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [search, action, entityType, from, to]);

  const entries = useQuery({
    queryKey: ["audit-log", { search, action, entityType, from, to, page }],
    queryFn: async () => {
      let q = supabase
        .from("audit_log")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(0, (page + 1) * PAGE_SIZE - 1);
      if (action !== "all") q = q.eq("action", action);
      if (entityType !== "all") q = q.eq("entity_type", entityType);
      if (from) q = q.gte("created_at", `${from}T00:00:00`);
      if (to) q = q.lte("created_at", `${to}T23:59:59.999`);
      const term = search.trim();
      if (term) {
        const safe = term.replace(/[%_,()]/g, " ").trim();
        if (safe)
          q = q.or(
            `actor_name.ilike.%${safe}%,entity_type.ilike.%${safe}%,action.ilike.%${safe}%,reason.ilike.%${safe}%`,
          );
      }
      const { data, error, count } = await q;
      if (error) throw error;
      return { rows: data ?? [], count: count ?? 0 };
    },
  });

  const rows = useMemo(() => entries.data?.rows ?? [], [entries.data]);
  const total = entries.data?.count ?? 0;
  const hasMore = rows.length < total;
  const [exporting, setExporting] = useState(false);

  async function exportCsv() {
    setExporting(true);
    try {
      const all: Array<Record<string, unknown>> = [];
      const pageSize = 1000;
      for (let fromRow = 0; fromRow < 20000; fromRow += pageSize) {
        let q = supabase
          .from("audit_log")
          .select(
            "created_at,actor_name,action,entity_type,entity_id,reason,before_data,after_data",
            { count: "exact" },
          )
          .order("created_at", { ascending: false })
          .range(fromRow, fromRow + pageSize - 1);
        if (action !== "all") q = q.eq("action", action);
        if (entityType !== "all") q = q.eq("entity_type", entityType);
        if (from) q = q.gte("created_at", `${from}T00:00:00`);
        if (to) q = q.lte("created_at", `${to}T23:59:59.999`);
        const term = search.trim();
        if (term) {
          const safe = term.replace(/[%_,()]/g, " ").trim();
          if (safe)
            q = q.or(
              `actor_name.ilike.%${safe}%,entity_type.ilike.%${safe}%,action.ilike.%${safe}%,reason.ilike.%${safe}%`,
            );
        }
        const { data, error, count } = await q;
        if (error) throw error;
        const chunk = (data ?? []) as Array<Record<string, unknown>>;
        all.push(...chunk);
        if (all.length >= (count ?? 0) || chunk.length < pageSize) break;
      }
      const header = [
        "created_at",
        "actor_name",
        "action",
        "entity_type",
        "entity_id",
        "reason",
        "before_data",
        "after_data",
      ];
      const esc = (v: unknown) => {
        const s = v == null ? "" : typeof v === "string" ? v : JSON.stringify(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [
        `# Audit evidence export`,
        `# Exported at: ${new Date().toISOString()}`,
        `# Filters: action=${action}, entity_type=${entityType}, from=${from || "-"}, to=${to || "-"}, search=${search || "-"}`,
        `# Rows: ${all.length}`,
        header.join(","),
        ...all.map((r) => header.map((k) => esc(r[k])).join(",")),
      ];
      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-evidence-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(t("audit.exported", { count: all.length }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("common.error"));
    } finally {
      setExporting(false);
    }
  }

  const actions = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows as Array<{ action?: string | null }>) if (r.action) set.add(r.action);
    if (action !== "all") set.add(action);
    return Array.from(set).sort();
  }, [rows, action]);

  const entityTypes = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows as Array<{ entity_type?: string | null }>)
      if (r.entity_type) set.add(r.entity_type);
    if (entityType !== "all") set.add(entityType);
    return Array.from(set).sort();
  }, [rows, entityType]);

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

      <div className="flex flex-wrap gap-2">
        <Input
          placeholder={t("audit.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <Select value={action} onValueChange={setAction}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder={t("audit.action")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("audit.allActions")}</SelectItem>
            {actions.map((a) => (
              <SelectItem key={a} value={a}>
                {label("actions", a)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={entityType} onValueChange={setEntityType}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder={t("audit.entity")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("audit.allTypes")}</SelectItem>
            {entityTypes.map((v) => (
              <SelectItem key={v} value={v}>
                {label("entities", v)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-[160px]"
          aria-label={t("audit.from")}
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-[160px]"
          aria-label={t("audit.to")}
        />
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">{t("audit.title")}</CardTitle>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {t("audit.showing", { count: rows.length, total })}
            </span>
            <Button variant="outline" size="sm" onClick={exportCsv} disabled={exporting}>
              <Download className="mr-2 h-4 w-4" />
              {exporting ? t("common.loading") : t("audit.exportCsv")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <div className="text-sm text-muted-foreground">{t("audit.empty")}</div>
          ) : (
            <div className="space-y-3">
              <ul className="space-y-3">
                {rows.map((r) => (
                  <li key={r.id} className="rounded border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">{label("entities", r.entity_type)}</Badge>
                        <span className="font-medium">{label("actions", r.action)}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {new Date(r.created_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {t("audit.who")}: {r.actor_name || "—"}
                      {r.entity_id ? (
                        <span className="ml-2">
                          {t("audit.entityId")}: <span className="font-mono">{r.entity_id}</span>
                        </span>
                      ) : null}
                    </div>
                    {r.reason && (
                      <div className="mt-1 text-xs">
                        <span className="text-muted-foreground">{t("audit.why")}: </span>
                        {r.reason}
                      </div>
                    )}
                    {(r.before_data || r.after_data) && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {r.before_data && (
                          <div className="rounded bg-muted/50 p-2 text-[11px]">
                            <div className="mb-1 font-medium">{t("audit.before")}</div>
                            <pre className="whitespace-pre-wrap break-words">
                              {JSON.stringify(r.before_data, null, 1)}
                            </pre>
                          </div>
                        )}
                        {r.after_data && (
                          <div className="rounded bg-muted/50 p-2 text-[11px]">
                            <div className="mb-1 font-medium">{t("audit.after")}</div>
                            <pre className="whitespace-pre-wrap break-words">
                              {JSON.stringify(r.after_data, null, 1)}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {hasMore && (
                <Button
                  variant="outline"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={entries.isFetching}
                >
                  {entries.isFetching ? t("common.loading") : t("audit.loadMore")}
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
