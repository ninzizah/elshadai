import { CorrectButton, CorrectedBadge } from "@/components/correct-transaction";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Loader2, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency } from "@/lib/format";
import { DIRECT_PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { todayIso, useStudentBalances, useStudents, type Student } from "@/hooks/useSchool";

export const Route = createFileRoute("/_authenticated/students")({
  head: () => ({
    meta: [
      { title: "Students & fees — Elshadai" },
      { name: "description", content: "Student records, school fees charged, payments received and the balance each family still owes." },
      { property: "og:title", content: "Students & fees — Elshadai" },
      { property: "og:description", content: "Keep every student's fees, payments and balance in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Students,
});

const NO_ACCOUNT = "__none__";

function Students() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const students = useStudents();
  const { map: balances } = useStudentBalances();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Student | null>(null);
  const qc = useQueryClient();

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["students"] }),
      qc.invalidateQueries({ queryKey: ["student-fees"] }),
      qc.invalidateQueries({ queryKey: ["student-payments"] }),
    ]);
  };

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (students.data ?? []).filter(
      (s) =>
        !q ||
        s.full_name.toLowerCase().includes(q) ||
        (s.class_name ?? "").toLowerCase().includes(q) ||
        (s.student_code ?? "").toLowerCase().includes(q) ||
        (s.guardian_name ?? "").toLowerCase().includes(q),
    );
  }, [students.data, search]);

  const totalOwed = Object.values(balances).reduce((s, b) => s + Math.max(0, b.balance), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("school.students.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("school.students.subtitle")}</p>
        </div>
        <NewStudentDialog onDone={refresh} />
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{t("school.outstanding")}</div>
            <div className="text-2xl font-bold">{formatCurrency(totalOwed, currency)}</div>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("school.students.search")} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">{t("school.students.list")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {list.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            list.map((s) => {
              const b = balances[s.id] ?? { billed: 0, discounts: 0, paid: 0, balance: 0 };
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelected(s)}
                  className="flex w-full flex-col gap-2 rounded-lg border p-4 text-left transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-medium leading-snug">{s.full_name}</div>
                    <div className="text-sm text-muted-foreground">
                      {[s.class_name, s.student_code, s.guardian_name].filter(Boolean).join(" · ") || t("school.students.noDetails")}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 sm:justify-end">
                    <div className="text-right">
                      <div className="text-xs text-muted-foreground">{t("school.students.paidOf", {
                        paid: formatCurrency(b.paid, currency),
                        billed: formatCurrency(b.billed - b.discounts, currency),
                      })}</div>
                      <div className="font-semibold">{formatCurrency(b.balance, currency)}</div>
                    </div>
                    <Badge variant={b.balance > 0 ? "destructive" : "secondary"}>
                      {b.balance > 0 ? t("school.students.owing") : t("school.students.clear")}
                    </Badge>
                  </div>
                </button>
              );
            })
          )}
        </CardContent>
      </Card>

      <StudentDialog student={selected} onClose={() => setSelected(null)} onDone={refresh} currency={currency} />
    </div>
  );
}

function NewStudentDialog({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [code, setCode] = useState("");
  const [className, setClassName] = useState("");
  const [guardian, setGuardian] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      if (!fullName.trim()) throw new Error(t("school.students.nameRequired"));
      const { error } = await supabase.from("students").insert({
        business_id: business!.id,
        full_name: fullName.trim(),
        student_code: code.trim() || null,
        class_name: className.trim() || null,
        guardian_name: guardian.trim() || null,
        guardian_phone: phone.trim() || null,
        note: note.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("common.success"));
      setFullName(""); setCode(""); setClassName(""); setGuardian(""); setPhone(""); setNote("");
      setOpen(false);
      await onDone();
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><Plus className="mr-2 h-4 w-4" />{t("school.students.new")}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{t("school.students.new")}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("school.students.fullName")}</Label>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t("school.students.code")}</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t("school.students.class")}</Label>
              <Input value={className} onChange={(e) => setClassName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t("school.students.guardian")}</Label>
              <Input value={guardian} onChange={(e) => setGuardian(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{t("school.students.guardianPhone")}</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t("common.note")}</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StudentDialog({
  student, onClose, onDone, currency,
}: {
  student: Student | null;
  onClose: () => void;
  onDone: () => Promise<void>;
  currency: string;
}) {
  const { t } = useTranslation();
  const { fees, payments, map } = useStudentBalances();
  const { data: accounts } = useActivePaymentAccounts();

  const [feeDesc, setFeeDesc] = useState("");
  const [feeTerm, setFeeTerm] = useState("");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeDue, setFeeDue] = useState("");
  const [feeKind, setFeeKind] = useState<"charge" | "discount">("charge");

  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("cash");
  const [payAccount, setPayAccount] = useState(NO_ACCOUNT);
  const [receipt, setReceipt] = useState("");

  const b = student ? map[student.id] ?? { billed: 0, discounts: 0, paid: 0, balance: 0 } : null;
  const studentFees = (fees.data ?? []).filter((f) => f.student_id === student?.id);
  const studentPayments = (payments.data ?? []).filter((p) => p.student_id === student?.id);

  const addFee = useMutation({
    mutationFn: async () => {
      if (!student) return;
      if (!feeDesc.trim()) throw new Error(t("school.students.feeDescriptionRequired"));
      if (!(Number(feeAmount) > 0)) throw new Error(t("school.invalidAmount"));
      const { error } = await supabase.rpc("record_student_fee", {
        p_student_id: student.id,
        p_description: feeDesc.trim(),
        p_amount: Number(feeAmount),
        p_kind: feeKind,
        p_term: feeTerm.trim() || undefined,
        p_due_date: feeDue || undefined,
        p_note: undefined,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("common.success"));
      setFeeDesc(""); setFeeAmount(""); setFeeDue(""); setFeeTerm("");
      await onDone();
    },
    onError: (e: any) => toast.error(e.message),
  });

  const addPayment = useMutation({
    mutationFn: async () => {
      if (!student) return;
      if (!(Number(payAmount) > 0)) throw new Error(t("school.invalidAmount"));
      const { error } = await supabase.rpc("record_student_payment", {
        p_student_id: student.id,
        p_amount: Number(payAmount),
        p_method: payMethod,
        p_payment_account_id: payAccount === NO_ACCOUNT ? undefined : payAccount,
        p_paid_on: todayIso(),
        p_receipt_no: receipt.trim() || undefined,
        p_note: undefined,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("common.success"));
      setPayAmount(""); setReceipt("");
      await onDone();
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Dialog open={!!student} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{student?.full_name}</DialogTitle>
        </DialogHeader>

        {student && b && (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-3">
              <Mini label={t("school.students.billed")} value={formatCurrency(b.billed - b.discounts, currency)} />
              <Mini label={t("school.students.paid")} value={formatCurrency(b.paid, currency)} />
              <Mini label={t("school.students.balance")} value={formatCurrency(b.balance, currency)} />
            </div>
            <p className="text-sm text-muted-foreground">
              {[student.class_name, student.guardian_name, student.guardian_phone].filter(Boolean).join(" · ")}
            </p>

            <div className="space-y-3 rounded-lg border p-4">
              <div className="font-medium">{t("school.students.addFee")}</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t("school.students.feeDescription")}</Label>
                  <Input value={feeDesc} onChange={(e) => setFeeDesc(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>{t("school.students.term")}</Label>
                  <Input value={feeTerm} onChange={(e) => setFeeTerm(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>{t("school.amount")}</Label>
                  <Input value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} inputMode="decimal" />
                </div>
                <div className="space-y-2">
                  <Label>{t("school.students.dueDate")}</Label>
                  <Input type="date" value={feeDue} onChange={(e) => setFeeDue(e.target.value)} />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label>{t("school.students.feeKind")}</Label>
                  <Select value={feeKind} onValueChange={(v) => setFeeKind(v as "charge" | "discount")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="charge">{t("school.students.kindCharge")}</SelectItem>
                      <SelectItem value="discount">{t("school.students.kindDiscount")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button onClick={() => addFee.mutate()} disabled={addFee.isPending}>
                {addFee.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("school.students.saveFee")}
              </Button>
            </div>

            <div className="space-y-3 rounded-lg border p-4">
              <div className="font-medium">{t("school.students.addPayment")}</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t("school.amount")}</Label>
                  <Input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} inputMode="decimal" />
                </div>
                <div className="space-y-2">
                  <Label>{t("payment.method")}</Label>
                  <Select value={payMethod} onValueChange={(v) => setPayMethod(v as PaymentMethod)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {DIRECT_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>{t("accounts.title")}</Label>
                  <Select value={payAccount} onValueChange={setPayAccount}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_ACCOUNT}>{t("school.noAccount")}</SelectItem>
                      {(accounts ?? []).filter((a) => a.method === payMethod).map((a) => (
                        <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>{t("school.students.receipt")}</Label>
                  <Input value={receipt} onChange={(e) => setReceipt(e.target.value)} />
                </div>
              </div>
              <Button onClick={() => addPayment.mutate()} disabled={addPayment.isPending}>
                {addPayment.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("school.students.savePayment")}
              </Button>
            </div>

            <div className="space-y-2">
              <div className="font-medium">{t("school.students.history")}</div>
              {studentFees.length === 0 && studentPayments.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
              ) : (
                <ul className="space-y-2">
                  {studentFees.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm">
                      <span className="min-w-0">
                        <span className={f.voided_at ? "block font-medium line-through" : "block font-medium"}>{f.description}</span>
                        <span className="text-muted-foreground">
                          {f.kind === "discount" ? t("school.students.kindDiscount") : t("school.students.kindCharge")}
                          {f.term ? ` · ${f.term}` : ""} · {String(f.created_at).slice(0, 10)}
                        </span>
                        {f.voided_at && <span className="mt-1 block"><CorrectedBadge reason={f.voided_reason} /></span>}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className={f.voided_at ? "font-semibold text-muted-foreground line-through" : "font-semibold"}>
                          {formatCurrency(Number(f.amount), currency)}
                        </span>
                        {!f.voided_at && <CorrectButton kind="student_fee" id={f.id} size="icon" onDone={onDone} />}
                      </span>
                    </li>
                  ))}
                  {studentPayments.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/30 p-3 text-sm">
                      <span className="min-w-0">
                        <span className={p.voided_at ? "block font-medium line-through" : "block font-medium"}>{t("school.students.payment")}</span>
                        <span className="text-muted-foreground">
                          {t(`payment.${p.method}`, { defaultValue: p.method })} · {p.paid_on}
                          {p.receipt_no ? ` · ${p.receipt_no}` : ""}
                        </span>
                        {p.voided_at && <span className="mt-1 block"><CorrectedBadge reason={p.voided_reason} /></span>}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className={p.voided_at ? "font-semibold text-muted-foreground line-through" : "font-semibold"}>
                          {formatCurrency(Number(p.amount), currency)}
                        </span>
                        {!p.voided_at && <CorrectButton kind="student_payment" id={p.id} size="icon" onDone={onDone} />}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold leading-tight">{value}</div>
    </div>
  );
}
