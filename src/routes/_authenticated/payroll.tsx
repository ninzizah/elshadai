import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { Loader2, Plus, FileDown, Pencil, Undo2 } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBusiness } from "@/hooks/useBusiness";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { formatCurrency } from "@/lib/format";
import { DIRECT_PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { todayIso, monthStartIso } from "@/hooks/useSchool";
import {
  db, EMPLOYMENT_TYPES, PAYROLL_KEYS, usePayrollLines, usePayrollRuns, useSchoolStaff, useStaffAdvances,
  type PayrollLine, type PayrollRun, type SchoolStaff, type StaffAdvance,
} from "@/hooks/usePayroll";

export const Route = createFileRoute("/_authenticated/payroll")({
  head: () => ({
    meta: [
      { title: "Payroll & staff advances — Elshadai" },
      { name: "description", content: "Monthly school payroll with review, approval and payment, plus staff advances and payslips." },
      { property: "og:title", content: "Payroll & staff advances — Elshadai" },
      { property: "og:description", content: "Run the school payroll and track staff advances, connected to the school accounts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PayrollPage,
});

const NO_ACCOUNT = "__none__";
const num = (v: unknown) => Number(v ?? 0);

function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(PAYROLL_KEYS.map((k) => qc.invalidateQueries({ queryKey: k })));
}

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const variant = status === "paid" || status === "repaid" ? "default" : status === "draft" ? "outline" : "secondary";
  return <Badge variant={variant}>{t(`payroll.status.${status}`)}</Badge>;
}

function PayrollPage() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const runs = usePayrollRuns();
  const advances = useStaffAdvances();
  const thisMonth = monthStartIso();
  const current = (runs.data ?? []).find((r) => r.period_month === thisMonth && r.status !== "corrected");
  const outstanding = (advances.data ?? []).filter((a) => a.status === "paid").reduce((s, a) => s + num(a.amount) - num(a.repaid_amount), 0);
  const payable = (runs.data ?? []).filter((r) => r.status === "approved").reduce((s, r) => s + num(r.total_net), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("payroll.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("payroll.subtitle")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t("payroll.thisMonth")} value={formatCurrency(num(current?.total_gross), currency)} />
        <Stat label={t("payroll.staffPayable")} value={formatCurrency(payable, currency)} />
        <Stat label={t("payroll.outstandingAdvances")} value={formatCurrency(outstanding, currency)} />
      </div>
      <Tabs defaultValue="payroll">
        <TabsList className="flex flex-wrap justify-start h-auto">
          <TabsTrigger value="payroll">{t("payroll.tabs.payroll")}</TabsTrigger>
          <TabsTrigger value="staff">{t("payroll.tabs.staff")}</TabsTrigger>
          <TabsTrigger value="advances">{t("payroll.tabs.advances")}</TabsTrigger>
          <TabsTrigger value="history">{t("payroll.tabs.history")}</TabsTrigger>
        </TabsList>
        <TabsContent value="payroll" className="mt-4"><PayrollTab currency={currency} /></TabsContent>
        <TabsContent value="staff" className="mt-4"><StaffTab currency={currency} /></TabsContent>
        <TabsContent value="advances" className="mt-4"><AdvancesTab currency={currency} /></TabsContent>
        <TabsContent value="history" className="mt-4"><HistoryTab currency={currency} /></TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card><CardContent className="p-5">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
    </CardContent></Card>
  );
}

/* ---------------- Payroll ---------------- */

function PayrollTab({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const runs = usePayrollRuns();
  const lines = usePayrollLines();
  const staff = useSchoolStaff();
  const refresh = useRefresh();
  const [month, setMonth] = useState(monthStartIso().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    const { data, error } = await db.rpc("create_payroll", { p_month: `${month}-01` });
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    await refresh();
    setOpenId(data as string);
    toast.success(t("payroll.created"));
  };

  const open = (runs.data ?? []).find((r) => r.id === (openId ?? runs.data?.[0]?.id));

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-5">
          <div className="space-y-1">
            <Label>{t("payroll.month")}</Label>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-48" />
          </div>
          <Button onClick={create} disabled={busy || !(staff.data ?? []).some((s) => s.status === "active")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {t("payroll.prepare")}
          </Button>
          {!(staff.data ?? []).some((s) => s.status === "active") && (
            <p className="text-sm text-muted-foreground">{t("payroll.addStaffFirst")}</p>
          )}
        </CardContent>
      </Card>

      {(runs.data ?? []).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {(runs.data ?? []).map((r) => (
            <Button key={r.id} variant={open?.id === r.id ? "default" : "outline"} onClick={() => setOpenId(r.id)}>
              {r.period_month.slice(0, 7)} · {t(`payroll.status.${r.status}`)}
            </Button>
          ))}
        </div>
      )}

      {open && (
        <RunDetail run={open} lines={(lines.data ?? []).filter((l) => l.run_id === open.id)} staff={staff.data ?? []} currency={currency} />
      )}
    </div>
  );
}

function RunDetail({ run, lines, staff, currency }: { run: PayrollRun; lines: PayrollLine[]; staff: SchoolStaff[]; currency: string }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<PayrollLine | null>(null);
  const [paying, setPaying] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const name = (id: string) => staff.find((s) => s.id === id)?.full_name ?? "—";

  const step = async (status: string) => {
    if (status === "approved" && !window.confirm(t("payroll.confirmApprove"))) return;
    setBusy(true);
    const { error } = await db.rpc("set_payroll_status", { p_run: run.id, p_status: status });
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    await refresh();
    toast.success(t(`payroll.status.${status}`));
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-3">{t("payroll.period")} {run.period_month.slice(0, 7)} <StatusBadge status={run.status} /></CardTitle>
        <div className="flex flex-wrap gap-2">
          {run.status === "draft" && <Button disabled={busy} onClick={() => step("review")}>{t("payroll.sendReview")}</Button>}
          {run.status === "review" && <>
            <Button variant="outline" disabled={busy} onClick={() => step("draft")}>{t("payroll.backToDraft")}</Button>
            <Button disabled={busy} onClick={() => step("approved")}>{t("payroll.approve")}</Button>
          </>}
          {run.status === "approved" && <Button onClick={() => setPaying(true)}>{t("payroll.pay")}</Button>}
          {(run.status === "approved" || run.status === "paid") && <Button variant="outline" onClick={() => setCorrecting(true)}><Undo2 className="h-4 w-4" /> {t("payroll.correct")}</Button>}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t(`payroll.hint.${run.status}`)}</p>
        {run.status === "corrected" && run.corrected_reason && <p className="text-sm">{t("payroll.correctionReason")}: {run.corrected_reason}</p>}
        {run.corrects_run_id && <p className="rounded-lg bg-muted/50 p-3 text-sm">{t("payroll.isCorrection", { paid: formatCurrency(num(run.already_paid), currency) })}</p>}
        <div className="grid gap-3 sm:grid-cols-4">
          <Mini label={t("payroll.gross")} value={formatCurrency(num(run.total_gross), currency)} />
          <Mini label={t("payroll.deductions")} value={formatCurrency(num(run.total_deductions), currency)} />
          <Mini label={t("payroll.advanceRepayment")} value={formatCurrency(num(run.total_advances), currency)} />
          <Mini label={t("payroll.net")} value={formatCurrency(num(run.total_net), currency)} strong />
        </div>
        <div className="space-y-3">
          {lines.sort((a, b) => name(a.staff_id).localeCompare(name(b.staff_id))).map((l) => (
            <div key={l.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold">{name(l.staff_id)}</div>
                <div className="flex gap-2">
                  {run.status === "draft" && <Button size="sm" variant="outline" onClick={() => setEdit(l)}><Pencil className="h-4 w-4" /> {t("common.edit")}</Button>}
                  <Button size="sm" variant="outline" onClick={() => downloadPayslip(t, business?.name ?? "", run, l, staff.find((s) => s.id === l.staff_id), currency)}>
                    <FileDown className="h-4 w-4" /> {t("payroll.payslip")}
                  </Button>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                <Row k={t("payroll.basic")} v={formatCurrency(num(l.basic_salary), currency)} />
                <Row k={t("payroll.allowances")} v={formatCurrency(num(l.allowances), currency)} />
                <Row k={t("payroll.adjustments")} v={formatCurrency(num(l.adjustments), currency)} />
                <Row k={t("payroll.gross")} v={formatCurrency(num(l.gross), currency)} />
                <Row k={t("payroll.deductions")} v={formatCurrency(num(l.deductions), currency)} />
                <Row k={t("payroll.advanceRepayment")} v={formatCurrency(num(l.advance_repayment), currency)} />
                <Row k={t("payroll.net")} v={formatCurrency(num(l.net), currency)} strong />
              </dl>
            </div>
          ))}
        </div>
      </CardContent>
      {edit && <EditLineDialog line={edit} onClose={() => setEdit(null)} />}
      {correcting && <CorrectPayrollDialog run={run} lines={lines} staff={staff} onClose={() => setCorrecting(false)} />}
      {paying && <PayDialog title={t("payroll.pay")} amount={Math.max(0, num(run.total_net) - num(run.already_paid))} currency={currency} onClose={() => setPaying(false)}
        onPay={async (m, acc, date) => {
          const { error } = await db.rpc("pay_payroll", { p_run: run.id, p_method: m, p_payment_account_id: acc, p_paid_on: date });
          if (error) throw error;
        }} />}
    </Card>
  );
}

function Mini({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={strong ? "text-lg font-bold" : "text-base font-semibold"}>{value}</div>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={strong ? "font-bold" : "font-medium"}>{v}</dd>
    </div>
  );
}

function EditLineDialog({ line, onClose }: { line: PayrollLine; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [f, setF] = useState({
    allowances: String(line.allowances), adjustments: String(line.adjustments),
    deductions: String(line.deductions), advance_repayment: String(line.advance_repayment),
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await db.from("payroll_lines").update({
      allowances: num(f.allowances), adjustments: num(f.adjustments),
      deductions: num(f.deductions), advance_repayment: num(f.advance_repayment),
    }).eq("id", line.id);
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    await refresh();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("payroll.editLine")}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["allowances", "adjustments", "deductions", "advance_repayment"] as const).map((k) => (
            <div key={k} className="space-y-1">
              <Label>{t(`payroll.${k === "advance_repayment" ? "advanceRepayment" : k}`)}</Label>
              <Input type="number" inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            </div>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{t("payroll.adjustmentsHint")}</p>
        <DialogFooter><Button onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({ title, amount, currency, onClose, onPay }: {
  title: string; amount: number; currency: string; onClose: () => void;
  onPay: (m: PaymentMethod, account: string | null, date: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const { data: accounts } = useActivePaymentAccounts();
  const [method, setMethod] = useState<PaymentMethod>("bank");
  const [account, setAccount] = useState(NO_ACCOUNT);
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await onPay(method, account === NO_ACCOUNT ? null : account, date);
      await refresh();
      toast.success(t("payroll.paidOk"));
      onClose();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <div className="text-2xl font-bold">{formatCurrency(amount, currency)}</div>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{t("payroll.paymentMethod")}</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{DIRECT_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("payroll.account")}</Label>
            <Select value={account} onValueChange={setAccount}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ACCOUNT}>{t("payroll.defaultAccount")}</SelectItem>
                {(accounts ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label>{t("payroll.date")}</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        <DialogFooter><Button onClick={submit} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("payroll.confirmPay")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CorrectPayrollDialog({ run, lines, staff, onClose }: { run: PayrollRun; lines: PayrollLine[]; staff: SchoolStaff[]; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const fields = ["basic_salary", "allowances", "adjustments", "deductions", "advance_repayment"] as const;
  const label = (k: string) => t(`payroll.${k === "advance_repayment" ? "advanceRepayment" : k === "basic_salary" ? "basic" : k}`);
  const [vals, setVals] = useState<Record<string, Record<string, string>>>(() =>
    Object.fromEntries(lines.map((l) => [l.staff_id, Object.fromEntries(fields.map((f) => [f, String(l[f])]))])));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!reason.trim()) return toast.error(t("corrections.reasonRequired"));
    const changes = lines.flatMap((l) => {
      const v = vals[l.staff_id];
      const diff = fields.some((f) => num(v[f]) !== num(l[f]));
      return diff ? [{ staff_id: l.staff_id, ...Object.fromEntries(fields.map((f) => [f, num(v[f])])) }] : [];
    });
    if (!changes.length) return toast.error(t("payroll.nothingChanged"));
    setBusy(true);
    const { error } = await db.rpc("correct_payroll", { p_run: run.id, p_reason: reason.trim(), p_lines: changes });
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    await refresh();
    toast.success(t("payroll.correctionCreated"));
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{t("payroll.correct")} — {run.period_month.slice(0, 7)}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t(run.status === "paid" ? "payroll.correctExplainPaid" : "payroll.correctExplain")}</p>
        <div className="space-y-4">
          {lines.map((l) => (
            <div key={l.id} className="rounded-lg border p-3">
              <div className="mb-2 font-semibold">{staff.find((s) => s.id === l.staff_id)?.full_name ?? "—"}</div>
              <div className="grid gap-3 sm:grid-cols-3">
                {fields.map((f) => (
                  <div key={f} className="space-y-1">
                    <Label>{label(f)}</Label>
                    <Input type="number" inputMode="decimal" value={vals[l.staff_id][f]}
                      onChange={(e) => setVals({ ...vals, [l.staff_id]: { ...vals[l.staff_id], [f]: e.target.value } })} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="space-y-1">
            <Label>{t("corrections.reason")}</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder={t("corrections.reasonPlaceholder")} />
          </div>
        </div>
        <DialogFooter><Button onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("payroll.createCorrection")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CorrectionsList({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const runs = usePayrollRuns();
  const q = useQuery({
    queryKey: ["payroll-corrections"],
    queryFn: async () => {
      const { data, error } = await db.from("payroll_corrections").select("*").order("corrected_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as { id: string; original_run_id: string; reason: string; original_amount: number; corrected_amount: number | null; difference: number | null; corrected_at: string; approved_at: string | null; original_was_paid: boolean }[];
    },
  });
  if (!(q.data ?? []).length) return null;
  const month = (id: string) => (runs.data ?? []).find((r) => r.id === id)?.period_month.slice(0, 7) ?? "";
  return (
    <Card>
      <CardHeader><CardTitle>{t("payroll.corrections")}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {(q.data ?? []).map((c) => (
          <div key={c.id} className="rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2 font-medium">
              <span>{month(c.original_run_id)} · {new Date(c.corrected_at).toLocaleString()}</span>
              <Badge variant={c.approved_at ? "default" : "secondary"}>{c.approved_at ? t("payroll.status.approved") : t("payroll.status.review")}</Badge>
            </div>
            <div className="mt-1 text-muted-foreground">{c.reason}</div>
            <dl className="mt-2 grid grid-cols-3 gap-2">
              <Row k={t("payroll.originalAmount")} v={formatCurrency(num(c.original_amount), currency)} />
              <Row k={t("payroll.correctedAmount")} v={c.corrected_amount == null ? "—" : formatCurrency(num(c.corrected_amount), currency)} />
              <Row k={t("payroll.difference")} v={c.difference == null ? "—" : formatCurrency(num(c.difference), currency)} strong />
            </dl>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/* ---------------- Staff ---------------- */

const emptyStaff = {
  full_name: "", staff_code: "", position: "", department: "", employment_type: "full_time", start_date: "",
  basic_salary: "", allowances: "", deductions: "", payment_method: "bank" as PaymentMethod, bank_name: "", account_number: "", status: "active",
};

function StaffTab({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const staff = useSchoolStaff();
  const advances = useStaffAdvances();
  const [editing, setEditing] = useState<SchoolStaff | "new" | null>(null);
  const owed = (id: string) => (advances.data ?? []).filter((a) => a.staff_id === id && a.status === "paid").reduce((s, a) => s + num(a.amount) - num(a.repaid_amount), 0);
  return (
    <div className="space-y-4">
      <Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> {t("payroll.addStaff")}</Button>
      {(staff.data ?? []).length === 0 && <p className="text-muted-foreground">{t("payroll.noStaff")}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {(staff.data ?? []).map((s) => (
          <Card key={s.id}><CardContent className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">{s.full_name} {s.staff_code && <span className="text-muted-foreground">· {s.staff_code}</span>}</div>
                <div className="text-sm text-muted-foreground">{[s.position, s.department].filter(Boolean).join(" · ") || "—"}</div>
              </div>
              <Badge variant={s.status === "active" ? "default" : "outline"}>{t(`payroll.staffStatus.${s.status}`)}</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <Row k={t("payroll.basic")} v={formatCurrency(num(s.basic_salary), currency)} />
              <Row k={t("payroll.allowances")} v={formatCurrency(num(s.allowances), currency)} />
              <Row k={t("payroll.deductions")} v={formatCurrency(num(s.deductions), currency)} />
              <Row k={t("payroll.advanceOwed")} v={formatCurrency(owed(s.id), currency)} />
            </dl>
            <Button size="sm" variant="outline" onClick={() => setEditing(s)}><Pencil className="h-4 w-4" /> {t("common.edit")}</Button>
          </CardContent></Card>
        ))}
      </div>
      {editing && <StaffDialog staff={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function StaffDialog({ staff, onClose }: { staff: SchoolStaff | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const refresh = useRefresh();
  const [f, setF] = useState(() => staff ? {
    ...emptyStaff, ...Object.fromEntries(Object.entries(staff).map(([k, v]) => [k, v == null ? "" : String(v)])),
    payment_method: staff.payment_method,
  } : emptyStaff);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const save = async () => {
    if (!f.full_name.trim()) return toast.error(t("payroll.nameRequired"));
    setBusy(true);
    const row = {
      business_id: business?.id, full_name: f.full_name.trim(), staff_code: f.staff_code || null, position: f.position || null,
      department: f.department || null, employment_type: f.employment_type, start_date: f.start_date || null,
      basic_salary: num(f.basic_salary), allowances: num(f.allowances), deductions: num(f.deductions),
      payment_method: f.payment_method, bank_name: f.bank_name || null, account_number: f.account_number || null, status: f.status,
    };
    const { error } = staff ? await db.from("school_staff").update(row).eq("id", staff.id) : await db.from("school_staff").insert(row);
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    await refresh();
    onClose();
  };
  const text = (k: keyof typeof emptyStaff, label: string, type = "text") => (
    <div className="space-y-1"><Label>{label}</Label>
      <Input type={type} inputMode={type === "number" ? "decimal" : undefined} value={f[k] as string} onChange={(e) => set(k, e.target.value)} /></div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{staff ? t("payroll.editStaff") : t("payroll.addStaff")}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {text("full_name", t("payroll.name"))}
          {text("staff_code", t("payroll.staffId"))}
          {text("position", t("payroll.position"))}
          {text("department", t("payroll.department"))}
          <div className="space-y-1"><Label>{t("payroll.employmentType")}</Label>
            <Select value={f.employment_type} onValueChange={(v) => set("employment_type", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{EMPLOYMENT_TYPES.map((e) => <SelectItem key={e} value={e}>{t(`payroll.employment.${e}`)}</SelectItem>)}</SelectContent>
            </Select></div>
          {text("start_date", t("payroll.startDate"), "date")}
          {text("basic_salary", t("payroll.basic"), "number")}
          {text("allowances", t("payroll.allowances"), "number")}
          {text("deductions", t("payroll.deductions"), "number")}
          <div className="space-y-1"><Label>{t("payroll.paymentMethod")}</Label>
            <Select value={f.payment_method} onValueChange={(v) => set("payment_method", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{DIRECT_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>)}</SelectContent>
            </Select></div>
          {f.payment_method !== "cash" && <>
            {text("bank_name", t("payroll.bankName"))}
            {text("account_number", t("payroll.accountNumber"))}
          </>}
          <div className="space-y-1"><Label>{t("payroll.statusLabel")}</Label>
            <Select value={f.status} onValueChange={(v) => set("status", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["active", "inactive"].map((s) => <SelectItem key={s} value={s}>{t(`payroll.staffStatus.${s}`)}</SelectItem>)}</SelectContent>
            </Select></div>
        </div>
        <DialogFooter><Button onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("common.save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Advances ---------------- */

function AdvancesTab({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const staff = useSchoolStaff();
  const advances = useStaffAdvances();
  const refresh = useRefresh();
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<StaffAdvance | null>(null);
  const [repaying, setRepaying] = useState<StaffAdvance | null>(null);
  const name = (id: string) => (staff.data ?? []).find((s) => s.id === id)?.full_name ?? "—";
  const step = async (a: StaffAdvance, status: string) => {
    const { error } = await db.rpc("set_advance_status", { p_id: a.id, p_status: status });
    if (error) return toast.error(errMsg(error));
    await refresh();
  };
  return (
    <div className="space-y-4">
      <Button onClick={() => setAdding(true)} disabled={!(staff.data ?? []).length}><Plus className="h-4 w-4" /> {t("payroll.newAdvance")}</Button>
      {(advances.data ?? []).length === 0 && <p className="text-muted-foreground">{t("payroll.noAdvances")}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {(advances.data ?? []).map((a) => {
          const left = num(a.amount) - num(a.repaid_amount);
          return (
            <Card key={a.id}><CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{name(a.staff_id)}</div>
                  <div className="text-sm text-muted-foreground">{a.advance_date}{a.reason ? ` · ${a.reason}` : ""}</div>
                </div>
                <StatusBadge status={a.status} />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <Row k={t("payroll.advanceAmount")} v={formatCurrency(num(a.amount), currency)} />
                <Row k={t("payroll.monthlyRepayment")} v={formatCurrency(num(a.monthly_repayment), currency)} />
                <Row k={t("payroll.repaid")} v={formatCurrency(num(a.repaid_amount), currency)} />
                <Row k={t("payroll.remaining")} v={formatCurrency(left, currency)} strong />
                <Row k={t("payroll.repaymentMethod")} v={t(`payroll.repay.${a.repayment_method}`)} />
                <Row k={t("payroll.installments")} v={String(a.installments)} />
              </dl>
              <div className="flex flex-wrap gap-2">
                {a.status === "draft" && <>
                  <Button size="sm" onClick={() => step(a, "submitted")}>{t("payroll.submit")}</Button>
                  <Button size="sm" variant="outline" onClick={async () => { const { error } = await db.from("staff_advances").delete().eq("id", a.id); if (error) toast.error(errMsg(error)); await refresh(); }}>{t("common.delete")}</Button>
                </>}
                {a.status === "submitted" && <>
                  <Button size="sm" onClick={() => step(a, "approved")}>{t("payroll.approve")}</Button>
                  <Button size="sm" variant="outline" onClick={() => step(a, "draft")}>{t("payroll.backToDraft")}</Button>
                </>}
                {a.status === "approved" && <Button size="sm" onClick={() => setPaying(a)}>{t("payroll.payAdvance")}</Button>}
                {a.status === "paid" && <Button size="sm" variant="outline" onClick={() => setRepaying(a)}>{t("payroll.cashRepayment")}</Button>}
              </div>
            </CardContent></Card>
          );
        })}
      </div>
      {adding && <AdvanceDialog staff={staff.data ?? []} onClose={() => setAdding(false)} />}
      {paying && <PayDialog title={t("payroll.payAdvance")} amount={num(paying.amount)} currency={currency} onClose={() => setPaying(null)}
        onPay={async (m, acc, date) => {
          const { error } = await db.rpc("pay_staff_advance", { p_id: paying.id, p_method: m, p_payment_account_id: acc, p_paid_on: date });
          if (error) throw error;
        }} />}
      {repaying && <RepayDialog advance={repaying} currency={currency} onClose={() => setRepaying(null)} />}
    </div>
  );
}

function AdvanceDialog({ staff, onClose }: { staff: SchoolStaff[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const refresh = useRefresh();
  const [f, setF] = useState({ staff_id: "", amount: "", advance_date: todayIso(), reason: "", repayment_method: "payroll", installments: "1" });
  const [busy, setBusy] = useState(false);
  const monthly = num(f.amount) / Math.max(1, Math.round(num(f.installments)));
  const save = async (submit: boolean) => {
    if (!f.staff_id || num(f.amount) <= 0) return toast.error(t("payroll.advanceRequired"));
    setBusy(true);
    const { error } = await db.from("staff_advances").insert({
      business_id: business?.id, staff_id: f.staff_id, amount: num(f.amount), advance_date: f.advance_date,
      reason: f.reason || null, repayment_method: f.repayment_method, installments: Math.max(1, Math.round(num(f.installments))),
      monthly_repayment: Math.round(monthly * 100) / 100, status: submit ? "submitted" : "draft",
    });
    setBusy(false);
    if (error) return toast.error(errMsg(error));
    await refresh();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("payroll.newAdvance")}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label>{t("payroll.staffMember")}</Label>
            <Select value={f.staff_id} onValueChange={(v) => setF({ ...f, staff_id: v })}>
              <SelectTrigger><SelectValue placeholder={t("payroll.chooseStaff")} /></SelectTrigger>
              <SelectContent>{staff.filter((s) => s.status === "active").map((s) => <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>{t("payroll.advanceAmount")}</Label><Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div className="space-y-1"><Label>{t("payroll.date")}</Label><Input type="date" value={f.advance_date} onChange={(e) => setF({ ...f, advance_date: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>{t("payroll.reason")}</Label><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
          <div className="space-y-1"><Label>{t("payroll.repaymentMethod")}</Label>
            <Select value={f.repayment_method} onValueChange={(v) => setF({ ...f, repayment_method: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["payroll", "cash"].map((m) => <SelectItem key={m} value={m}>{t(`payroll.repay.${m}`)}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>{t("payroll.installments")}</Label><Input type="number" min={1} value={f.installments} onChange={(e) => setF({ ...f, installments: e.target.value })} /></div>
        </div>
        <p className="text-sm">{t("payroll.monthlyRepayment")}: <strong>{formatCurrency(monthly, business?.currency ?? "RWF")}</strong></p>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => save(false)} disabled={busy}>{t("payroll.saveDraft")}</Button>
          <Button onClick={() => save(true)} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("payroll.submit")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RepayDialog({ advance, currency, onClose }: { advance: StaffAdvance; currency: string; onClose: () => void }) {
  const [amount, setAmount] = useState(String(num(advance.amount) - num(advance.repaid_amount)));
  return <RepayWrapper amount={amount} setAmount={setAmount} advance={advance} currency={currency} onClose={onClose} />;
}

function RepayWrapper({ amount, setAmount, advance, currency, onClose }: {
  amount: string; setAmount: (v: string) => void; advance: StaffAdvance; currency: string; onClose: () => void;
}) {
  const { t } = useTranslation();
  const [confirmed, setConfirmed] = useState(false);
  const left = num(advance.amount) - num(advance.repaid_amount);
  if (confirmed) {
    return <PayDialog title={t("payroll.cashRepayment")} amount={Math.min(num(amount), left)} currency={currency} onClose={onClose}
      onPay={async (m, acc, date) => {
        const { error } = await db.rpc("repay_staff_advance_cash", { p_id: advance.id, p_amount: num(amount), p_method: m, p_payment_account_id: acc, p_paid_on: date });
        if (error) throw error;
      }} />;
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("payroll.cashRepayment")}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t("payroll.remaining")}: {formatCurrency(left, currency)}</p>
        <div className="space-y-1"><Label>{t("payroll.amount")}</Label><Input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <DialogFooter><Button onClick={() => num(amount) > 0 && setConfirmed(true)}>{t("common.next")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- History ---------------- */

function HistoryTab({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const runs = usePayrollRuns();
  const lines = usePayrollLines();
  const staff = useSchoolStaff();
  const posted = (runs.data ?? []).filter((r) => r.status === "approved" || r.status === "paid");
  const postedIds = new Set(posted.map((r) => r.id));
  const total = posted.reduce((s, r) => s + num(r.total_gross), 0);
  const byDept = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of lines.data ?? []) {
      if (!postedIds.has(l.run_id)) continue;
      const d = (staff.data ?? []).find((s) => s.id === l.staff_id)?.department || t("payroll.noDepartment");
      m[d] = (m[d] ?? 0) + num(l.gross);
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.data, staff.data, runs.data]);
  const byStaff = useMemo(() => (staff.data ?? []).map((s) => {
    const mine = (lines.data ?? []).filter((l) => l.staff_id === s.id && (runs.data ?? []).find((r) => r.id === l.run_id)?.status === "paid");
    return { s, paid: mine.reduce((a, l) => a + num(l.net), 0), count: mine.length };
  }).filter((x) => x.count > 0), [staff.data, lines.data, runs.data]);

  return (
    <div className="space-y-4">
      <Stat label={t("payroll.totalSalaryCost")} value={formatCurrency(total, currency)} />
      <CorrectionsList currency={currency} />
      <Card>
        <CardHeader><CardTitle>{t("payroll.previous")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {(runs.data ?? []).length === 0 && <p className="text-muted-foreground">{t("payroll.noPayrolls")}</p>}
          {(runs.data ?? []).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
              <div className="font-medium">{r.period_month.slice(0, 7)}</div>
              <div className="flex items-center gap-3">
                <span>{formatCurrency(num(r.total_gross), currency)}</span>
                <StatusBadge status={r.status} />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t("payroll.departmentCost")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {byDept.length === 0 && <p className="text-muted-foreground">{t("payroll.noPayrolls")}</p>}
          {byDept.map(([d, v]) => <div key={d} className="flex justify-between"><span>{d}</span><strong>{formatCurrency(v, currency)}</strong></div>)}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t("payroll.staffPayments")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {byStaff.length === 0 && <p className="text-muted-foreground">{t("payroll.noPayments")}</p>}
          {byStaff.map(({ s, paid, count }) => (
            <div key={s.id} className="flex justify-between gap-2"><span>{s.full_name} · {t("payroll.months", { count })}</span><strong>{formatCurrency(paid, currency)}</strong></div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

/* ---------------- Payslip PDF ---------------- */

function downloadPayslip(
  t: (k: string) => string, schoolName: string, run: PayrollRun, l: PayrollLine, s: SchoolStaff | undefined, currency: string,
) {
  const doc = new jsPDF();
  const fmt = (v: number) => formatCurrency(v, currency);
  doc.setFontSize(16);
  doc.text(schoolName, 14, 18);
  doc.setFontSize(13);
  doc.text(`${t("payroll.payslip")} — ${run.period_month.slice(0, 7)}`, 14, 27);
  doc.setFontSize(11);
  doc.text(`${t("payroll.staffMember")}: ${s?.full_name ?? ""}${s?.staff_code ? ` (${s.staff_code})` : ""}`, 14, 36);
  if (s?.position) doc.text(`${t("payroll.position")}: ${s.position}`, 14, 42);
  autoTable(doc, {
    startY: 48,
    body: [
      [t("payroll.basic"), fmt(num(l.basic_salary))],
      [t("payroll.allowances"), fmt(num(l.allowances))],
      [t("payroll.adjustments"), fmt(num(l.adjustments))],
      [t("payroll.gross"), fmt(num(l.gross))],
      [t("payroll.deductions"), fmt(-num(l.deductions))],
      [t("payroll.advanceRepayment"), fmt(-num(l.advance_repayment))],
      [t("payroll.net"), fmt(num(l.net))],
      [t("payroll.statusLabel"), t(`payroll.status.${run.status}`) + (run.paid_on ? ` · ${run.paid_on}` : "")],
    ],
    theme: "grid",
    styles: { fontSize: 11 },
  });
  doc.save(`payslip-${(s?.full_name ?? "staff").replace(/\s+/g, "-")}-${run.period_month.slice(0, 7)}.pdf`);
}
