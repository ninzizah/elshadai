import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins, Plus, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe } from "@/hooks/useDepartments";
import type { CoopMember } from "./cooperative_.members";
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
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/cooperative_/shares")({
  head: () => ({
    meta: [
      { title: "Shares & contributions — Elshadai" },
      {
        name: "description",
        content:
          "Cooperative member share purchases and contributions, posted to the financial ledger.",
      },
    ],
  }),
  component: CoopSharesPage,
});

const rpc = (name: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      n: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);

type Settings = { share_value: number; updated_at: string };
type Balance = { kind: string; share_count: number; amount: number };
type Contribution = {
  id: string;
  member_id: string;
  kind: string;
  share_count: number | null;
  amount: number;
  share_value_at_posting: number | null;
  payment_method: string;
  reference_no: string | null;
  contribution_date: string;
  note: string | null;
  entry_id: string | null;
  voided_at: string | null;
  voided_reason: string | null;
  created_at: string;
};

const emptyForm = {
  kind: "share",
  share_count: "1",
  amount: "",
  payment_method: "cash",
  reference_no: "",
  contribution_date: "",
  note: "",
};

function CoopSharesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const canManage = !!me?.isManager;

  const [selectedMember, setSelectedMember] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [valueInput, setValueInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [reversing, setReversing] = useState<Contribution | null>(null);
  const [reason, setReason] = useState("");

  const members = useQuery({
    queryKey: ["coop-members"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_members")
        .select("id, member_number, full_name, status")
        .order("member_number");
      if (error) throw error;
      return (data ?? []) as Pick<CoopMember, "id" | "member_number" | "full_name" | "status">[];
    },
  });
  const memberName = (id: string) =>
    (members.data ?? []).find((m) => m.id === id)?.full_name ?? id.slice(0, 8);

  const settings = useQuery({
    queryKey: ["coop-share-settings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_share_settings")
        .select("share_value,updated_at")
        .maybeSingle();
      if (error) throw error;
      return (data ?? { share_value: 10000, updated_at: "" }) as Settings;
    },
  });

  const balances = useQuery({
    queryKey: ["coop-share-balances", selectedMember],
    enabled: !!selectedMember,
    queryFn: async () => {
      const { data, error } = await rpc("coop_member_share_balance", {
        p_member_id: selectedMember,
      });
      if (error) throw new Error(error.message);
      return (data as Balance[]) ?? [];
    },
  });

  const contributions = useQuery({
    queryKey: ["coop-share-contributions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("coop_share_contributions")
        .select(
          "id,member_id,kind,share_count,amount,share_value_at_posting,payment_method,reference_no,contribution_date,note,entry_id,voided_at,voided_reason,created_at",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Contribution[];
    },
  });

  async function saveValue() {
    const val = Number(valueInput);
    if (!Number.isFinite(val) || val <= 0) {
      toast.error(t("cooperative.sharesPage.invalidValue"));
      return;
    }
    setSaving(true);
    const { error } = await rpc("coop_set_share_value", { p_share_value: val });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.sharesPage.valueSaved"));
    setValueInput("");
    qc.invalidateQueries({ queryKey: ["coop-share-settings"] });
  }

  async function record() {
    if (!selectedMember) return toast.error(t("cooperative.sharesPage.selectMember"));
    setSaving(true);
    const { error } = await rpc("coop_record_share_contribution", {
      p_member_id: selectedMember,
      p_kind: form.kind,
      p_share_count: form.kind === "share" ? Number(form.share_count) : null,
      p_amount: form.kind === "share" ? null : Number(form.amount),
      p_payment_method: form.payment_method,
      p_reference_no: form.reference_no.trim() || null,
      p_contribution_date: form.contribution_date || null,
      p_note: form.note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.sharesPage.recorded"));
    setForm(emptyForm);
    qc.invalidateQueries({ queryKey: ["coop-share-contributions"] });
    qc.invalidateQueries({ queryKey: ["coop-share-balances"] });
  }

  async function reverse() {
    if (!reversing) return;
    setSaving(true);
    const { error } = await rpc("coop_reverse_share_contribution", {
      p_contribution_id: reversing.id,
      p_reason: reason.trim(),
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("cooperative.sharesPage.reversed"));
    setReversing(null);
    setReason("");
    qc.invalidateQueries({ queryKey: ["coop-share-contributions"] });
    qc.invalidateQueries({ queryKey: ["coop-share-balances"] });
  }

  const computedShares = Number(form.share_count || 0) * Number(settings.data?.share_value ?? 0);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("cooperative.shares")}</h1>
          <p className="text-sm text-muted-foreground">{t("cooperative.sharesDesc")}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/finance">{t("nav.finance")}</Link>
        </Button>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Coins className="h-4 w-4" /> {t("cooperative.sharesPage.shareValue")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("cooperative.sharesPage.currentValue")}:{" "}
              <span className="font-semibold text-foreground">
                {formatCurrency(Number(settings.data?.share_value ?? 0), currency)}
              </span>
            </p>
            {canManage && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label>{t("cooperative.sharesPage.newValue")}</Label>
                  <Input
                    type="number"
                    min="1"
                    step="0.01"
                    value={valueInput}
                    onChange={(e) => setValueInput(e.target.value)}
                    placeholder={String(settings.data?.share_value ?? 10000)}
                    className="w-40"
                  />
                </div>
                <Button onClick={saveValue} disabled={saving}>
                  {t("cooperative.sharesPage.saveValue")}
                </Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {t("cooperative.sharesPage.shareValueHint")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("cooperative.sharesPage.recordTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>{t("cooperative.sharesPage.member")}</Label>
              <Select value={selectedMember} onValueChange={setSelectedMember}>
                <SelectTrigger>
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
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.kind")}</Label>
                <Select
                  value={form.kind}
                  onValueChange={(v) =>
                    setForm({ ...form, kind: v, share_count: v === "share" ? "1" : "", amount: "" })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="share">{t("cooperative.sharesPage.kindShare")}</SelectItem>
                    <SelectItem value="regular_contribution">
                      {t("cooperative.sharesPage.kindRegular")}
                    </SelectItem>
                    <SelectItem value="special_contribution">
                      {t("cooperative.sharesPage.kindSpecial")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {form.kind === "share" ? (
                <div className="space-y-1">
                  <Label>{t("cooperative.sharesPage.shareCount")}</Label>
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    value={form.share_count}
                    onChange={(e) => setForm({ ...form, share_count: e.target.value })}
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label>{t("cooperative.sharesPage.amount")}</Label>
                  <Input
                    type="number"
                    min="1"
                    step="0.01"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  />
                </div>
              )}
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.method")}</Label>
                <Select
                  value={form.payment_method}
                  onValueChange={(v) => setForm({ ...form, payment_method: v })}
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
                <Label>{t("cooperative.sharesPage.date")}</Label>
                <Input
                  type="date"
                  value={form.contribution_date}
                  onChange={(e) => setForm({ ...form, contribution_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("cooperative.sharesPage.reference")}</Label>
                <Input
                  value={form.reference_no}
                  onChange={(e) => setForm({ ...form, reference_no: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("common.note")}</Label>
                <Input
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </div>
            </div>
            {form.kind === "share" && (
              <p className="text-sm font-medium">
                {t("cooperative.sharesPage.total")}: {formatCurrency(computedShares, currency)}
              </p>
            )}
            {canManage && (
              <Button onClick={record} disabled={saving} className="gap-2">
                <Plus className="h-4 w-4" /> {t("cooperative.sharesPage.record")}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      {selectedMember && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("cooperative.sharesPage.balances")} — {memberName(selectedMember)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {(balances.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
            ) : (
              <div className="space-y-2">
                {(balances.data ?? []).map((b) => (
                  <div
                    key={b.kind}
                    className="flex items-center justify-between rounded-lg border p-3 text-sm"
                  >
                    <span>
                      {t(
                        `cooperative.sharesPage.kind${b.kind === "share" ? "Share" : b.kind === "regular_contribution" ? "Regular" : "Special"}`,
                      )}
                    </span>
                    <span className="font-semibold">
                      {b.kind === "share"
                        ? `${b.share_count} × ${formatCurrency(Number(settings.data?.share_value ?? 0), currency)} = `
                        : ""}
                      {formatCurrency(Number(b.amount), currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("cooperative.sharesPage.history")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {(contributions.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("common.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("cooperative.sharesPage.date")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.member")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.kind")}</th>
                  <th className="p-2 text-right">{t("cooperative.sharesPage.amount")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.method")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.reference")}</th>
                  <th className="p-2">{t("cooperative.sharesPage.status")}</th>
                  {canManage && <th className="p-2" />}
                </tr>
              </thead>
              <tbody>
                {(contributions.data ?? []).map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="p-2 whitespace-nowrap">{c.contribution_date}</td>
                    <td className="p-2 whitespace-nowrap">{memberName(c.member_id)}</td>
                    <td className="p-2 whitespace-nowrap">
                      {t(
                        `cooperative.sharesPage.kind${c.kind === "share" ? "Share" : c.kind === "regular_contribution" ? "Regular" : "Special"}`,
                      )}
                      {c.kind === "share" && c.share_count ? ` (${c.share_count})` : ""}
                    </td>
                    <td className="p-2 text-right font-medium">
                      {formatCurrency(Number(c.amount), currency)}
                    </td>
                    <td className="p-2 whitespace-nowrap">{t(`payment.${c.payment_method}`)}</td>
                    <td className="p-2">{c.reference_no ?? "—"}</td>
                    <td className="p-2">
                      {c.voided_at ? (
                        <Badge variant="secondary" title={c.voided_reason ?? ""}>
                          {t("cooperative.sharesPage.reversed")}
                        </Badge>
                      ) : (
                        <Badge>{t("cooperative.sharesPage.active")}</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="p-2">
                        {!c.voided_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReversing(c);
                              setReason("");
                            }}
                            className="gap-1"
                          >
                            <RotateCcw className="h-3 w-3" /> {t("cooperative.sharesPage.reverse")}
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
