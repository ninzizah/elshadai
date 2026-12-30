import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/useDepartments";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const rpc = (name: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      n: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);

type Snapshot = {
  id: string;
  report_date: string;
  version: number;
  period_from: string;
  period_to: string;
  source_hash: string;
  note: string | null;
  created_at: string;
};

type Signoff = {
  id: string;
  scope: string;
  period_start: string;
  period_end: string;
  statement_hash: string;
  reviewer_name: string | null;
  note: string | null;
  signed_at: string;
};

type Document = {
  id: string;
  source_type: string;
  doc_type: string;
  reference_no: string | null;
  title: string;
  file_name: string | null;
  file_path: string | null;
  created_at: string;
};

const STATEMENT_LINES = [
  "cash",
  "receivables",
  "inventory",
  "fixed_assets",
  "other_assets",
  "payables",
  "advances",
  "other_liabilities",
  "equity",
  "revenue",
  "cogs",
  "running_costs",
  "other_expenses",
];

export function FinanceControls({ from, to }: { from: string | null; to: string }) {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [docTitle, setDocTitle] = useState("");
  const [docRef, setDocRef] = useState("");
  const [docType, setDocType] = useState("receipt");
  const [docPath, setDocPath] = useState("");
  const [framework, setFramework] = useState("generic");
  const [accountCode, setAccountCode] = useState("2300");
  const [statementLine, setStatementLine] = useState("advances");
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const canManage = !(me && me.isAuditor);

  const snapshots = useQuery({
    queryKey: ["finance-snapshots"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_report_snapshots")
        .select("id,report_date,version,period_from,period_to,source_hash,note,created_at")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Snapshot[];
    },
  });

  const signoffs = useQuery({
    queryKey: ["finance-signoffs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_signoffs")
        .select("id,scope,period_start,period_end,statement_hash,reviewer_name,note,signed_at")
        .order("signed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Signoff[];
    },
  });

  const documents = useQuery({
    queryKey: ["finance-documents"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_documents")
        .select("id,source_type,doc_type,reference_no,title,file_name,file_path,created_at")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Document[];
    },
  });

  const frameworks = useQuery({
    queryKey: ["finance-frameworks"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_frameworks")
        .select("id,framework,effective_from,is_active,config")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        framework: string;
        effective_from: string;
        is_active: boolean;
        config: Record<string, string>;
      }>;
    },
  });

  const save = useMutation({
    mutationFn: () =>
      rpc("save_finance_snapshot", { p_from: from, p_to: to, p_note: note || null }),
    onSuccess: async () => {
      toast.success(t("finance.controls.snapshotSaved"));
      setNote("");
      await qc.invalidateQueries({ queryKey: ["finance-snapshots"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const signOff = useMutation({
    mutationFn: (snapshotId: string) =>
      rpc("finance_sign_off", { p_snapshot_id: snapshotId, p_scope: "statement", p_note: null }),
    onSuccess: async () => {
      toast.success(t("finance.controls.signed"));
      await qc.invalidateQueries({ queryKey: ["finance-signoffs"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addDoc = useMutation({
    mutationFn: () =>
      rpc("register_finance_document", {
        p_source_type: "manual",
        p_source_id: null,
        p_doc_type: docType,
        p_reference_no: docRef || null,
        p_title: docTitle,
        p_file_path: docPath || null,
      }),
    onSuccess: async () => {
      toast.success(t("finance.controls.docSaved"));
      setDocTitle("");
      setDocRef("");
      setDocPath("");
      await qc.invalidateQueries({ queryKey: ["finance-documents"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveFramework = useMutation({
    mutationFn: () =>
      rpc("save_finance_framework", {
        p_framework: framework,
        p_effective_from: new Date().toISOString().slice(0, 10),
        p_config: mapping,
      }),
    onSuccess: async () => {
      toast.success(t("finance.controls.frameworkSaved"));
      setMapping({});
      await qc.invalidateQueries({ queryKey: ["finance-frameworks"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("finance.controls.snapshots")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {canManage && (
            <div className="space-y-2">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("finance.controls.note")}
              />
              <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
                {save.isPending ? t("common.loading") : t("finance.controls.saveSnapshot")}
              </Button>
            </div>
          )}
          {(snapshots.data ?? []).map((s) => (
            <div key={s.id} className="rounded-md border p-3 text-xs">
              <div className="font-medium">
                {s.report_date} · v{s.version} · {s.period_from} → {s.period_to}
              </div>
              <div className="truncate font-mono text-muted-foreground">{s.source_hash}</div>
              {s.note && <div className="text-muted-foreground">{s.note}</div>}
              {canManage && (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0 text-xs"
                  onClick={() => signOff.mutate(s.id)}
                  disabled={signOff.isPending}
                >
                  {t("finance.controls.signOff")}
                </Button>
              )}
            </div>
          ))}
          {(snapshots.data ?? []).length === 0 && (
            <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("finance.controls.signoffs")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(signoffs.data ?? []).map((s) => (
            <div key={s.id} className="rounded-md border p-3 text-xs">
              <div className="font-medium">
                {s.scope} · {s.period_start} → {s.period_end}
              </div>
              <div className="text-muted-foreground">
                {s.reviewer_name} · {s.signed_at}
              </div>
              <div className="truncate font-mono text-muted-foreground">{s.statement_hash}</div>
            </div>
          ))}
          {(signoffs.data ?? []).length === 0 && (
            <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("finance.controls.documents")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {canManage && (
            <div className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t("finance.controls.docTitle")}</Label>
                  <Input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.controls.docRef")}</Label>
                  <Input value={docRef} onChange={(e) => setDocRef(e.target.value)} />
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t("finance.controls.docType")}</Label>
                  <Input value={docType} onChange={(e) => setDocType(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.controls.docPath")}</Label>
                  <Input value={docPath} onChange={(e) => setDocPath(e.target.value)} />
                </div>
              </div>
              <Button
                size="sm"
                onClick={() => addDoc.mutate()}
                disabled={addDoc.isPending || !docTitle.trim()}
              >
                {addDoc.isPending ? t("common.loading") : t("finance.controls.addDoc")}
              </Button>
            </div>
          )}
          {(documents.data ?? []).map((d) => (
            <div key={d.id} className="rounded-md border p-3 text-xs">
              <div className="font-medium">{d.title}</div>
              <div className="text-muted-foreground">
                {d.doc_type}
                {d.reference_no ? ` · ${d.reference_no}` : ""} · {d.created_at}
              </div>
              {d.file_path && (
                <div className="truncate font-mono text-muted-foreground">{d.file_path}</div>
              )}
            </div>
          ))}
          {(documents.data ?? []).length === 0 && (
            <div className="text-sm text-muted-foreground">{t("common.empty")}</div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("finance.controls.framework")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {canManage && (
            <div className="space-y-2">
              <div className="space-y-1">
                <Label>{t("finance.controls.frameworkName")}</Label>
                <Input value={framework} onChange={(e) => setFramework(e.target.value)} />
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label>{t("finance.controls.accountCode")}</Label>
                  <Input
                    className="w-28"
                    value={accountCode}
                    onChange={(e) => setAccountCode(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.controls.statementLine")}</Label>
                  <select
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    value={statementLine}
                    onChange={(e) => setStatementLine(e.target.value)}
                  >
                    {STATEMENT_LINES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setMapping((m) => ({ ...m, [accountCode.trim()]: statementLine }))}
                >
                  {t("finance.controls.addMapping")}
                </Button>
              </div>
              {Object.keys(mapping).length > 0 && (
                <pre className="overflow-x-auto rounded bg-muted p-2 text-xs">
                  {JSON.stringify(mapping, null, 2)}
                </pre>
              )}
              <Button
                size="sm"
                onClick={() => saveFramework.mutate()}
                disabled={saveFramework.isPending}
              >
                {saveFramework.isPending
                  ? t("common.loading")
                  : t("finance.controls.saveFramework")}
              </Button>
            </div>
          )}
          {(frameworks.data ?? []).map((f) => (
            <div key={f.id} className="rounded-md border p-3 text-xs">
              <div className="font-medium">
                {f.framework} {f.is_active ? "· active" : ""} · {f.effective_from}
              </div>
              {Object.keys(f.config ?? {}).length > 0 && (
                <pre className="mt-1 overflow-x-auto text-[11px] text-muted-foreground">
                  {JSON.stringify(f.config, null, 2)}
                </pre>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
