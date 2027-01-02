import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HandCoins, Plus, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import { formatCurrency } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/cooperative_/payments")({
  head: () => ({
    meta: [
      { title: "Member payments & advances — Elshadai" },
      {
        name: "description",
        content: "Member cash advances and repayments, posted to the financial ledger.",
      },
    ],
  }),
  component: CoopPaymentsPage,
});

const rpc = (name: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      n: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);

type Advance = {
  id: string;
  member_id: string;
  amount: number;
  payment_method: string;
  reference_no: string | null;
  advance_date: string;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};
type Repayment = {
  id: string;
  member_id: string;
  amount: number;
  payment_method: string;
  reference_no: string | null;
  repayment_date: string;
  note: string | null;
  voided_at: string | null;
  voided_reason: string | null;
};

const emptyAdvance = {
  amount: "",
  payment_method: "cash",
  reference_no: "",
  advance_date: "",
  note: "",
};
const emptyRepayment = {
  amount: "",
  payment_method: "cash",
  reference_no: "",
  repayment_date: "",
  note: "",
};

function CoopPaymentsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const canManage = !!me?.isManager;

  const [selectedMember, setSelectedMember] = useState("");
  const [advanceForm, setAdvanceForm] = useState(emptyAdvance);
  const [repaymentForm, setRepaymentForm] = useState(emptyRepayment);
  const [saving, setSaving] = useState(false);
  const [reversing, setReversing] = useState<{
    kind: "advance" | "repayment";
    id: string;
  } | null>(null);
  const [reason, setReason] = useState("");

  const members = useQuery({
    queryKey: ["coop-members"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_members")
        .select("id, member_number, full_name, status")
        .order("member_number");
      if (error) throw error;
      return (data ?? []) as {
        id: string;
        member_number: string;
        full_name: string;
        status: string;
      }[];
    },
  });
  const memberName = (id: string) =>
    (members.data ?? []).find((m) => m.id === id)?.full_name ?? id.slice(0, 8);

  const advances = useQuery({
    queryKey: ["coop-member-advances"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_member_advances")
        .select(
          "id,member_id,amount,payment_method,reference_no,advance_date,note,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Advance[];
    },
  });

  const repayments = useQuery({
    queryKey: ["coop-advance-repayments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_advance_repayments")
        .select(
          "id,member_id,amount,payment_method,reference_no,repayment_date,note,voided_at,voided_reason",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Repayment[];
    },
  });

  const balance = useQuery({
    queryKey: ["coop-advance-balance", selectedMember],
    enabled: !!selectedMember,
    queryFn: async () => {
      const { data, error } = await rpc("coop_member_advance_balance", {
        p_member_id: selectedMember,
      });
      if (error) throw new Error(error.message);
      return Number(data ?? 0);
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["coop-member-advances"] });
    qc.invalidateQueries({ queryKey: ["coop-advance-repayments"] });
    qc.invalidateQueries({ queryKey: ["coop-advance-balance"] });
  };

  async function recordAdvance() {
    if (!selectedMember) return toast.error(t("cooperative.sharesPage.selectMember"));
    setSaving(true);
    const { error } = await rpc("coop_record_advance", {
      p_member_id: selectedMember,
      p_amount: Number(advanceForm.amount),
      p_payment_method: advanceForm.payment_method,
      p_reference_no: advanceForm.reference_no.trim() || null,
      p_advance_date: advanceForm.advance_date || null,
      p_note: advanceForm.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.paymentsPage.advanceRecorded"));
    setAdvanceForm(emptyAdvance);
    invalidate();
  }

  async function recordRepayment() {
    if (!selectedMember) return toast.error(t("cooperative.sharesPage.selectMember"));
    setSaving(true);
    const { error } = await rpc("coop_record_repayment", {
      p_member_id: selectedMember,
      p_amount: Number(repaymentForm.amount),
      p_payment_method: repaymentForm.payment_method,
      p_reference_no: repaymentForm.reference_no.trim() || null,
      p_repayment_date: repaymentForm.repayment_date || null,
      p_note: repaymentForm.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.paymentsPage.repaymentRecorded"));
    setRepaymentForm(emptyRepayment);
    invalidate();
  }

  async function reverse() {
    if (!reversing) return;
    setSaving(true);
    const fn = reversing.kind === "advance" ? "coop_reverse_advance" : "coop_reverse_repayment";
    const { error } = await rpc(fn, {
      [`p_${reversing.kind}_id`]: reversing.id,
      p_reason: reason.trim(),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.paymentsPage.reversed"));
    setReversing(null);
    setReason("");
    invalidate();
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("cooperative.payments")}</h1>
          <p className="text-sm text-muted-foreground">{t("cooperative.paymentsDesc")}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/finance">{t("nav.finance")}</Link>
        </Button>
      </header>

      <div className="space-y-1">
        <Label>{t("cooperative.sharesPage.member")}</Label>
        <Select value={selectedMember} onValueChange={setSelectedMember}>
          <SelectTrigger className="max-w-md">
            <SelectValue placeholder={t("cooperative.sharesPage.selectMember")} />
          </SelectTrigger>
          <SelectContent>
            {(members.data ?? []).map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.member_number} — {m.full_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {selectedMember && (
        <Card>
          <CardContent className="p-4 text-sm">
            {t("cooperative.paymentsPage.owedByMember")}:{" "}
            <span className="text-lg font-bold">{formatCurrency(balance.data ?? 0, currency)}</span>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HandCoins className="h-4 w-4" />
              {t("cooperative.paymentsPage.recordAdvance")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.amount")}</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={advanceForm.amount}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.method")}</Label>
                <Select
                  value={advanceForm.payment_method}
                  onValueChange={(v) => setAdvanceForm({ ...advanceForm, payment_method: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">{t("payment.cash")}</SelectItem>
                    <SelectItem value="mtn_momo">{t("payment.mtn_momo")}</SelectItem>
                    <SelectItem value="airtel_money">{t("payment.airtel_money")}</SelectItem>
                    <SelectItem value="bank">{t("payment.bank")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.date")}</Label>
                <Input
                  type="date"
                  value={advanceForm.advance_date}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, advance_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.reference")}</Label>
                <Input
                  value={advanceForm.reference_no}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, reference_no: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("common.note")}</Label>
              <Input
                value={advanceForm.note}
                onChange={(e) => setAdvanceForm({ ...advanceForm, note: e.target.value })}
              />
            </div>
            {canManage && (
              <Button onClick={recordAdvance} disabled={saving} className="gap-2">
                <Plus className="h-4 w-4" />
                {t("cooperative.paymentsPage.recordAdvance")}
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("cooperative.paymentsPage.recordRepayment")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.amount")}</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={repaymentForm.amount}
                  onChange={(e) => setRepaymentForm({ ...repaymentForm, amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.method")}</Label>
                <Select
                  value={repaymentForm.payment_method}
                  onValueChange={(v) => setRepaymentForm({ ...repaymentForm, payment_method: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">{t("payment.cash")}</SelectItem>
                    <SelectItem value="mtn_momo">{t("payment.mtn_momo")}</SelectItem>
                    <SelectItem value="airtel_money">{t("payment.airtel_money")}</SelectItem>
                    <SelectItem value="bank">{t("payment.bank")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.agriPage.date")}</Label>
                <Input
                  type="date"
                  value={repaymentForm.repayment_date}
                  onChange={(e) =>
                    setRepaymentForm({
                      ...repaymentForm,
                      repayment_date: e.target.value,
                    })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.reference")}</Label>
                <Input
                  value={repaymentForm.reference_no}
                  onChange={(e) =>
                    setRepaymentForm({
                      ...repaymentForm,
                      reference_no: e.target.value,
                    })
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{t("common.note")}</Label>
              <Input
                value={repaymentForm.note}
                onChange={(e) => setRepaymentForm({ ...repaymentForm, note: e.target.value })}
              />
            </div>
            {canManage && (
              <Button onClick={recordRepayment} disabled={saving} className="gap-2">
                <Plus className="h-4 w-4" />
                {t("cooperative.paymentsPage.recordRepayment")}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("cooperative.paymentsPage.advances")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {(advances.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("cooperative.agriPage.date")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.member")}</th>
                  <th className="p-2 text-right">{t("cooperative.sharesPage.amount")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.method")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.reference")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                  {canManage && <th className="p-2" />}
                </tr>
              </thead>
              <tbody>
                {(advances.data ?? []).map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="p-2 whitespace-nowrap">{a.advance_date}</td>
                    <td className="p-2 whitespace-nowrap">{memberName(a.member_id)}</td>
                    <td className="p-2 text-right font-medium">
                      {formatCurrency(Number(a.amount), currency)}
                    </td>
                    <td className="p-2 whitespace-nowrap">{t(`payment.${a.payment_method}`)}</td>
                    <td className="p-2">{a.reference_no ?? "—"}</td>
                    <td className="p-2">
                      {a.voided_at ? (
                        <Badge variant="secondary" title={a.voided_reason ?? ""}>
                          {t("cooperative.sharesPage.reversed")}
                        </Badge>
                      ) : (
                        <Badge>{t("cooperative.sharesPage.active")}</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="p-2">
                        {!a.voided_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReversing({ kind: "advance", id: a.id });
                              setReason("");
                            }}
                            className="gap-1"
                          >
                            <RotateCcw className="h-3 w-3" />
                            {t("cooperative.sharesPage.reverse")}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("cooperative.paymentsPage.repayments")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {(repayments.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("cooperative.agriPage.date")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.member")}</th>
                  <th className="p-2 text-right">{t("cooperative.sharesPage.amount")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.method")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.reference")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                  {canManage && <th className="p-2" />}
                </tr>
              </thead>
              <tbody>
                {(repayments.data ?? []).map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="p-2 whitespace-nowrap">{r.repayment_date}</td>
                    <td className="p-2 whitespace-nowrap">{memberName(r.member_id)}</td>
                    <td className="p-2 text-right font-medium">
                      {formatCurrency(Number(r.amount), currency)}
                    </td>
                    <td className="p-2 whitespace-nowrap">{t(`payment.${r.payment_method}`)}</td>
                    <td className="p-2">{r.reference_no ?? "—"}</td>
                    <td className="p-2">
                      {r.voided_at ? (
                        <Badge variant="secondary" title={r.voided_reason ?? ""}>
                          {t("cooperative.sharesPage.reversed")}
                        </Badge>
                      ) : (
                        <Badge>{t("cooperative.sharesPage.active")}</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="p-2">
                        {!r.voided_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReversing({ kind: "repayment", id: r.id });
                              setReason("");
                            }}
                            className="gap-1"
                          >
                            <RotateCcw className="h-3 w-3" />
                            {t("cooperative.sharesPage.reverse")}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!reversing} onOpenChange={(o) => !o && setReversing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("cooperative.sharesPage.reverseTitle")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{t("cooperative.sharesPage.reason")}</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReversing(null)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={reverse} disabled={saving || !reason.trim()}>
              {t("cooperative.sharesPage.reverse")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
