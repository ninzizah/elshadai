import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Search, Pencil, PackagePlus, Power } from "lucide-react";
import { useMemo, useState } from "react";
import { useBusiness } from "@/hooks/useBusiness";
import { formatCurrency, formatNumber, marginPct } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { ProductForm } from "@/components/product-form";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/inventory")({
  head: () => ({
    meta: [
      { title: "Inventory — Elshadai" },
      { name: "description", content: "See every product, ingredient and produced item with stock levels, costs and prices in one clear table." },
      { property: "og:title", content: "Inventory — Elshadai" },
      { property: "og:description", content: "Track stock levels, costs and prices for every item your business holds." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InventoryList,
});

type StockFilter = "all" | "in" | "low" | "out";
type StatusFilter = "active" | "inactive" | "all";
type TypeFilter = "all" | "resale" | "ingredient" | "produced";

function stockState(p: any) {
  const qty = Number(p.quantity);
  const min = Number(p.min_stock_level);
  if (qty <= 0) return "out" as const;
  if (min > 0 && qty <= min) return "low" as const;
  return "in" as const;
}

function InventoryList() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [stock, setStock] = useState<StockFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [ptype, setPtype] = useState<TypeFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [addOpen, setAddOpen] = useState(false);
  const [detail, setDetail] = useState<any | null>(null);
  const [restockId, setRestockId] = useState<string | null>(null);
  const [restockDelta, setRestockDelta] = useState("");

  const cats = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data } = await supabase.from("categories").select("*").order("name");
      return data ?? [];
    },
  });
  const products = useQuery({
    queryKey: ["products", "list"],
    queryFn: async () => {
      const { data } = await supabase.from("products").select("*, category:categories(name)").order("name");
      return data ?? [];
    },
  });

  const filtered = useMemo(() => {
    return (products.data ?? []).filter((p: any) => {
      if (status === "active" && p.is_active === false) return false;
      if (status === "inactive" && p.is_active !== false) return false;
      if (q && !p.name.toLowerCase().includes(q.toLowerCase())) return false;
      if (cat !== "all" && p.category_id !== cat) return false;
      if (ptype !== "all" && (p.product_type ?? "resale") !== ptype) return false;
      const st = stockState(p);
      if (stock !== "all" && st !== stock) return false;
      return true;
    });
  }, [products.data, q, cat, stock, status, ptype]);

  const summary = useMemo(() => {
    const list = (products.data ?? []).filter((p: any) => p.is_active !== false);
    let value = 0, low = 0, out = 0;
    for (const p of list) {
      value += Number(p.quantity) * Number(p.buying_price);
      const st = stockState(p);
      if (st === "low") low++;
      if (st === "out") out++;
    }
    return { count: list.length, value, low, out };
  }, [products.data]);

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  async function toggleActive(p: any) {
    const { error } = await supabase.from("products").update({ is_active: !p.is_active }).eq("id", p.id);
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.success"));
    setDetail((d: any) => (d && d.id === p.id ? { ...d, is_active: !p.is_active } : d));
    qc.invalidateQueries({ queryKey: ["products", "list"] });
  }

  async function submitRestock() {
    const n = Number(restockDelta);
    if (!n || !restockId) return;
    const { error } = await supabase.rpc("adjust_stock", {
      p_product_id: restockId, p_delta: n, p_reason: "recount", p_note: "Restock",
    });
    if (error) { toast.error(error.message); return; }
    toast.success(t("common.success"));
    setRestockId(null); setRestockDelta("");
    setDetail(null);
    qc.invalidateQueries({ queryKey: ["products", "list"] });
  }

  function StockBadge({ p }: { p: any }) {
    const st = stockState(p);
    if (st === "out") return <Badge variant="destructive">{t("inventory.outOfStock")}</Badge>;
    if (st === "low") return <Badge variant="secondary">{t("inventory.low")}</Badge>;
    return <Badge variant="outline">{t("inventory.inStock")}</Badge>;
  }

  function RowActions({ p }: { p: any }) {
    return (
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="icon" title={t("inventory.restock")}
          onClick={(e) => { e.stopPropagation(); setRestockId(p.id); setRestockDelta(""); }}>
          <PackagePlus className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" asChild title={t("common.edit")}>
          <Link to="/inventory/$id" params={{ id: p.id }} onClick={(e) => e.stopPropagation()}>
            <Pencil className="h-4 w-4" />
          </Link>
        </Button>
        <Button variant="ghost" size="icon"
          title={p.is_active === false ? t("inventory.activate") : t("inventory.deactivate")}
          onClick={(e) => { e.stopPropagation(); toggleActive(p); }}>
          <Power className={"h-4 w-4 " + (p.is_active === false ? "text-muted-foreground" : "text-primary")} />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("inventory.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("inventory.subtitle")}</p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button size="lg"><Plus className="mr-1 h-4 w-4" />{t("inventory.addProduct")}</Button>
          </DialogTrigger>
          <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{t("inventory.addProduct")}</DialogTitle></DialogHeader>
            <ProductForm onDone={() => { setAddOpen(false); qc.invalidateQueries({ queryKey: ["products", "list"] }); }} />
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: t("inventory.totalItems"), value: formatNumber(summary.count) },
          { label: t("inventory.stockValue"), value: formatCurrency(summary.value, currency) },
          { label: t("inventory.lowStock"), value: formatNumber(summary.low) },
          { label: t("inventory.outOfStockFilter"), value: formatNumber(summary.out) },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="p-5">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">{s.label}</div>
              <div className="mt-2 text-xl font-semibold">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input placeholder={t("common.search")} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="h-11 pl-9" />
        </div>
        <Select value={cat} onValueChange={(v) => { setCat(v); setPage(1); }}>
          <SelectTrigger className="h-11"><SelectValue placeholder={t("inventory.category")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("common.all")}</SelectItem>
            {(cats.data ?? []).map((c: any) => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={stock} onValueChange={(v) => { setStock(v as StockFilter); setPage(1); }}>
          <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("inventory.allProducts")}</SelectItem>
            <SelectItem value="in">{t("inventory.inStock")}</SelectItem>
            <SelectItem value="low">{t("inventory.lowStock")}</SelectItem>
            <SelectItem value="out">{t("inventory.outOfStockFilter")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={ptype} onValueChange={(v) => { setPtype(v as TypeFilter); setPage(1); }}>
          <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("inventory.allTypes")}</SelectItem>
            <SelectItem value="resale">{t("inventory.productTypes.resale")}</SelectItem>
            <SelectItem value="ingredient">{t("inventory.productTypes.ingredient")}</SelectItem>
            <SelectItem value="produced">{t("inventory.productTypes.produced")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => { setStatus(v as StatusFilter); setPage(1); }}>
          <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="active">{t("inventory.active")}</SelectItem>
            <SelectItem value="inactive">{t("inventory.inactive")}</SelectItem>
            <SelectItem value="all">{t("common.all")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(Number(v)); setPage(1); }}>
          <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            {[25, 50, 100, 250].map((n) => <SelectItem key={n} value={String(n)}>{n} {t("inventory.productsPerPage")}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="text-sm text-muted-foreground">{t("inventory.showing", { count: paged.length, total })}</div>

      {paged.length === 0 ? (
        <Card><CardContent className="p-10 text-center text-sm text-muted-foreground">{t("inventory.empty")}</CardContent></Card>
      ) : (
        <>
          {/* Table on larger screens */}
          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[220px] py-4">{t("inventory.name")}</TableHead>
                    <TableHead className="min-w-[140px]">{t("inventory.category")}</TableHead>
                    <TableHead className="min-w-[120px]">{t("inventory.productType")}</TableHead>
                    <TableHead className="min-w-[130px] text-right">{t("inventory.stock")}</TableHead>
                    <TableHead className="min-w-[130px] text-right">{t("inventory.purchaseCost")}</TableHead>
                    <TableHead className="min-w-[130px] text-right">{t("inventory.sellingPrice")}</TableHead>
                    <TableHead className="min-w-[130px]">{t("inventory.status")}</TableHead>
                    <TableHead className="min-w-[130px] text-right">{t("common.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.map((p: any) => {
                    const pType = (p.product_type ?? "resale") as "resale" | "ingredient" | "produced";
                    const sellable = pType === "resale" && Number(p.selling_price) > 0;
                    return (
                      <TableRow key={p.id} onClick={() => setDetail(p)}
                        className={"cursor-pointer " + (p.is_active === false ? "opacity-60" : "")}>
                        <TableCell className="py-4 align-top">
                          <div className="font-medium leading-snug break-words whitespace-normal">{p.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {t(`inventory.units.${p.unit}`, { defaultValue: p.unit })}
                          </div>
                        </TableCell>
                        <TableCell className="align-top whitespace-normal break-words text-sm text-muted-foreground">
                          {p.category?.name ?? t("inventory.noCategory")}
                        </TableCell>
                        <TableCell className="align-top text-sm">{t(`inventory.productTypes.${pType}`)}</TableCell>
                        <TableCell className="align-top text-right font-medium">
                          {formatNumber(Number(p.quantity), 2)} {p.unit}
                        </TableCell>
                        <TableCell className="align-top text-right">{formatCurrency(Number(p.buying_price), currency)}</TableCell>
                        <TableCell className="align-top text-right">
                          {sellable ? formatCurrency(Number(p.selling_price), currency) : "—"}
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex flex-wrap gap-1">
                            <StockBadge p={p} />
                            {p.is_active === false && <Badge variant="outline">{t("inventory.inactive")}</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="align-top"><RowActions p={p} /></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>

          {/* Roomy stacked list on phones */}
          <div className="grid gap-3 md:hidden">
            {paged.map((p: any) => {
              const pType = (p.product_type ?? "resale") as "resale" | "ingredient" | "produced";
              const sellable = pType === "resale" && Number(p.selling_price) > 0;
              return (
                <Card key={p.id} className={p.is_active === false ? "opacity-60" : ""} onClick={() => setDetail(p)}>
                  <CardContent className="space-y-3 p-5">
                    <div className="font-medium leading-snug break-words">{p.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {p.category?.name ?? t("inventory.noCategory")} · {t(`inventory.productTypes.${pType}`)}
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <div className="text-xs text-muted-foreground">{t("inventory.stock")}</div>
                        <div className="font-medium">{formatNumber(Number(p.quantity), 2)} {p.unit}</div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">{sellable ? t("inventory.sellingPrice") : t("inventory.purchaseCost")}</div>
                        <div className="font-medium">
                          {formatCurrency(Number(sellable ? p.selling_price : p.buying_price), currency)}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        <StockBadge p={p} />
                        {p.is_active === false && <Badge variant="outline">{t("inventory.inactive")}</Badge>}
                      </div>
                      <RowActions p={p} />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <Button variant="outline" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>{t("common.previous")}</Button>
          <div className="text-sm text-muted-foreground">{currentPage} / {pageCount}</div>
          <Button variant="outline" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>{t("common.next")}</Button>
        </div>
      )}

      <Sheet open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {detail && (
            <>
              <SheetHeader>
                <SheetTitle className="break-words text-left">{detail.name}</SheetTitle>
              </SheetHeader>
              <div className="mt-6 space-y-5">
                <div className="flex flex-wrap gap-2">
                  <StockBadge p={detail} />
                  <Badge variant="outline">{t(`inventory.productTypes.${detail.product_type ?? "resale"}`)}</Badge>
                  {detail.is_active === false && <Badge variant="outline">{t("inventory.inactive")}</Badge>}
                </div>
                <dl className="grid grid-cols-2 gap-4 text-sm">
                  {[
                    [t("inventory.category"), detail.category?.name ?? t("inventory.noCategory")],
                    [t("inventory.unit"), t(`inventory.units.${detail.unit}`, { defaultValue: detail.unit })],
                    [t("inventory.stock"), `${formatNumber(Number(detail.quantity), 2)} ${detail.unit}`],
                    [t("inventory.minStock"), formatNumber(Number(detail.min_stock_level), 2)],
                    [t("inventory.purchaseCost"), formatCurrency(Number(detail.buying_price), currency)],
                    [t("inventory.sellingPrice"), Number(detail.selling_price) > 0 ? formatCurrency(Number(detail.selling_price), currency) : "—"],
                    [t("inventory.stockValue"), formatCurrency(Number(detail.quantity) * Number(detail.buying_price), currency)],
                    [t("common.margin"), Number(detail.selling_price) > 0
                      ? `${marginPct(Number(detail.selling_price) - Number(detail.buying_price), Number(detail.selling_price)).toFixed(0)}%`
                      : "—"],
                  ].map(([k, v]) => (
                    <div key={String(k)}>
                      <dt className="text-xs text-muted-foreground">{k}</dt>
                      <dd className="mt-1 font-medium break-words">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="grid gap-2">
                  <Button onClick={() => { setRestockId(detail.id); setRestockDelta(""); }}>
                    <PackagePlus className="mr-1 h-4 w-4" />{t("inventory.restock")}
                  </Button>
                  <Button variant="outline" asChild>
                    <Link to="/inventory/$id" params={{ id: detail.id }}>
                      <Pencil className="mr-1 h-4 w-4" />{t("common.edit")}
                    </Link>
                  </Button>
                  <Button variant="outline" onClick={() => toggleActive(detail)}>
                    <Power className="mr-1 h-4 w-4" />
                    {detail.is_active === false ? t("inventory.activate") : t("inventory.deactivate")}
                  </Button>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={!!restockId} onOpenChange={(o) => !o && setRestockId(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("inventory.restock")}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>{t("inventory.restockHint")}</Label>
              <Input className="mt-2 h-11" type="number" step="0.01" value={restockDelta}
                onChange={(e) => setRestockDelta(e.target.value)} placeholder="50" />
            </div>
            <Button className="w-full" size="lg" onClick={submitRestock}>{t("common.confirm")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
