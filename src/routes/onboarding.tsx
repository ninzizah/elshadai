import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LanguageSwitcher } from "@/components/language-switcher";
import { toast } from "sonner";
import { useBusiness } from "@/hooks/useBusiness";
import { useQueryClient } from "@tanstack/react-query";
import { CreateOrganisation } from "@/components/create-organisation";

export const Route = createFileRoute("/onboarding")({
  component: Onboarding,
});

function Onboarding() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: business, isLoading: businessLoading } = useBusiness();
  const needsOrg = !businessLoading && !business;
  const [step, setStep] = useState(1);
  const [productName, setProductName] = useState("");
  const [buying, setBuying] = useState("");
  const [selling, setSelling] = useState("");
  const [qty, setQty] = useState("");
  const [productId, setProductId] = useState<string | null>(null);
  const [saleQty, setSaleQty] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) navigate({ to: "/auth", search: { mode: undefined }, replace: true });
    });
  }, [navigate]);

  async function finish() {
    await supabase.from("businesses").update({ onboarded: true }).eq("id", business!.id);
    qc.invalidateQueries();
    navigate({ to: "/dashboard", replace: true });
  }

  async function saveProduct() {
    if (!productName || !buying || !selling) return;
    const { data, error } = await supabase.from("products").insert({
      business_id: business!.id,
      name: productName,
      buying_price: Number(buying),
      selling_price: Number(selling),
      quantity: Number(qty || 0),
      min_stock_level: 0,
    }).select("id").single();
    if (error) { toast.error(error.message); return; }
    setProductId(data.id);
    setStep(3);
  }

  async function recordSale() {
    if (!productId || !saleQty) return;
    const { data: p } = await supabase.from("products").select("selling_price").eq("id", productId).single();
    const { error } = await supabase.rpc("record_sale", {
      p_items: [{ product_id: productId, quantity: Number(saleQty), unit_price: Number(p!.selling_price) }],
    });
    if (error) { toast.error(error.message); return; }
    toast.success(t("sales.saleRecorded"));
    finish();
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="flex items-center justify-between p-4">
        <div className="font-semibold">{t("onboarding.title")}</div>
        <LanguageSwitcher />
      </div>
      <div className="flex justify-center px-4 py-8">
        <Card className="w-full max-w-lg">
          {needsOrg ? (
            <>
              <CardHeader><CardTitle>{t("onboarding.createOrgTitle")}</CardTitle></CardHeader>
              <CardContent><CreateOrganisation /></CardContent>
            </>
          ) : (
          <>
          <CardHeader>
            <CardTitle>
              {step === 1 && t("onboarding.stepLanguage")}
              {step === 2 && t("onboarding.stepProduct")}
              {step === 3 && t("onboarding.stepSale")}
            </CardTitle>
            <CardDescription>Step {step} of 3</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 1 && (
              <>
                <p className="text-sm text-muted-foreground">Pick a language above. You can change it anytime in settings.</p>
                <Button className="w-full" onClick={() => setStep(2)}>{t("common.next")}</Button>
              </>
            )}
            {step === 2 && (
              <>
                <p className="text-sm text-muted-foreground">{t("onboarding.productHint")}</p>
                <div><Label>{t("inventory.name")}</Label><Input value={productName} onChange={(e) => setProductName(e.target.value)} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>{t("inventory.buyingPrice")}</Label><Input type="number" value={buying} onChange={(e) => setBuying(e.target.value)} /></div>
                  <div><Label>{t("inventory.sellingPrice")}</Label><Input type="number" value={selling} onChange={(e) => setSelling(e.target.value)} /></div>
                </div>
                <div><Label>{t("common.quantity")}</Label><Input type="number" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => setStep(3)}>{t("common.skip")}</Button>
                  <Button className="flex-1" onClick={saveProduct}>{t("common.next")}</Button>
                </div>
              </>
            )}
            {step === 3 && (
              <>
                <p className="text-sm text-muted-foreground">{t("onboarding.saleHint")}</p>
                {productId ? (
                  <>
                    <div><Label>{t("common.quantity")}</Label><Input type="number" value={saleQty} onChange={(e) => setSaleQty(e.target.value)} /></div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1" onClick={finish}>{t("common.skip")}</Button>
                      <Button className="flex-1" onClick={recordSale}>{t("common.finish")}</Button>
                    </div>
                  </>
                ) : (
                  <Button className="w-full" onClick={finish}>{t("common.finish")}</Button>
                )}
              </>
            )}
          </CardContent>
          </>
          )}
        </Card>
      </div>
    </div>
  );
}