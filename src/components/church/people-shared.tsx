import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const db = supabase as any;

export type Person = {
  id: string;
  person_number: string;
  full_name: string;
  phone: string | null;
  address: string | null;
  created_at: string;
};

export type DupCandidate = {
  person_id: string;
  person_number: string;
  full_name: string;
  phone: string | null;
  match_reason: string;
};

export function useChurchRoles() {
  const q = useQuery({
    queryKey: ["my-church-roles"],
    queryFn: async () => {
      const { data, error } = await db.rpc("my_church_roles");
      if (error) throw error;
      return (data ?? []) as string[];
    },
  });
  const roles = q.data ?? [];
  return {
    ...q,
    roles,
    isPastor: roles.includes("pastor"),
    canEdit: roles.includes("pastor") || roles.includes("secretary"),
  };
}

export function NoAccess() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-3xl">
      <p className="rounded-lg border p-6 text-center text-muted-foreground">{t("church.people.noAccess")}</p>
    </div>
  );
}

/** Shown when a name/phone match exists; the user decides — nothing merges automatically. */
export function DupDialog({
  candidates,
  onUse,
  onNew,
  onCancel,
}: {
  candidates: DupCandidate[];
  onUse: (personId: string) => void;
  onNew: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("church.people.dupTitle")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{t("church.people.dupBody")}</p>
        <ul className="divide-y rounded-lg border">
          {candidates.map((c) => (
            <li key={c.person_id} className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <div className="break-words font-medium">{c.full_name}</div>
                <div className="text-sm text-muted-foreground">
                  {c.person_number}
                  {c.phone ? ` · ${c.phone}` : ""}
                </div>
              </div>
              <Button variant="outline" onClick={() => onUse(c.person_id)}>
                {t("church.people.useExisting")}
              </Button>
            </li>
          ))}
        </ul>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onCancel}>{t("common.cancel")}</Button>
          <Button onClick={onNew}>{t("church.people.createNew")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Runs the duplicate check, then either shows the dialog or proceeds. */
export async function checkDuplicates(fullName: string, phone: string | null): Promise<DupCandidate[]> {
  const { data, error } = await db.rpc("church_find_duplicates", { p_full_name: fullName, p_phone: phone });
  if (error) throw error;
  return (data ?? []) as DupCandidate[];
}
