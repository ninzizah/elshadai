import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/history")({
  head: () => ({ meta: [{ title: "History — Elshadai" }] }),
  component: History,
});

const KINDS = [
  "sale",
  "product_added",
  "product_updated",
  "stock_adjustment",
  "expense",
  "price_change",
  "payment",
  "collection",
  "purchase",
  "production",
  "transfer",
  "staff",
  "day_close",
] as const;
const PAGE_SIZE = 50;

function History() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [kind, search, from, to]);

  const list = useQuery({
    queryKey: ["activity", { kind, search, from, to, page }],
    queryFn: async () => {
      let q = supabase
        .from("activity_log")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(0, (page + 1) * PAGE_SIZE - 1);
      if (kind !== "all") q = q.eq("kind", kind);
      if (from) q = q.gte("created_at", `${from}T00:00:00`);
      if (to) q = q.lte("created_at", `${to}T23:59:59.999`);
      const term = search
        .trim()
        .replace(/[%_,()]/g, " ")
        .trim();
      if (term) q = q.ilike("description", `%${term}%`);
      const { data, error, count } = await q;
      if (error) throw error;
      return { rows: data ?? [], count: count ?? 0 };
    },
  });

  const rows = (list.data?.rows ?? []) as Array<{
    id: string;
    kind: string;
    created_at: string;
    description: string | null;
  }>;
  const total = list.data?.count ?? 0;
  const hasMore = rows.length < total;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{t("history.title")}</h1>
        <span className="text-xs text-muted-foreground">
          {t("history.showing", { count: rows.length, total })}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          placeholder={t("history.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="w-[200px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("common.all")}</SelectItem>
            {KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {t(`history.kinds.${k}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-[160px]"
          aria-label={t("history.from")}
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-[160px]"
          aria-label={t("history.to")}
        />
      </div>

      {rows.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            {t("common.empty")}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          <ul className="space-y-2">
            {rows.map((r) => (
              <li
                key={r.id}
                className="flex items-start justify-between gap-3 rounded border bg-card p-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-xs">
                      {t(`history.kinds.${r.kind}`)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {new Date(r.created_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-1">{r.description}</div>
                </div>
              </li>
            ))}
          </ul>
          {hasMore && (
            <Button
              variant="outline"
              onClick={() => setPage((p) => p + 1)}
              disabled={list.isFetching}
            >
              {list.isFetching ? t("common.loading") : t("history.loadMore")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
