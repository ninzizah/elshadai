import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useNavigate } from "@tanstack/react-router";

type Product = {
  id?: string;
  name?: string;
  category_id?: string | null;
  photo_url?: string | null;
  unit?: string;
  buying_price?: number;
  selling_price?: number;
  quantity?: number;
  min_stock_level?: number;
  product_type?: ProductType;
};

export type ProductType = "resale" | "ingredient" | "produced";
export const PRODUCT_TYPES: ProductType[] = ["resale", "ingredient", "produced"];

const UNITS = ["piece", "kg", "g", "liter", "ml", "bottle", "carton", "pack", "bag"];

export function ProductForm({ initial, onDone }: { initial?: Product; onDone?: () => void }) {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState(initial?.name ?? "");
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");
  const [unit, setUnit] = useState(initial?.unit ?? "piece");
  const [buying, setBuying] = useState(String(initial?.buying_price ?? ""));
  const [selling, setSelling] = useState(
    initial && Number(initial.selling_price ?? 0) === 0 ? "" : String(initial?.selling_price ?? ""),
  );
  const [productType, setProductType] = useState<ProductType>(initial?.product_type ?? "resale");
  const [qty, setQty] = useState(String(initial?.quantity ?? ""));
  const [minStock, setMinStock] = useState(String(initial?.min_stock_level ?? ""));
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(initial?.photo_url ?? null);
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);

  const cats = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data } = await supabase.from("categories").select("*").order("name");
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function ensureCategory(): Promise<string | null> {
    if (!newCategory.trim()) return categoryId || null;
    const { data, error } = await supabase.from("categories").insert({
      business_id: business!.id, name: newCategory.trim(),
    }).select("id").single();
    if (error) { toast.error(error.message); return null; }
    qc.invalidateQueries({ queryKey: ["categories"] });
    return data.id;
  }

  async function uploadPhoto(): Promise<string | null> {
    if (!photo || !business) return photoUrl;
    const ext = photo.name.split(".").pop();
    const path = `${business.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("product-photos").upload(path, photo);
    if (error) { toast.error(error.message); return null; }
    return path;
  }

  async function save() {
    const needsSelling = productType === "resale";
    if (!name || !buying || (needsSelling && !selling)) { toast.error(t("common.error")); return; }
    setSaving(true);
    try {
      const catId = await ensureCategory();
      let pUrl = photoUrl;
      if (photo) pUrl = await uploadPhoto();

      const payload = {
        business_id: business!.id,
        name: name.trim(),
        category_id: catId,
        unit,
        buying_price: Number(buying),
        selling_price: needsSelling ? Number(selling) : Number(selling || 0),
        product_type: productType,
        quantity: Number(qty || 0),
        min_stock_level: Number(minStock || 0),
        photo_url: pUrl,
      };

      if (initial?.id) {
        const { error } = await supabase.from("products").update(payload).eq("id", initial.id);
        if (error) { toast.error(error.message); return; }
      } else {
        const { data, error } = await supabase.from("products").insert(payload).select("id").single();
        if (error) { toast.error(error.message); return; }
      }
      qc.invalidateQueries();
      toast.success(t("common.success"));
      if (onDone) onDone();
      else navigate({ to: "/inventory" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div><Label>{t("inventory.name")}</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>{t("inventory.category")}</Label>
          <Select value={categoryId || undefined} onValueChange={setCategoryId}>
            <SelectTrigger><SelectValue placeholder={t("inventory.noCategory")} /></SelectTrigger>
            <SelectContent>
              {(cats.data ?? []).map((c: any) => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input className="mt-2" placeholder="+ New category" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} />
        </div>
        <div>
          <Label>{t("inventory.unit")}</Label>
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {UNITS.map((u) => <SelectItem key={u} value={u}>{t(`inventory.units.${u}`)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div>
        <Label>{t("inventory.productType")}</Label>
        <Select value={productType} onValueChange={(v) => setProductType(v as ProductType)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {PRODUCT_TYPES.map((pt) => (
              <SelectItem key={pt} value={pt}>{t(`inventory.productTypes.${pt}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="mt-1 text-xs text-muted-foreground">{t(`inventory.productTypeHints.${productType}`)}</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>{productType === "resale" ? t("inventory.buyingPrice") : t("inventory.purchaseCost")}</Label>
          <Input type="number" step="0.01" value={buying} onChange={(e) => setBuying(e.target.value)} />
        </div>
        {productType === "resale" ? (
          <div><Label>{t("inventory.sellingPrice")}</Label><Input type="number" step="0.01" value={selling} onChange={(e) => setSelling(e.target.value)} /></div>
        ) : (
          <div>
            <Label>{t("inventory.sellingPrice")}</Label>
            <Input type="number" step="0.01" value={selling} onChange={(e) => setSelling(e.target.value)} placeholder={t("inventory.notApplicable")} />
            <p className="mt-1 text-xs text-muted-foreground">{t("inventory.sellingPriceOptional")}</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div><Label>{t("common.quantity")}</Label><Input type="number" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div><Label>{t("inventory.minStock")}</Label><Input type="number" step="0.01" value={minStock} onChange={(e) => setMinStock(e.target.value)} /></div>
      </div>

      <div>
        <Label>{t("inventory.photo")}</Label>
        <Input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      </div>

      <Button onClick={save} disabled={saving} className="w-full">{saving ? t("common.loading") : t("common.save")}</Button>
    </div>
  );
}