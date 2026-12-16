import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";

/** Kinds of posted record that can be corrected. */
export type CorrectableKind =
  | "expense"
  | "student_fee"
  | "student_payment"
  | "school_purchase"
  | "school_purchase_payment"
  | "asset_payment"
  | "construction_purchase"
  | "construction_supplier_payment"
  | "construction_expense";

const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(name, args);

/**
 * Records a correction: the original stays, an opposite entry is written to the
 * accounting records, and the reason is kept in the history.
 */
export function CorrectButton({
  kind,
  id,
  onDone,
  size = "sm",
}: {
  kind: CorrectableKind;
  id: string;
  onDone?: () => void | Promise<unknown>;
  size?: "sm" | "icon";
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  const run = useMutation({
    mutationFn: async () => {
      if (!reason.trim()) throw new Error(t("corrections.reasonRequired"));
      const { error } = await rpc("void_transaction", { p_kind: kind, p_id: id, p_reason: reason.trim() });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      toast.success(t("corrections.done"));
      setOpen(false);
      setReason("");
      await qc.invalidateQueries();
      await onDone?.();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <Button variant="ghost" size={size} onClick={() => setOpen(true)} aria-label={t("corrections.correct")}>
        <Undo2 className="h-4 w-4" />
        {size === "sm" && <span className="ml-2">{t("corrections.correct")}</span>}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>{t("corrections.correct")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{t("corrections.explain")}</p>
            <div className="space-y-2">
              <Label htmlFor="correction-reason">{t("corrections.reason")}</Label>
              <Textarea
                id="correction-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("corrections.reasonPlaceholder")}
                rows={3}
              />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
              <Button onClick={() => run.mutate()} disabled={run.isPending}>
                {run.isPending ? t("common.loading") : t("corrections.confirm")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Shown in place of the correct button once a record has been corrected. */
export function CorrectedBadge({ reason }: { reason?: string | null }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge variant="secondary">{t("corrections.corrected")}</Badge>
      {reason && <span className="text-xs text-muted-foreground">{reason}</span>}
    </span>
  );
}
