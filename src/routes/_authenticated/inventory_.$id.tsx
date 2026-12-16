import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ProductForm } from "@/components/product-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ChevronLeft, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/inventory_/$id")({
  component: EditProduct,
});

function EditProduct() {
  const { id } = Route.useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const product = useQuery({
    queryKey: ["product", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("*").eq("id", id).single();
      if (error) throw error;
      return data;
    },
  });

  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState<"damaged" | "expired" | "stolen" | "recount" | "other">("damaged");
  const [note, setNote] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);

  async function adjust() {
    const n = Number(delta);
    if (!n) return;
    const { error } = await supabase.rpc("adjust_stock", {
      p_product_id: id, p_delta: n, p_reason: reason, p_note: note || undefined,
    });
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.success"));
    setDialogOpen(false);
    setDelta(""); setNote("");
    qc.invalidateQueries();
  }

  async function del() {
    if (!confirm("Delete this product?")) return;
    const { error } = await supabase.from("products").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.success"));
    navigate({ to: "/inventory" });
  }

  if (product.isLoading) return <div className="text-sm text-muted-foreground">{t("common.loading")}</div>;
  if (!product.data) return <div className="text-sm">{t("common.empty")}</div>;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Link to="/inventory" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> {t("common.back")}
      </Link>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>{t("common.edit")}</CardTitle>
          <div className="flex gap-2">
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">{t("inventory.adjustStock")}</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader><DialogTitle>{t("inventory.adjustStock")}</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  <div><Label>{t("inventory.adjustDelta")}</Label><Input type="number" value={delta} onChange={(e) => setDelta(e.target.value)} /></div>
                  <div>
                    <Label>{t("inventory.reason")}</Label>
                    <Select value={reason} onValueChange={(v) => setReason(v as any)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(["damaged","expired","stolen","recount","other"] as const).map((r) => (
                          <SelectItem key={r} value={r}>{t(`inventory.reasons.${r}`)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div><Label>{t("common.note")}</Label><Input value={note} onChange={(e) => setNote(e.target.value)} /></div>
                  <Button onClick={adjust} className="w-full">{t("common.confirm")}</Button>
                </div>
              </DialogContent>
            </Dialog>
            <Button variant="ghost" size="icon" onClick={del}><Trash2 className="h-4 w-4 text-destructive" /></Button>
          </div>
        </CardHeader>
        <CardContent>
          <ProductForm initial={product.data} />
        </CardContent>
      </Card>
    </div>
  );
}