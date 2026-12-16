import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/history")({
  head: () => ({ meta: [{ title: "History — Elshadai" }] }),
  component: History,
});

const KINDS = ["sale", "product_added", "product_updated", "stock_adjustment", "expense", "price_change", "payment", "collection", "purchase", "production", "transfer", "staff", "day_close"] as const;

function History() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<string>("all");

  const list = useQuery({
    queryKey: ["activity", kind],
    queryFn: async () => {
      let q = supabase.from("activity_log").select("*").order("created_at", { ascending: false }).limit(200);
      if (kind !== "all") q = q.eq("kind", kind as any);
      return (await q).data ?? [];
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{t("history.title")}</h1>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("common.all")}</SelectItem>
            {KINDS.map((k) => <SelectItem key={k} value={k}>{t(`history.kinds.${k}`)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {(list.data ?? []).length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{t("common.empty")}</CardContent></Card>
      ) : (
        <ul className="space-y-2">
          {list.data!.map((r: any) => (
            <li key={r.id} className="flex items-start justify-between gap-3 rounded border bg-card p-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs">{t(`history.kinds.${r.kind}`)}</Badge>
                  <span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
                </div>
                <div className="mt-1">{r.description}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}