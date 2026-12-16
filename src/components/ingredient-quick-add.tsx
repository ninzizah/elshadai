import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { RECIPE_UNITS } from "@/lib/units";

/**
 * Create a raw material without leaving the current screen.
 * Used from Recipes (add a missing ingredient inline) and from the Ingredients page.
 */
export function IngredientQuickAdd({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated?: (product: { id: string; name: string; unit: string; buying_price: number }) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: business } = useBusiness();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("kg");
  const [cost, setCost] = useState("");
  const [qty, setQty] = useState("");
  const [minStock, setMinStock] = useState("");
  const [saving, setSaving] = useState(false);

  function reset() {
    setName("");
    setUnit("kg");
    setCost("");
    setQty("");
    setMinStock("");
  }

  async function save() {
    if (!business || !name.trim()) {
      toast.error(t("ingredients.nameRequired"));
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from("products")
        .insert({
          business_id: business.id,
          name: name.trim(),
          unit,
          buying_price: Number(cost || 0),
          selling_price: 0,
          quantity: Number(qty || 0),
          min_stock_level: Number(minStock || 0),
          product_type: "ingredient",
          is_active: true,
        })
        .select("id, name, unit, buying_price")
        .single();
      if (error) {
        toast.error(error.message);
        return;
      }
      await qc.invalidateQueries();
      toast.success(t("ingredients.created"));
      onCreated?.({ ...data, buying_price: Number(data.buying_price) });
      reset();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("ingredients.newIngredient")}</DialogTitle>
          <DialogDescription>{t("ingredients.newHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>{t("ingredients.name")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("ingredients.namePlaceholder")} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{t("inventory.unit")}</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RECIPE_UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {t(`inventory.units.${u}`, { defaultValue: u })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t("ingredients.costPerUnit")}</Label>
              <Input type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{t("ingredients.inStock")}</Label>
              <Input type="number" step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div>
              <Label>{t("inventory.minStock")}</Label>
              <Input type="number" step="0.001" value={minStock} onChange={(e) => setMinStock(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} disabled={saving || !name.trim()}>
            {saving ? t("common.loading") : t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
