import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBusiness } from "@/hooks/useBusiness";
import { LANG_LABELS, SUPPORTED_LANGS, type LangCode } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "@tanstack/react-router";
import { BusinessTypePicker } from "@/components/business-type-picker";
import { BUSINESS_TYPES, type BusinessType } from "@/lib/business-types";
import { orgTypeOf } from "@/lib/org-types";
import { useDepartments, useMe } from "@/hooks/useDepartments";
import { Badge } from "@/components/ui/badge";
import { Plus } from "lucide-react";
import { PaymentAccountsCard } from "@/components/payment-accounts-card";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Settings — Elshadai" }] }),
  component: Settings,
});

function Settings() {
  const { t, i18n } = useTranslation();
  const { data: business } = useBusiness();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const departments = useDepartments();
  const canManage = !me || me.isOwner || me.isManager;

  const [name, setName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [language, setLanguage] = useState<LangCode>("en");
  const [currency, setCurrency] = useState<"RWF" | "BIF">("RWF");
  const [types, setTypes] = useState<BusinessType[]>([]);
  const [deptName, setDeptName] = useState("");
  const [deptKind, setDeptKind] = useState<BusinessType>("retail_shop");
  const [savingDept, setSavingDept] = useState(false);

  useEffect(() => {
    if (!business) return;
    setName(business.name);
    setOwnerName(business.owner_name);
    setEmail(business.email ?? "");
    setLanguage(business.language as LangCode);
    setCurrency(business.currency as "RWF" | "BIF");
    setTypes(((business.business_types ?? []) as BusinessType[]));
  }, [business]);

  async function save() {
    const { error } = await supabase.from("businesses").update({
      name, owner_name: ownerName, email: email || null, language, currency,
      business_types: types.length > 0 ? types : ["retail_shop"],
    }).eq("id", business!.id);
    if (error) { toast.error(error.message); return; }
    await i18n.changeLanguage(language);
    toast.success(t("common.success"));
    qc.invalidateQueries();
  }

  async function addDepartment() {
    if (!deptName.trim()) { toast.error(t("departments.nameRequired")); return; }
    setSavingDept(true);
    const { error } = await supabase.from("departments").insert({
      business_id: business!.id,
      name: deptName.trim(),
      kind: deptKind,
    });
    setSavingDept(false);
    if (error) { toast.error(error.message); return; }
    setDeptName("");
    toast.success(t("departments.saved"));
    await qc.invalidateQueries({ queryKey: ["departments"] });
  }

  async function toggleDepartment(id: string, isActive: boolean) {
    const { error } = await supabase.from("departments").update({ is_active: !isActive }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries({ queryKey: ["departments"] });
  }

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", search: { mode: undefined }, replace: true });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">{t("settings.title")}</h1>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("settings.business")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div><Label>{t("auth.businessName")}</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label>{t("auth.ownerName")}</Label><Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} /></div>
          <div><Label>{t("auth.email")}</Label><Input value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{t("settings.language")}</Label>
              <Select value={language} onValueChange={(v) => setLanguage(v as LangCode)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SUPPORTED_LANGS.map((l) => <SelectItem key={l} value={l}>{LANG_LABELS[l]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t("settings.currency")}</Label>
              <Select value={currency} onValueChange={(v) => setCurrency(v as "RWF" | "BIF")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="RWF">RWF (Rwanda)</SelectItem>
                  <SelectItem value="BIF">BIF (Burundi)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="rounded-md border bg-muted/40 p-3">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("orgTypes.current")}</div>
            <div className="text-base font-semibold">{t(`orgTypes.${orgTypeOf(business)}`)}</div>
            <p className="text-xs text-muted-foreground">{t("orgTypes.fixed")}</p>
          </div>
          {orgTypeOf(business) === "business" && <BusinessTypePicker value={types} onChange={setTypes} />}
          <Button onClick={save}>{t("common.save")}</Button>
        </CardContent>
      </Card>

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("departments.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("departments.subtitle")}</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_170px_auto]">
              <Input
                aria-label={t("departments.name")}
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder={t("departments.name")}
                maxLength={60}
              />
              <Select value={deptKind} onValueChange={(v) => setDeptKind(v as BusinessType)}>
                <SelectTrigger aria-label={t("departments.kind")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BUSINESS_TYPES.map((bt) => <SelectItem key={bt} value={bt}>{t(`businessTypes.${bt}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button onClick={addDepartment} disabled={savingDept} className="gap-2">
                <Plus className="h-4 w-4" /> {t("departments.add")}
              </Button>
            </div>
            {(departments.data ?? []).length === 0 ? (
              <div className="text-sm text-muted-foreground">{t("departments.none")}</div>
            ) : (
              <ul className="space-y-2">
                {(departments.data ?? []).map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
                    <div>
                      <div className="font-medium">{d.name}</div>
                      <div className="text-xs text-muted-foreground">{t(`businessTypes.${d.kind}`)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={d.is_active ? "default" : "secondary"}>
                        {d.is_active ? t("departments.active") : t("departments.inactive")}
                      </Badge>
                      <Button size="sm" variant="outline" onClick={() => toggleDepartment(d.id, d.is_active)}>
                        {d.is_active ? t("departments.deactivate") : t("departments.activate")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {canManage && business && <PaymentAccountsCard businessId={business.id} />}

      <Card>
        <CardContent className="p-4">
          <Button variant="outline" onClick={signOut}>{t("settings.signOut")}</Button>
        </CardContent>
      </Card>
    </div>
  );
}