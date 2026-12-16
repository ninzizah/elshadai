import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ProductForm } from "@/components/product-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChevronLeft } from "lucide-react";

export const Route = createFileRoute("/_authenticated/inventory_/new")({
  head: () => ({ meta: [{ title: "Add product — Elshadai" }] }),
  component: NewProduct,
});

function NewProduct() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Link to="/inventory" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> {t("common.back")}
      </Link>
      <Card>
        <CardHeader><CardTitle>{t("inventory.addProduct")}</CardTitle></CardHeader>
        <CardContent><ProductForm /></CardContent>
      </Card>
    </div>
  );
}