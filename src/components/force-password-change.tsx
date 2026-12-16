import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

/** Staff created with a temporary password must set their own on first sign-in. */
export function ForcePasswordChange() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(({ data }) => {
      if (cancelled) return;
      if (data.user?.user_metadata?.["must_change_password"] === true) setOpen(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    if (password.length < 6) {
      toast.error(t("auth.passwordTooShort"));
      return;
    }
    if (password !== confirm) {
      toast.error(t("auth.passwordMismatch"));
      return;
    }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({
      password,
      data: { must_change_password: false },
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(t("auth.passwordChanged"));
    setOpen(false);
  }

  return (
    <Dialog open={open}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t("auth.setNewPassword")}</DialogTitle>
          <DialogDescription>{t("auth.tempPasswordHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="fp-new">{t("auth.newPassword")}</Label>
            <Input id="fp-new" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} />
          </div>
          <div>
            <Label htmlFor="fp-confirm">{t("auth.confirmPassword")}</Label>
            <Input id="fp-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={6} />
          </div>
          <Button className="w-full" onClick={save} disabled={saving}>
            {saving ? t("common.loading") : t("common.save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
