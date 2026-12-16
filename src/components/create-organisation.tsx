import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OrgTypePicker } from "@/components/org-type-picker";
import { BusinessTypePicker } from "@/components/business-type-picker";
import type { OrgType } from "@/lib/org-types";
import { ORG_CONFIG } from "@/lib/org-types";
import type { BusinessType } from "@/lib/business-types";

/**
 * Shown when a signed-in account has no organisation yet (e.g. sign-up was interrupted
 * before the organisation was saved). Uses the same insert as the sign-up form.
 */
export function CreateOrganisation() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [country, setCountry] = useState<"RW" | "BI">("RW");
  const [orgType, setOrgType] = useState<OrgType>("business");
  const [businessTypes, setBusinessTypes] = useState<BusinessType[]>(["retail_shop"]);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name || !ownerName) return;
    if (orgType === "business" && businessTypes.length === 0) {
      toast.error(t("businessTypes.required"));
      return;
    }
    setSaving(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) { navigate({ to: "/auth", search: { mode: undefined }, replace: true }); return; }
      const phone = (u.user.user_metadata as { phone?: string } | null)?.phone ?? u.user.email?.split("@")[0] ?? "";
      const { error } = await supabase.from("businesses").insert({
        owner_id: u.user.id,
        name,
        owner_name: ownerName,
        phone,
        country,
        currency: country === "RW" ? "RWF" : "BIF",
        business_types: orgType === "business" ? businessTypes : [orgType],
        org_type: orgType,
        onboarded: orgType !== "business",
      } as any);
      if (error) { toast.error(error.message); return; }
      await qc.invalidateQueries();
      if (orgType !== "business") navigate({ to: ORG_CONFIG[orgType].home as "/", replace: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("onboarding.createOrgHint")}</p>
      <div>
        <Label htmlFor="orgName">{t("auth.businessName")}</Label>
        <Input id="orgName" value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div>
        <Label htmlFor="orgOwner">{t("auth.ownerName")}</Label>
        <Input id="orgOwner" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
      </div>
      <div>
        <Label htmlFor="orgCountry">{t("auth.country")}</Label>
        <Select value={country} onValueChange={(v) => setCountry(v as "RW" | "BI")}>
          <SelectTrigger id="orgCountry"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="RW">{t("auth.rwanda")} (RWF)</SelectItem>
            <SelectItem value="BI">{t("auth.burundi")} (BIF)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <OrgTypePicker value={orgType} onChange={setOrgType} />
      {orgType === "business" && <BusinessTypePicker value={businessTypes} onChange={setBusinessTypes} />}
      <Button type="submit" className="w-full" disabled={saving}>
        {saving ? t("common.loading") : t("common.next")}
      </Button>
    </form>
  );
}
