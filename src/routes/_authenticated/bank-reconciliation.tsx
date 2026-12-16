import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { usePaymentAccounts, type PaymentAccount } from "@/hooks/usePaymentAccounts";
import { formatCurrency } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { ArrowLeft, ArrowLeftRight, Download, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { BankStatementImport } from "@/components/bank-statement-import";

export const Route = createFileRoute("/_authenticated/bank-reconciliation")({
  head: () => ({
    meta: [
      { title: "Bank reconciliation — Elshadai" },
      { name: "description", content: "Compare the school's recorded bank transactions with the bank statement and reconcile the difference." },
      { property: "og:title", content: "Bank reconciliation — Elshadai" },
      { property: "og:description", content: "Compare, match, investigate, confirm and reconcile school bank accounts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BankRecPage,
});

const db = supabase as any;
const today = () => new Date().toISOString().slice(0, 10);

type Rec = {
  id: string; payment_account_id: string; period_start: string; period_end: string;
  statement_opening: number; statement_closing: number; system_balance: number | null; difference: number | null;
  status: string; notes: string | null; matched_count: number | null; unmatched_bank_count: number | null;
  unmatched_system_count: number | null; completed_by_name: string | null; completed_at: string | null;
  supersedes_id: string | null; created_at: string;
};
type StLine = { id: string; txn_date: string; description: string | null; reference: string | null; amount: number; bank_txn_id: string | null; status: string; matched_line_id: string | null; posted_entry_id: string | null; post_kind: string | null };
type SysLine = { line_id: string; date: string; memo: string | null; source_type: string; amount: number; matched: boolean; system_only: boolean };
type View = {
  locked: boolean; system_balance: number; statement_closing: number; outstanding_system: number; unresolved_bank: number;
  adjusted_bank: number; adjusted_book: number; difference: number; statement_lines: StLine[]; system_lines: SysLine[];
};

function useRecs() {
  return useQuery({
    queryKey: ["bank-recs"],
    queryFn: async (): Promise<Rec[]> => {
      const { data, error } = await db.from("bank_reconciliations").select("*").order("period_end", { ascending: false }).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}
function useBalances() {
  return useQuery({
    queryKey: ["bank-balances"],
    queryFn: async (): Promise<Record<string, number>> => {
      const { data, error } = await db.rpc("bank_account_balances");
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((r: any) => [r.account_id, Number(r.balance)]));
    },
  });
}

function errMsg(e: any) { return e?.message ?? String(e); }

function BankRecPage() {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <Workspace recId={open} onBack={() => setOpen(null)} onOpen={setOpen} />;
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
      <div>
        <h1 className="text-2xl font-semibold">{t("bankrec.title")}</h1>
        <p className="text-muted-foreground">{t("bankrec.subtitle")}</p>
      </div>
      <Tabs defaultValue="recs">
        <TabsList className="flex h-auto w-full flex-wrap">
          <TabsTrigger value="recs" className="flex-1">{t("bankrec.reconciliations")}</TabsTrigger>
          <TabsTrigger value="accounts" className="flex-1">{t("bankrec.accounts")}</TabsTrigger>
        </TabsList>
        <TabsContent value="recs" className="pt-3"><RecList onOpen={setOpen} /></TabsContent>
        <TabsContent value="accounts" className="pt-3"><Accounts /></TabsContent>
      </Tabs>
    </div>
  );
}

function statusBadge(t: any, s: string) {
  const v = s === "completed" ? "default" : s === "completed_with_difference" ? "destructive" : s === "superseded" ? "outline" : "secondary";
  return <Badge variant={v as any}>{t(`bankrec.status.${s}`)}</Badge>;
}

function RecList({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const recs = useRecs();
  const accounts = usePaymentAccounts();
  const { data: business } = useBusiness();
  const cur = business?.currency ?? "RWF";
  const name = (id: string) => accounts.data?.find((a) => a.id === id)?.name ?? "—";
  const [newOpen, setNewOpen] = useState(false);
  return (
    <div className="space-y-4">
      <Button size="lg" onClick={() => setNewOpen(true)}><Plus className="mr-2 h-5 w-5" />{t("bankrec.start")}</Button>
      {(recs.data ?? []).length === 0 && <p className="py-10 text-center text-muted-foreground">{t("bankrec.none")}</p>}
      <div className="space-y-3">
        {(recs.data ?? []).map((r) => (
          <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="w-full rounded-xl border bg-card p-4 text-left">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-lg font-semibold">{name(r.payment_account_id)}</span>
              {statusBadge(t, r.status)}
            </div>
            <div className="mt-1 text-muted-foreground">{r.period_start} → {r.period_end}</div>
            <div className="mt-2 grid grid-cols-1 gap-1 text-sm sm:grid-cols-3">
              <span>{t("bankrec.statementBalance")}: {formatCurrency(r.statement_closing, cur)}</span>
              {r.system_balance != null && <span>{t("bankrec.systemBalance")}: {formatCurrency(r.system_balance, cur)}</span>}
              {r.difference != null && <span>{t("bankrec.difference")}: {formatCurrency(r.difference, cur)}</span>}
            </div>
            {r.completed_at && <div className="mt-1 text-sm text-muted-foreground">{t("bankrec.by", { name: r.completed_by_name ?? "—", date: new Date(r.completed_at).toLocaleString() })}</div>}
          </button>
        ))}
      </div>
      <NewRecDialog open={newOpen} onOpenChange={setNewOpen} onCreated={onOpen} />
    </div>
  );
}

function bankAccounts(list?: PaymentAccount[]) {
  return (list ?? []).filter((a) => a.is_active && a.method !== "credit");
}

function NewRecDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const accounts = usePaymentAccounts();
  const [acc, setAcc] = useState("");
  const [start, setStart] = useState(today().slice(0, 8) + "01");
  const [end, setEnd] = useState(today());
  const [opening, setOpening] = useState("");
  const [closing, setClosing] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!acc || closing === "") return toast.error(t("bankrec.fillAll"));
    setBusy(true);
    const { data, error } = await db.rpc("bank_rec_start", { _account: acc, _start: start, _end: end, _opening: Number(opening || 0), _closing: Number(closing) });
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    qc.invalidateQueries({ queryKey: ["bank-recs"] });
    onOpenChange(false);
    onCreated(data);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("bankrec.start")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2"><Label>{t("bankrec.account")}</Label>
            <Select value={acc} onValueChange={setAcc}>
              <SelectTrigger className="h-12"><SelectValue placeholder={t("bankrec.chooseAccount")} /></SelectTrigger>
              <SelectContent>{bankAccounts(accounts.data).map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label>{t("bankrec.from")}</Label><Input className="h-12" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="space-y-2"><Label>{t("bankrec.to")}</Label><Input className="h-12" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
          </div>
          <div className="space-y-2"><Label>{t("bankrec.statementOpening")}</Label><Input className="h-12" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.statementClosing")}</Label><Input className="h-12" inputMode="decimal" value={closing} onChange={(e) => setClosing(e.target.value)} /></div>
        </div>
        <DialogFooter><Button size="lg" onClick={save} disabled={busy}>{busy ? t("common.saving") : t("bankrec.begin")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Workspace({ recId, onBack, onOpen }: { recId: string; onBack: () => void; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const cur = business?.currency ?? "RWF";
  const recs = useRecs();
  const accounts = usePaymentAccounts();
  const rec = recs.data?.find((r) => r.id === recId);
  const view = useQuery({
    queryKey: ["bank-rec-view", recId],
    queryFn: async (): Promise<View> => {
      const { data, error } = await db.rpc("bank_rec_view", { _rec: recId });
      if (error) throw error;
      return data;
    },
  });
  const v = view.data;
  const locked = !!rec && rec.status !== "draft";
  const accName = accounts.data?.find((a) => a.id === rec?.payment_account_id)?.name ?? "";
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["bank-rec-view", recId] });
    qc.invalidateQueries({ queryKey: ["bank-recs"] });
    qc.invalidateQueries({ queryKey: ["bank-balances"] });
  };
  async function call(fn: string, args: Record<string, unknown>, ok?: string) {
    const { error } = await db.rpc(fn, args);
    if (error) { toast.error(errMsg(error)); return false; }
    if (ok) toast.success(ok);
    refresh();
    return true;
  }

  const [matchFor, setMatchFor] = useState<StLine | null>(null);
  const [postFor, setPostFor] = useState<StLine | null>(null);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [correctOpen, setCorrectOpen] = useState(false);
  const [headerOpen, setHeaderOpen] = useState(false);

  const sysById = useMemo(() => new Map((v?.system_lines ?? []).map((s) => [s.line_id, s])), [v]);
  const unmatchedSys = (v?.system_lines ?? []).filter((s) => !s.matched);
  const matched = (v?.statement_lines ?? []).filter((s) => s.status === "matched");
  const bankOpen = (v?.statement_lines ?? []).filter((s) => s.status !== "matched");

  function pdf() {
    if (!v || !rec) return;
    const doc = new jsPDF();
    doc.setFontSize(15); doc.text(`${business?.name ?? ""} — ${t("bankrec.title")}`, 14, 16);
    doc.setFontSize(10);
    doc.text(`${accName} · ${rec.period_start} → ${rec.period_end} · ${t(`bankrec.status.${rec.status}`)}`, 14, 23);
    if (rec.completed_at) doc.text(t("bankrec.by", { name: rec.completed_by_name ?? "—", date: new Date(rec.completed_at).toLocaleString() }), 14, 29);
    autoTable(doc, { startY: 34, theme: "plain", body: [
      [t("bankrec.statementClosing"), formatCurrency(v.statement_closing, cur)],
      [t("bankrec.outstandingSystem"), formatCurrency(v.outstanding_system, cur)],
      [t("bankrec.adjustedBank"), formatCurrency(v.adjusted_bank, cur)],
      [t("bankrec.systemBalance"), formatCurrency(v.system_balance, cur)],
      [t("bankrec.unresolvedBank"), formatCurrency(v.unresolved_bank, cur)],
      [t("bankrec.adjustedBook"), formatCurrency(v.adjusted_book, cur)],
      [t("bankrec.difference"), formatCurrency(v.difference, cur)],
    ] });
    const sec = (title: string, rows: string[][]) => {
      autoTable(doc, { head: [[title, "", "", ""]], body: rows.length ? rows : [[t("bankrec.nothing"), "", "", ""]], startY: (doc as any).lastAutoTable.finalY + 6 });
    };
    sec(t("bankrec.matched"), matched.map((s) => [s.txn_date, s.description ?? "", s.post_kind ? t(`bankrec.kind.${s.post_kind}`) : (sysById.get(s.matched_line_id!)?.memo ?? ""), formatCurrency(s.amount, cur)]));
    sec(t("bankrec.unmatchedBank"), bankOpen.map((s) => [s.txn_date, s.description ?? "", t(`bankrec.line.${s.status}`), formatCurrency(s.amount, cur)]));
    sec(t("bankrec.unmatchedSystem"), unmatchedSys.map((s) => [s.date, s.memo ?? "", t(`bankrec.source.${s.source_type}`, s.source_type), formatCurrency(s.amount, cur)]));
    sec(t("bankrec.chargesInterest"), matched.filter((s) => s.post_kind === "bank_charge" || s.post_kind === "bank_interest").map((s) => [s.txn_date, s.description ?? "", t(`bankrec.kind.${s.post_kind}`), formatCurrency(s.amount, cur)]));
    if (rec.notes) { doc.text(`${t("bankrec.notes")}: ${rec.notes}`, 14, (doc as any).lastAutoTable.finalY + 10); }
    doc.save(`bank-reconciliation-${rec.period_end}.pdf`);
  }

  if (!rec || !v) return <div className="p-8"><Button variant="ghost" onClick={onBack}><ArrowLeft className="mr-2 h-4 w-4" />{t("common.back", "Back")}</Button></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}><ArrowLeft className="mr-2 h-4 w-4" />{t("bankrec.reconciliations")}</Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={pdf}><Download className="mr-2 h-4 w-4" />PDF</Button>
          {locked && rec.status !== "superseded" && <Button variant="outline" onClick={() => setCorrectOpen(true)}><Pencil className="mr-2 h-4 w-4" />{t("bankrec.correct")}</Button>}
          {!locked && !rec.supersedes_id && (
            <Button variant="ghost" className="text-destructive" onClick={async () => { if (await call("bank_rec_delete_draft", { _rec: rec.id })) onBack(); }}>
              <Trash2 className="mr-2 h-4 w-4" />{t("bankrec.deleteDraft")}
            </Button>
          )}
        </div>
      </div>
      <div>
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold">{accName} {statusBadge(t, rec.status)}</h1>
        <p className="text-muted-foreground">{rec.period_start} → {rec.period_end}</p>
        {locked && <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"><Lock className="h-4 w-4" />{t("bankrec.lockedNote")}</p>}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={t("bankrec.systemBalance")} value={formatCurrency(v.system_balance, cur)} />
        <Stat label={t("bankrec.statementBalance")} value={formatCurrency(v.statement_closing, cur)}
          action={!locked ? <Button variant="ghost" size="sm" onClick={() => setHeaderOpen(true)}><Pencil className="h-4 w-4" /></Button> : null} />
        <Stat label={t("bankrec.difference")} value={formatCurrency(v.difference, cur)} tone={v.difference === 0 ? "ok" : "bad"} />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">{t("bankrec.result")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Row label={t("bankrec.statementClosing")} value={formatCurrency(v.statement_closing, cur)} />
          <Row label={t("bankrec.outstandingSystem")} value={formatCurrency(v.outstanding_system, cur)} muted />
          <Row label={t("bankrec.adjustedBank")} value={formatCurrency(v.adjusted_bank, cur)} strong />
          <div className="my-2 border-t" />
          <Row label={t("bankrec.systemBalance")} value={formatCurrency(v.system_balance, cur)} />
          <Row label={t("bankrec.unresolvedBank")} value={formatCurrency(v.unresolved_bank, cur)} muted />
          <Row label={t("bankrec.adjustedBook")} value={formatCurrency(v.adjusted_book, cur)} strong />
          <div className="my-2 border-t" />
          <Row label={t("bankrec.difference")} value={formatCurrency(v.difference, cur)} strong />
          {!locked && <Button size="lg" className="mt-3 w-full" onClick={() => setCompleteOpen(true)}>{t("bankrec.complete")}</Button>}
          {rec.notes && <p className="pt-2 text-sm text-muted-foreground">{t("bankrec.notes")}: {rec.notes}</p>}
        </CardContent>
      </Card>

      {!locked && (
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("bankrec.imp.title")}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-muted-foreground">{t("bankrec.imp.hint")}</p>
            <BankStatementImport recId={rec.id} periodStart={rec.period_start} periodEnd={rec.period_end} cur={cur} onDone={refresh} />
          </CardContent>
        </Card>
      )}
      {!locked && <AddLine recId={rec.id} onAdded={refresh} />}

      <Section title={t("bankrec.unmatchedBank")} hint={t("bankrec.unmatchedBankHint")} empty={bankOpen.length === 0}>
        {bankOpen.map((s) => (
          <div key={s.id} className="space-y-3 rounded-lg border p-4">
            <LineHead date={s.txn_date} text={s.description} sub={[s.reference, s.bank_txn_id].filter(Boolean).join(" · ")} amount={s.amount} cur={cur}
              badge={<Badge variant="secondary">{t(`bankrec.line.${s.status}`)}</Badge>} />
            {!locked && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setMatchFor(s)}>{t("bankrec.match")}</Button>
                <Button size="sm" variant="outline" onClick={() => setPostFor(s)}>{t("bankrec.record")}</Button>
                {s.status !== "bank_only" && <Button size="sm" variant="outline" onClick={() => call("bank_rec_set_line_status", { _line: s.id, _status: "bank_only" })}>{t("bankrec.markBankOnly")}</Button>}
                {s.status !== "ignored"
                  ? <Button size="sm" variant="ghost" onClick={() => call("bank_rec_set_line_status", { _line: s.id, _status: "ignored" })}>{t("bankrec.ignore")}</Button>
                  : <Button size="sm" variant="ghost" onClick={() => call("bank_rec_set_line_status", { _line: s.id, _status: "unmatched" })}>{t("bankrec.restore")}</Button>}
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => call("bank_rec_delete_line", { _line: s.id })}><Trash2 className="h-4 w-4" /></Button>
              </div>
            )}
          </div>
        ))}
      </Section>

      <Section title={t("bankrec.unmatchedSystem")} hint={t("bankrec.unmatchedSystemHint")} empty={unmatchedSys.length === 0}>
        {unmatchedSys.map((s) => (
          <div key={s.line_id} className="space-y-3 rounded-lg border p-4">
            <LineHead date={s.date} text={s.memo} sub={t(`bankrec.source.${s.source_type}`, s.source_type)} amount={s.amount} cur={cur}
              badge={s.system_only ? <Badge variant="secondary">{t("bankrec.systemOnly")}</Badge> : null} />
            {!locked && (
              <Button size="sm" variant="outline" onClick={() => call("bank_rec_mark_system", { _rec: rec.id, _journal_line: s.line_id, _on: !s.system_only })}>
                {s.system_only ? t("bankrec.unmarkSystemOnly") : t("bankrec.markSystemOnly")}
              </Button>
            )}
          </div>
        ))}
      </Section>

      <Section title={t("bankrec.matched")} empty={matched.length === 0}>
        {matched.map((s) => {
          const sys = s.matched_line_id ? sysById.get(s.matched_line_id) : undefined;
          return (
            <div key={s.id} className="space-y-2 rounded-lg border p-4">
              <LineHead date={s.txn_date} text={s.description} sub={s.post_kind ? t(`bankrec.kind.${s.post_kind}`) : `${t("bankrec.matchedWith")}: ${sys?.memo ?? "—"} (${sys?.date ?? ""})`} amount={s.amount} cur={cur}
                badge={<Badge>{t("bankrec.line.matched")}</Badge>} />
              {!locked && !s.posted_entry_id && <Button size="sm" variant="ghost" onClick={() => call("bank_rec_set_line_status", { _line: s.id, _status: "unmatched" })}>{t("bankrec.unmatch")}</Button>}
            </div>
          );
        })}
      </Section>

      {matchFor && <MatchDialog line={matchFor} candidates={unmatchedSys} cur={cur} onClose={() => setMatchFor(null)}
        onPick={async (id) => { if (await call("bank_rec_match", { _line: matchFor.id, _journal_line: id })) setMatchFor(null); }} />}
      {postFor && <PostDialog line={postFor} accounts={bankAccounts(accounts.data).filter((a) => a.id !== rec.payment_account_id)} cur={cur} onClose={() => setPostFor(null)}
        onConfirm={async (kind, other, note) => { if (await call("bank_rec_post_line", { _line: postFor.id, _kind: kind, _other_account: other, _note: note }, t("bankrec.recorded"))) setPostFor(null); }} />}
      {completeOpen && <CompleteDialog diff={v.difference} cur={cur} onClose={() => setCompleteOpen(false)}
        onConfirm={async (accept, notes) => { if (await call("bank_rec_complete", { _rec: rec.id, _accept_difference: accept, _notes: notes }, t("bankrec.completed"))) setCompleteOpen(false); }} />}
      {correctOpen && <ReasonDialog title={t("bankrec.correct")} hint={t("bankrec.correctHint")} onClose={() => setCorrectOpen(false)}
        onConfirm={async (reason) => {
          const { data, error } = await db.rpc("bank_rec_correct", { _rec: rec.id, _reason: reason });
          if (error) return toast.error(errMsg(error));
          setCorrectOpen(false); refresh(); onOpen(data);
        }} />}
      {headerOpen && <HeaderDialog rec={rec} onClose={() => setHeaderOpen(false)}
        onSave={async (o, c, n) => { if (await call("bank_rec_update_header", { _rec: rec.id, _opening: o, _closing: c, _notes: n })) setHeaderOpen(false); }} />}
    </div>
  );
}

function Stat({ label, value, tone, action }: { label: string; value: string; tone?: "ok" | "bad"; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between text-sm text-muted-foreground">{label}{action}</div>
      <div className={`mt-1 text-xl font-semibold ${tone === "ok" ? "text-primary" : tone === "bad" ? "text-destructive" : ""}`}>{value}</div>
    </div>
  );
}
function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return <div className={`flex justify-between gap-4 ${strong ? "font-semibold" : ""} ${muted ? "text-muted-foreground" : ""}`}><span>{label}</span><span className="text-right">{value}</span></div>;
}
function Section({ title, hint, empty, children }: { title: string; hint?: string; empty: boolean; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-3">
      <div><h2 className="text-lg font-semibold">{title}</h2>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>
      {empty ? <p className="text-muted-foreground">{t("bankrec.nothing")}</p> : <div className="space-y-2">{children}</div>}
    </section>
  );
}
function LineHead({ date, text, sub, amount, cur, badge }: { date: string; text: string | null; sub?: string; amount: number; cur: string; badge?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="font-medium">{text || "—"}</div>
        <div className="text-sm text-muted-foreground">{date}{sub ? ` · ${sub}` : ""}</div>
      </div>
      <div className="text-right">
        <div className={`font-semibold ${amount > 0 ? "text-primary" : ""}`}>{amount > 0 ? "+" : "−"}{formatCurrency(Math.abs(amount), cur)}</div>
        <div className="text-xs text-muted-foreground">{amount > 0 ? t("bankrec.in") : t("bankrec.out")}</div>
        {badge}
      </div>
    </div>
  );
}

function AddLine({ recId, onAdded }: { recId: string; onAdded: () => void }) {
  const { t } = useTranslation();
  const [date, setDate] = useState(today());
  const [desc, setDesc] = useState("");
  const [ref, setRef] = useState("");
  const [txn, setTxn] = useState("");
  const [amt, setAmt] = useState("");
  const [dir, setDir] = useState<"in" | "out">("in");
  const [busy, setBusy] = useState(false);
  async function add() {
    const n = Number(amt);
    if (!n || n <= 0) return toast.error(t("bankrec.fillAll"));
    setBusy(true);
    const { error } = await db.rpc("bank_rec_add_line", { _rec: recId, _date: date, _description: desc, _reference: ref, _amount: dir === "in" ? n : -n, _bank_txn_id: txn });
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    setDesc(""); setRef(""); setTxn(""); setAmt(""); onAdded();
  }
  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">{t("bankrec.addLine")}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant={dir === "in" ? "default" : "outline"} className="h-12" onClick={() => setDir("in")}>{t("bankrec.in")}</Button>
          <Button type="button" variant={dir === "out" ? "default" : "outline"} className="h-12" onClick={() => setDir("out")}>{t("bankrec.out")}</Button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2"><Label>{t("bankrec.amount")}</Label><Input className="h-12" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.date")}</Label><Input className="h-12" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.description")}</Label><Input className="h-12" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.reference")}</Label><Input className="h-12" value={ref} onChange={(e) => setRef(e.target.value)} /></div>
          <div className="space-y-2 sm:col-span-2"><Label>{t("bankrec.bankTxnId")}</Label><Input className="h-12" value={txn} onChange={(e) => setTxn(e.target.value)} /></div>
        </div>
        <Button size="lg" onClick={add} disabled={busy}><Plus className="mr-2 h-5 w-5" />{t("bankrec.add")}</Button>
      </CardContent>
    </Card>
  );
}

function MatchDialog({ line, candidates, cur, onClose, onPick }: { line: StLine; candidates: SysLine[]; cur: string; onClose: () => void; onPick: (id: string) => void }) {
  const { t } = useTranslation();
  const same = candidates.filter((c) => Math.sign(c.amount) === Math.sign(line.amount));
  const sorted = [...same].sort((a, b) => Math.abs(Math.abs(a.amount) - Math.abs(line.amount)) - Math.abs(Math.abs(b.amount) - Math.abs(line.amount)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{t("bankrec.matchTitle", { amount: formatCurrency(Math.abs(line.amount), cur) })}</DialogTitle></DialogHeader>
        {sorted.length === 0 && <p className="text-muted-foreground">{t("bankrec.noCandidates")}</p>}
        <div className="space-y-2">
          {sorted.map((c) => {
            const exact = Math.abs(c.amount) === Math.abs(line.amount);
            return (
              <button key={c.line_id} type="button" onClick={() => onPick(c.line_id)} className={`w-full rounded-lg border p-4 text-left ${exact ? "border-primary" : ""}`}>
                <div className="flex justify-between gap-3"><span className="font-medium">{c.memo || "—"}</span><span className="font-semibold">{formatCurrency(Math.abs(c.amount), cur)}</span></div>
                <div className="text-sm text-muted-foreground">{c.date} · {t(`bankrec.source.${c.source_type}`, c.source_type)}{exact ? ` · ${t("bankrec.sameAmount")}` : ""}</div>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PostDialog({ line, accounts, cur, onClose, onConfirm }: { line: StLine; accounts: PaymentAccount[]; cur: string; onClose: () => void; onConfirm: (kind: string, other: string | null, note: string) => void }) {
  const { t } = useTranslation();
  const kinds = line.amount < 0 ? ["bank_charge", "transfer", "other"] : ["bank_interest", "transfer", "other"];
  const [kind, setKind] = useState(kinds[0]);
  const [other, setOther] = useState("");
  const [note, setNote] = useState(line.description ?? "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("bankrec.recordTitle", { amount: formatCurrency(Math.abs(line.amount), cur) })}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-2">
            {kinds.map((k) => (
              <Button key={k} type="button" variant={kind === k ? "default" : "outline"} className="h-12 justify-start" onClick={() => setKind(k)}>
                {k === "transfer" && <ArrowLeftRight className="mr-2 h-4 w-4" />}{t(`bankrec.kind.${k}${k === "other" ? (line.amount > 0 ? "_in" : "_out") : ""}`)}
              </Button>
            ))}
          </div>
          {kind === "transfer" && (
            <div className="space-y-2"><Label>{line.amount > 0 ? t("bankrec.transferFrom") : t("bankrec.transferTo")}</Label>
              <Select value={other} onValueChange={setOther}>
                <SelectTrigger className="h-12"><SelectValue placeholder={t("bankrec.chooseAccount")} /></SelectTrigger>
                <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground">{t("bankrec.transferNote")}</p>
            </div>
          )}
          <div className="space-y-2"><Label>{t("bankrec.description")}</Label><Input className="h-12" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <p className="text-sm text-muted-foreground">{t("bankrec.recordConfirm")}</p>
        </div>
        <DialogFooter><Button size="lg" disabled={kind === "transfer" && !other} onClick={() => onConfirm(kind, kind === "transfer" ? other : null, note)}>{t("bankrec.confirmRecord")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CompleteDialog({ diff, cur, onClose, onConfirm }: { diff: number; cur: string; onClose: () => void; onConfirm: (accept: boolean, notes: string) => void }) {
  const { t } = useTranslation();
  const [accept, setAccept] = useState(false);
  const [notes, setNotes] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("bankrec.complete")}</DialogTitle></DialogHeader>
        {diff === 0 ? <p>{t("bankrec.balancedReady")}</p> : (
          <div className="space-y-3">
            <p className="text-destructive">{t("bankrec.stillDifference", { amount: formatCurrency(diff, cur) })}</p>
            <label className="flex items-start gap-3"><Checkbox checked={accept} onCheckedChange={(c) => setAccept(!!c)} /><span>{t("bankrec.acceptDifference")}</span></label>
          </div>
        )}
        <div className="space-y-2"><Label>{t("bankrec.notes")}</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <p className="text-sm text-muted-foreground">{t("bankrec.lockWarning")}</p>
        <DialogFooter><Button size="lg" disabled={diff !== 0 && (!accept || !notes.trim())} onClick={() => onConfirm(diff !== 0, notes)}>{t("bankrec.complete")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({ title, hint, onClose, onConfirm }: { title: string; hint: string; onClose: () => void; onConfirm: (r: string) => void }) {
  const { t } = useTranslation();
  const [r, setR] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <p className="text-muted-foreground">{hint}</p>
        <div className="space-y-2"><Label>{t("bankrec.reason")}</Label><Textarea value={r} onChange={(e) => setR(e.target.value)} /></div>
        <DialogFooter><Button size="lg" disabled={!r.trim()} onClick={() => onConfirm(r)}>{title}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HeaderDialog({ rec, onClose, onSave }: { rec: Rec; onClose: () => void; onSave: (o: number, c: number, n: string) => void }) {
  const { t } = useTranslation();
  const [o, setO] = useState(String(rec.statement_opening));
  const [c, setC] = useState(String(rec.statement_closing));
  const [n, setN] = useState(rec.notes ?? "");
  return (
    <Dialog open onOpenChange={(x) => !x && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("bankrec.statementBalance")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2"><Label>{t("bankrec.statementOpening")}</Label><Input className="h-12" inputMode="decimal" value={o} onChange={(e) => setO(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.statementClosing")}</Label><Input className="h-12" inputMode="decimal" value={c} onChange={(e) => setC(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.notes")}</Label><Textarea value={n} onChange={(e) => setN(e.target.value)} /></div>
        </div>
        <DialogFooter><Button size="lg" onClick={() => onSave(Number(o || 0), Number(c || 0), n)}>{t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Accounts() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const accounts = usePaymentAccounts();
  const balances = useBalances();
  const details = useQuery({
    queryKey: ["bank-account-details"],
    queryFn: async () => {
      const { data, error } = await db.from("payment_accounts").select("id, bank_name, account_number, currency");
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((d: any) => [d.id, d])) as Record<string, { bank_name: string | null; account_number: string | null; currency: string | null }>;
    },
  });
  const [edit, setEdit] = useState<PaymentAccount | null>(null);
  const [transfer, setTransfer] = useState(false);
  const list = (accounts.data ?? []).filter((a) => a.method !== "credit");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">{t("bankrec.accountsHint")}</p>
        <Button size="lg" variant="outline" onClick={() => setTransfer(true)}><ArrowLeftRight className="mr-2 h-5 w-5" />{t("bankrec.transfer")}</Button>
      </div>
      {list.length === 0 && <p className="py-6 text-center text-muted-foreground">{t("bankrec.noAccounts")}</p>}
      {list.map((a) => {
        const d = details.data?.[a.id];
        const c = d?.currency || business?.currency || "RWF";
        return (
          <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-lg font-semibold">{a.name}{!a.is_active && <Badge variant="outline">{t("bankrec.inactive")}</Badge>}</div>
              <div className="text-sm text-muted-foreground">{[d?.bank_name, d?.account_number || a.reference, c].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="text-right">
              <div className="text-sm text-muted-foreground">{t("bankrec.systemBalance")}</div>
              <div className="text-lg font-semibold">{formatCurrency(balances.data?.[a.id] ?? 0, c)}</div>
              <Button variant="ghost" size="sm" onClick={() => setEdit(a)}><Pencil className="mr-1 h-4 w-4" />{t("bankrec.editDetails")}</Button>
            </div>
          </div>
        );
      })}
      {edit && <EditAccount acc={edit} d={details.data?.[edit.id]} onClose={() => { setEdit(null); qc.invalidateQueries({ queryKey: ["bank-account-details"] }); }} />}
      {transfer && <TransferDialog accounts={bankAccounts(accounts.data)} onClose={() => { setTransfer(false); qc.invalidateQueries({ queryKey: ["bank-balances"] }); }} />}
    </div>
  );
}

function EditAccount({ acc, d, onClose }: { acc: PaymentAccount; d?: { bank_name: string | null; account_number: string | null; currency: string | null }; onClose: () => void }) {
  const { t } = useTranslation();
  const [bank, setBank] = useState(d?.bank_name ?? "");
  const [num, setNum] = useState(d?.account_number ?? acc.reference ?? "");
  const [cur, setCur] = useState(d?.currency ?? "");
  async function save() {
    const { error } = await db.rpc("bank_account_update", { _account: acc.id, _bank_name: bank, _account_number: num, _currency: cur });
    if (error) return toast.error(errMsg(error));
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{acc.name}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2"><Label>{t("bankrec.bankName")}</Label><Input className="h-12" value={bank} onChange={(e) => setBank(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.accountNumber")}</Label><Input className="h-12" value={num} onChange={(e) => setNum(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.currency")}</Label><Input className="h-12" placeholder="RWF" value={cur} onChange={(e) => setCur(e.target.value.toUpperCase())} /></div>
        </div>
        <DialogFooter><Button size="lg" onClick={save}>{t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TransferDialog({ accounts, onClose }: { accounts: PaymentAccount[]; onClose: () => void }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  async function save() {
    if (!from || !to || from === to || !(Number(amt) > 0)) return toast.error(t("bankrec.fillAll"));
    const { error } = await db.rpc("record_money_transfer", { _from: from, _to: to, _amount: Number(amt), _date: date, _note: note || null });
    if (error) return toast.error(errMsg(error));
    toast.success(t("bankrec.transferDone"));
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("bankrec.transfer")}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t("bankrec.transferNote")}</p>
        <div className="space-y-4">
          {([["transferFromLabel", from, setFrom], ["transferToLabel", to, setTo]] as const).map(([k, val, set]) => (
            <div key={k} className="space-y-2"><Label>{t(`bankrec.${k}`)}</Label>
              <Select value={val} onValueChange={set}>
                <SelectTrigger className="h-12"><SelectValue placeholder={t("bankrec.chooseAccount")} /></SelectTrigger>
                <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
              </Select></div>
          ))}
          <div className="space-y-2"><Label>{t("bankrec.amount")}</Label><Input className="h-12" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.date")}</Label><Input className="h-12" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="space-y-2"><Label>{t("bankrec.description")}</Label><Input className="h-12" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <DialogFooter><Button size="lg" onClick={save}>{t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
