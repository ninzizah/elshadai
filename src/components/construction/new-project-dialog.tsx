import { useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useBusiness } from "@/hooks/useBusiness";
import { DEFAULT_STAGES, type ProjectStatus } from "@/hooks/useConstruction";

const STATUSES: ProjectStatus[] = ["planning", "active", "on_hold", "completed"];

/** Create a project; it starts with the eight normal building stages. */
export function NewProjectDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    beneficiary: "",
    location: "",
    project_type: "",
    start_date: "",
    expected_end_date: "",
    budget: "",
    responsible_name: "",
    description: "",
    status: "planning" as ProjectStatus,
  });

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    if (!form.name.trim()) {
      toast.error(t("construction.form.nameRequired"));
      return;
    }
    if (!business) return;
    setSaving(true);
    const { data, error } = await supabase
      .from("construction_projects")
      .insert({
        business_id: business.id,
        name: form.name.trim(),
        beneficiary: form.beneficiary || null,
        location: form.location || null,
        project_type: form.project_type || null,
        start_date: form.start_date || null,
        expected_end_date: form.expected_end_date || null,
        budget: Number(form.budget || 0),
        responsible_name: form.responsible_name || null,
        description: form.description || null,
        status: form.status,
      })
      .select("id")
      .single();

    if (error || !data) {
      setSaving(false);
      toast.error(error?.message ?? "");
      return;
    }

    const { error: stageError } = await supabase.from("construction_stages").insert(
      DEFAULT_STAGES.map((key, i) => ({
        business_id: business.id,
        project_id: data.id,
        name: t(`construction.stages.${key}`),
        sort_order: i,
      })),
    );
    setSaving(false);
    if (stageError) {
      toast.error(stageError.message);
      return;
    }
    toast.success(t("construction.form.saved"));
    setForm({
      name: "",
      beneficiary: "",
      location: "",
      project_type: "",
      start_date: "",
      expected_end_date: "",
      budget: "",
      responsible_name: "",
      description: "",
      status: "planning",
    });
    await onSaved();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("construction.newProject")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <Field label={t("construction.form.name")}>
            <Input value={form.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("construction.form.beneficiary")}>
              <Input value={form.beneficiary} onChange={(e) => set("beneficiary", e.target.value)} />
            </Field>
            <Field label={t("construction.form.location")}>
              <Input value={form.location} onChange={(e) => set("location", e.target.value)} />
            </Field>
            <Field label={t("construction.form.type")}>
              <Input value={form.project_type} onChange={(e) => set("project_type", e.target.value)} />
            </Field>
            <Field label={t("construction.form.responsible")}>
              <Input value={form.responsible_name} onChange={(e) => set("responsible_name", e.target.value)} />
            </Field>
            <Field label={t("construction.form.startDate")}>
              <Input type="date" value={form.start_date} onChange={(e) => set("start_date", e.target.value)} />
            </Field>
            <Field label={t("construction.form.endDate")}>
              <Input type="date" value={form.expected_end_date} onChange={(e) => set("expected_end_date", e.target.value)} />
            </Field>
            <Field label={t("construction.form.budget")}>
              <Input inputMode="decimal" value={form.budget} onChange={(e) => set("budget", e.target.value)} />
            </Field>
            <Field label={t("construction.form.status")}>
              <Select value={form.status} onValueChange={(v) => set("status", v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(`construction.status.${s}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label={t("construction.form.description")}>
            <Textarea value={form.description} onChange={(e) => set("description", e.target.value)} rows={3} />
          </Field>
        </div>
        <DialogFooter>
          <Button onClick={save} disabled={saving} className="w-full sm:w-auto">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("construction.form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  // Wrapping label so tapping the text focuses the field.
  return (
    <label className="block space-y-2">
      <Label asChild><span>{label}</span></Label>
      {children}
    </label>
  );
}
