import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { DIRECT_PAYMENT_METHODS, type PaymentMethod } from "@/lib/business-types";
import { usePaymentAccounts } from "@/hooks/usePaymentAccounts";

/** Lets the owner name the exact accounts money moves through (MoMo line, bank account, till). */
export function PaymentAccountsCard({ businessId }: { businessId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const accounts = usePaymentAccounts();
  const [name, setName] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);

  async function add() {
    if (!name.trim()) {
      toast.error(t("accounts.nameRequired"));
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("payment_accounts").insert({
      business_id: businessId,
      name: name.trim(),
      method,
      reference: reference.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setName("");
    setReference("");
    toast.success(t("accounts.saved"));
    await qc.invalidateQueries({ queryKey: ["payment-accounts"] });
  }

  async function toggle(id: string, isActive: boolean) {
    const { error } = await supabase.from("payment_accounts").update({ is_active: !isActive }).eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    await qc.invalidateQueries({ queryKey: ["payment-accounts"] });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("accounts.title")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("accounts.subtitle")}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_150px]">
          <div>
            <Label className="text-xs">{t("accounts.name")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t("accounts.namePlaceholder")} />
          </div>
          <div>
            <Label className="text-xs">{t("payment.method")}</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {DIRECT_PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>{t(`payment.${m}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <Label className="text-xs">{t("accounts.reference")}</Label>
            <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} placeholder={t("accounts.referencePlaceholder")} />
          </div>
          <Button onClick={add} disabled={saving} className="gap-2">
            <Plus className="h-4 w-4" /> {t("accounts.add")}
          </Button>
        </div>

        {(accounts.data ?? []).length === 0 ? (
          <div className="text-sm text-muted-foreground">{t("accounts.none")}</div>
        ) : (
          <ul className="space-y-2">
            {(accounts.data ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{a.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {t(`payment.${a.method}`)}{a.reference ? ` · ${a.reference}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={a.is_active ? "default" : "secondary"}>
                    {a.is_active ? t("departments.active") : t("departments.inactive")}
                  </Badge>
                  <Button size="sm" variant="outline" onClick={() => toggle(a.id, a.is_active)}>
                    {a.is_active ? t("departments.deactivate") : t("departments.activate")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
