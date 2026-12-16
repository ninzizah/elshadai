import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Store } from "lucide-react";
import { BusinessTypePicker } from "@/components/business-type-picker";
import type { BusinessType } from "@/lib/business-types";
import { OrgTypePicker } from "@/components/org-type-picker";
import type { OrgType } from "@/lib/org-types";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({
    mode:
      search.mode === "signup"
        ? ("signup" as const)
        : search.mode === "signin"
          ? ("signin" as const)
          : undefined,
  }),
  head: () => ({ meta: [{ title: "Sign in — Elshadai" }] }),
  component: AuthPage,
});

// Phone is stored as contact info; login uses a real email address.

function AuthPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = Route.useSearch() as { mode?: string };
  const [mode, setMode] = useState<"signin" | "signup">(
    search?.mode === "signup" ? "signup" : "signin",
  );
  const [loading, setLoading] = useState(false);

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [country, setCountry] = useState<"RW" | "BI">("RW");
  const [businessTypes, setBusinessTypes] = useState<BusinessType[]>(["retail_shop"]);
  const [orgType, setOrgType] = useState<OrgType>("business");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/", replace: true });
    });
  }, [navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      if (mode === "signup") {
        if (!cleanEmail || !phone || !password || !businessName || !ownerName) {
          toast.error(t("common.error"));
          return;
        }
        if (orgType === "business" && businessTypes.length === 0) {
          toast.error(t("businessTypes.required"));
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { phone, full_name: ownerName },
          },
        });
        if (error) {
          toast.error(
            error.message.toLowerCase().includes("registered")
              ? t("auth.phoneTaken")
              : error.message,
          );
          return;
        }
        if (!data.session) {
          // Attempt sign in (email confirmation may be off)
          await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        }
        const currency = country === "RW" ? "RWF" : "BIF";
        const { error: bErr } = await supabase.from("businesses").insert({
          owner_id: (await supabase.auth.getUser()).data.user!.id,
          name: businessName,
          owner_name: ownerName,
          phone,
          email: cleanEmail,
          country,
          currency,
          business_types: orgType === "business" ? businessTypes : [orgType],
          org_type: orgType,
        } as any);
        if (bErr) {
          toast.error(bErr.message);
          return;
        }
        if (orgType === "business") navigate({ to: "/onboarding", replace: true });
        else {
          // The product-and-sale walkthrough is for shops; other organisations start at their home.
          await supabase
            .from("businesses")
            .update({ onboarded: true })
            .eq("owner_id", data.user?.id ?? "");
          navigate({
            to:
              orgType === "school"
                ? "/school"
                : orgType === "church"
                  ? "/church"
                  : orgType === "cooperative"
                    ? "/cooperative"
                    : "/construction",
            replace: true,
          });
        }
      } else {
        if (!cleanEmail || !password) {
          toast.error(t("common.error"));
          return;
        }
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          toast.error(t("auth.invalidCredentials"));
          return;
        }
        navigate({ to: "/", replace: true });
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="flex items-center justify-between p-4">
        <Link to="/" className="flex items-center gap-2">
          <Store className="h-5 w-5 text-primary" />
          <span className="font-semibold">{t("app.name")}</span>
        </Link>
        <LanguageSwitcher />
      </div>
      <div className="flex items-center justify-center px-4 py-8">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>{mode === "signin" ? t("auth.signIn") : t("auth.signUp")}</CardTitle>
            <CardDescription>{t("app.tagline")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label htmlFor="email">{t("auth.email")}</Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="you@example.com"
                />
              </div>
              {mode === "signup" && (
                <>
                  <div>
                    <Label htmlFor="businessName">{t("auth.businessName")}</Label>
                    <Input
                      id="businessName"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="ownerName">{t("auth.ownerName")}</Label>
                    <Input
                      id="ownerName"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="country">{t("auth.country")}</Label>
                    <Select value={country} onValueChange={(v) => setCountry(v as "RW" | "BI")}>
                      <SelectTrigger id="country">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="RW">{t("auth.rwanda")} (RWF)</SelectItem>
                        <SelectItem value="BI">{t("auth.burundi")} (BIF)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <OrgTypePicker value={orgType} onChange={setOrgType} />
                  {orgType === "business" && (
                    <BusinessTypePicker value={businessTypes} onChange={setBusinessTypes} />
                  )}
                </>
              )}
              <div>
                <Label htmlFor="phone">{t("auth.phone")}</Label>
                <Input
                  id="phone"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                  placeholder="+250 78..."
                />
              </div>
              <div>
                <Label htmlFor="password">{t("auth.password")}</Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading
                  ? t("common.loading")
                  : mode === "signin"
                    ? t("auth.signIn")
                    : t("auth.signUp")}
              </Button>
              <div className="text-center text-sm text-muted-foreground">
                {mode === "signin" ? (
                  <button
                    type="button"
                    onClick={() => setMode("signup")}
                    className="hover:text-primary"
                  >
                    {t("auth.noAccount")}{" "}
                    <span className="font-medium text-primary">{t("auth.signUp")}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMode("signin")}
                    className="hover:text-primary"
                  >
                    {t("auth.haveAccount")}{" "}
                    <span className="font-medium text-primary">{t("auth.signIn")}</span>
                  </button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
