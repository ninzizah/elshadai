import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/hooks/useBusiness";
import { useMe, useActiveDepartments } from "@/hooks/useDepartments";
import { useActivePaymentAccounts } from "@/hooks/usePaymentAccounts";
import { formatCurrency, formatNumber } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";
import { Loader2, Plus, RefreshCw, Trash2, Boxes } from "lucide-react";

export const Route = createFileRoute("/_authenticated/assets")({
  head: () => ({
    meta: [
      { title: "Business assets — Elshadai" },
      { name: "description", content: "Record ovens, fridges, tables, plates, vehicles and other things your business owns, with their value over time." },
      { property: "og:title", content: "Business assets — Elshadai" },
      { property: "og:description", content: "Know what your business owns and what it is still worth." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Assets,
});

type AssetRow = {
  id: string;
  name: string;
  category: string;
  quantity: number;
  acquisition_date: string;
  acquisition_cost: number;
  useful_life_years: number | null;
  salvage_value: number;
  already_owned: boolean;
  department_id: string | null;
  payment_account_id: string | null;
  supplier_name: string | null;
  paid_at_purchase: number | null;
  amount_paid: number;
  status: string;
  disposed_on: string | null;
  disposal_amount: number;
  disposal_note: string | null;
  note: string | null;
};

const CATEGORIES = ["equipment", "furniture", "utensils", "vehicle", "electronics", "building", "other"] as const;

const DEFAULT_LIFE: Record<string, number | null> = {
  equipment: 5,
  furniture: 5,
  utensils: null,
  vehicle: 8,
  electronics: 3,
  building: 20,
  other: null,
};

function monthsBetween(from: string, to: Date) {
  const f = new Date(from);
  return Math.max(0, (to.getFullYear() - f.getFullYear()) * 12 + (to.getMonth() - f.getMonth()));
}

function depreciation(a: AssetRow, asOf = new Date()) {
  const life = Number(a.useful_life_years ?? 0);
  if (!life || life <= 0) return 0;
  const total = Math.max(1, Math.round(life * 12));
  const base = Math.max(0, Number(a.acquisition_cost) - Number(a.salvage_value ?? 0));
  const end = a.disposed_on ? new Date(a.disposed_on) : asOf;
  const months = Math.min(total, monthsBetween(a.acquisition_date, end));
  return Math.round((base * months) / total);
}

function bookValue(a: AssetRow) {
  return Math.max(0, Number(a.acquisition_cost) - depreciation(a));
}

/** What is still owed to the supplier for an item bought on credit. */
function owedOn(a: AssetRow) {
  if (a.already_owned) return 0;
  return Math.max(0, Number(a.acquisition_cost ?? 0) - Number(a.amount_paid ?? 0));
}

const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(name, args);

const table = () => (supabase as unknown as { from: (t: string) => any }).from("assets");

function Assets() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const currency = business?.currency ?? "RWF";
  const qc = useQueryClient();
  const departments = useActiveDepartments();
  const { data: accounts } = useActivePaymentAccounts();
  const canManage = !me || me.isOwner || me.isManager;

  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<AssetRow | null>(null);
  const [filter, setFilter] = useState<string>("active");

  const list = useQuery({
    queryKey: ["assets"],
    queryFn: async () => {
      const { data, error } = await table().select("*").order("acquisition_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as AssetRow[];
    },
  });

  const rows = useMemo(() => {
    const all = list.data ?? [];
    if (filter === "all") return all;
    return all.filter((a) => (filter === "disposed" ? a.status === "disposed" : a.status !== "disposed"));
  }, [list.data, filter]);

  const active = (list.data ?? []).filter((a) => a.status !== "disposed");
  const totalCost = active.reduce((s, a) => s + Number(a.acquisition_cost), 0);
  const totalDep = active.reduce((s, a) => s + depreciation(a), 0);
  const totalBook = active.reduce((s, a) => s + bookValue(a), 0);

  const refreshDep = useMutation({
    mutationFn: async () => {
      const { error } = await rpc("post_asset_depreciation", {});
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("assets.depUpdated"));
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{t("assets.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("assets.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Button variant="outline" onClick={() => refreshDep.mutate()} disabled={refreshDep.isPending}>
              {refreshDep.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              {t("assets.updateValues")}
            </Button>
          )}
          <AddAssetDialog open={open} setOpen={setOpen} currency={currency} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("assets.count")} value={formatNumber(active.length)} />
        <Stat label={t("assets.totalCost")} value={formatCurrency(totalCost, currency)} />
        <Stat label={t("assets.usedUp")} value={formatCurrency(totalDep, currency)} />
        <Stat label={t("assets.worthNow")} value={formatCurrency(totalBook, currency)} highlight />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">{t("assets.listTitle")}</CardTitle>
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="w-full sm:w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">{t("assets.filterActive")}</SelectItem>
              <SelectItem value="disposed">{t("assets.filterDisposed")}</SelectItem>
              <SelectItem value="all">{t("common.all")}</SelectItem>
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {list.isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">{t("common.loading")}</div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
              <Boxes className="h-8 w-8 opacity-40" />
              {t("assets.empty")}
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="py-3 pr-4 font-medium">{t("assets.name")}</th>
                      <th className="py-3 pr-4 font-medium">{t("assets.category")}</th>
                      <th className="py-3 pr-4 text-right font-medium">{t("common.quantity")}</th>
                      <th className="py-3 pr-4 font-medium">{t("assets.acquired")}</th>
                      <th className="py-3 pr-4 text-right font-medium">{t("assets.cost")}</th>
                      <th className="py-3 pr-4 text-right font-medium">{t("assets.worthNow")}</th>
                      <th className="py-3 font-medium">{t("assets.status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((a) => (
                      <tr
                        key={a.id}
                        onClick={() => setSelected(a)}
                        className="cursor-pointer border-b last:border-0 hover:bg-muted/50"
                      >
                        <td className="py-4 pr-4 font-medium">{a.name}</td>
                        <td className="py-4 pr-4 text-muted-foreground">{t(`assets.categories.${a.category}`)}</td>
                        <td className="py-4 pr-4 text-right">{formatNumber(Number(a.quantity))}</td>
                        <td className="py-4 pr-4 text-muted-foreground">{a.acquisition_date}</td>
                        <td className="py-4 pr-4 text-right">{formatCurrency(Number(a.acquisition_cost), currency)}</td>
                        <td className="py-4 pr-4 text-right font-medium">{formatCurrency(bookValue(a), currency)}</td>
                        <td className="py-4">
                          <Badge variant={a.status === "disposed" ? "outline" : "secondary"}>
                            {a.status === "disposed" ? t("assets.disposed") : t("assets.inUse")}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className="flex flex-col gap-3 md:hidden">
                {rows.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => setSelected(a)}
                    className="flex flex-col gap-2 rounded-lg border p-4 text-left"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-medium leading-snug">{a.name}</span>
                      <Badge variant={a.status === "disposed" ? "outline" : "secondary"} className="shrink-0">
                        {a.status === "disposed" ? t("assets.disposed") : t("assets.inUse")}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t(`assets.categories.${a.category}`)} · {formatNumber(Number(a.quantity))} · {a.acquisition_date}
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-muted-foreground">{t("assets.worthNow")}</span>
                      <span className="font-semibold">{formatCurrency(bookValue(a), currency)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <AssetDetail
        asset={selected}
        onClose={() => setSelected(null)}
        currency={currency}
        canManage={canManage}
        departments={departments.data ?? []}
        accounts={accounts ?? []}
      />
    </div>
  );

  function AddAssetDialog({ open, setOpen, currency }: { open: boolean; setOpen: (v: boolean) => void; currency: string }) {
    const [name, setName] = useState("");
    const [category, setCategory] = useState<string>("equipment");
    const [quantity, setQuantity] = useState("1");
    const [cost, setCost] = useState("");
    const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [life, setLife] = useState<string>("5");
    const [salvage, setSalvage] = useState("");
    const [alreadyOwned, setAlreadyOwned] = useState(false);
    const [onCredit, setOnCredit] = useState(false);
    const [supplier, setSupplier] = useState("");
    const [paidNow, setPaidNow] = useState("");
    const [departmentId, setDepartmentId] = useState("__none__");
    const [accountId, setAccountId] = useState("__none__");
    const [note, setNote] = useState("");

    const save = useMutation({
      mutationFn: async () => {
        if (!business?.id) throw new Error(t("common.error"));
        if (!name.trim()) throw new Error(t("assets.nameRequired"));
        const value = Number(cost);
        if (!(value >= 0)) throw new Error(t("assets.costRequired"));
        const { error } = await table().insert({
          business_id: business.id,
          name: name.trim(),
          category,
          quantity: Number(quantity) || 1,
          acquisition_date: date,
          acquisition_cost: value,
          useful_life_years: life === "" || life === "none" ? null : Number(life),
          salvage_value: Number(salvage) || 0,
          already_owned: alreadyOwned,
          department_id: departmentId === "__none__" ? null : departmentId,
          payment_account_id: alreadyOwned || accountId === "__none__" ? null : accountId,
          supplier_name: !alreadyOwned && onCredit ? supplier.trim() || null : null,
          paid_at_purchase: alreadyOwned ? 0 : onCredit ? Math.min(Math.max(Number(paidNow) || 0, 0), value) : value,
          note: note.trim() || null,
        });
        if (error) throw new Error(error.message);
      },
      onSuccess: () => {
        toast.success(t("assets.saved"));
        setName(""); setCost(""); setSalvage(""); setNote(""); setSupplier(""); setPaidNow(""); setOnCredit(false);
        setOpen(false);
        qc.invalidateQueries();
      },
      onError: (e: Error) => toast.error(e.message),
    });

    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button><Plus className="mr-2 h-4 w-4" />{t("assets.add")}</Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{t("assets.add")}</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="grid gap-2">
              <Label>{t("assets.name")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("assets.namePlaceholder")} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>{t("assets.category")}</Label>
                <Select
                  value={category}
                  onValueChange={(v) => {
                    setCategory(v);
                    const d = DEFAULT_LIFE[v];
                    setLife(d == null ? "none" : String(d));
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>{t(`assets.categories.${c}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t("common.quantity")}</Label>
                <Input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label>{t("assets.cost")}</Label>
                <Input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" />
              </div>
              <div className="grid gap-2">
                <Label>{t("assets.acquired")}</Label>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label>{t("assets.life")}</Label>
                <Select value={life} onValueChange={setLife}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("assets.lifeNone")}</SelectItem>
                    {[1, 2, 3, 5, 8, 10, 20].map((y) => (
                      <SelectItem key={y} value={String(y)}>{t("assets.years", { count: y })}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t("assets.salvage")}</Label>
                <Input inputMode="decimal" value={salvage} onChange={(e) => setSalvage(e.target.value)} placeholder="0" />
              </div>
            </div>

            {(departments.data ?? []).length > 0 && (
              <div className="grid gap-2">
                <Label>{t("assets.department")}</Label>
                <Select value={departmentId} onValueChange={setDepartmentId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("common.none")}</SelectItem>
                    {(departments.data ?? []).map((d: any) => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg border p-3">
              <div className="pr-3">
                <div className="text-sm font-medium">{t("assets.alreadyOwned")}</div>
                <div className="text-xs text-muted-foreground">{t("assets.alreadyOwnedHint")}</div>
              </div>
              <Switch checked={alreadyOwned} onCheckedChange={setAlreadyOwned} />
            </div>

            {!alreadyOwned && (
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="pr-3">
                  <div className="text-sm font-medium">{t("assets.onCredit")}</div>
                  <div className="text-xs text-muted-foreground">{t("assets.onCreditHint")}</div>
                </div>
                <Switch checked={onCredit} onCheckedChange={setOnCredit} />
              </div>
            )}

            {!alreadyOwned && onCredit && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label>{t("assets.supplier")}</Label>
                  <Input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder={t("assets.supplierPlaceholder")} />
                </div>
                <div className="grid gap-2">
                  <Label>{t("assets.paidNow")}</Label>
                  <Input inputMode="decimal" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} placeholder="0" />
                </div>
              </div>
            )}

            {!alreadyOwned && (accounts ?? []).length > 0 && (
              <div className="grid gap-2">
                <Label>{t("assets.paidFrom")}</Label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger><SelectValue placeholder={t("assets.cashDefault")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("assets.cashDefault")}</SelectItem>
                    {(accounts ?? []).map((a: any) => (
                      <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="grid gap-2">
              <Label>{t("common.note")}</Label>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1 p-5">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
        <span className={highlight ? "text-2xl font-semibold text-primary" : "text-2xl font-semibold"}>{value}</span>
      </CardContent>
    </Card>
  );
}

function AssetDetail({
  asset,
  onClose,
  currency,
  canManage,
  departments,
  accounts,
}: {
  asset: AssetRow | null;
  onClose: () => void;
  currency: string;
  canManage: boolean;
  departments: any[];
  accounts: any[];
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [disposeAmount, setDisposeAmount] = useState("");
  const [disposeDate, setDisposeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [disposeNote, setDisposeNote] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payAccount, setPayAccount] = useState("__cash__");
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));

  const pay = useMutation({
    mutationFn: async () => {
      if (!asset) return;
      const amount = Number(payAmount);
      if (!(amount > 0)) throw new Error(t("assets.payAmount"));
      const method = payAccount === "__cash__" ? "cash" : (accounts.find((a) => a.id === payAccount)?.method ?? "cash");
      const { error } = await rpc("record_asset_payment", {
        p_asset_id: asset.id,
        p_amount: amount,
        p_method: method,
        p_payment_account_id: payAccount === "__cash__" ? undefined : payAccount,
        p_paid_on: payDate,
        p_note: undefined,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("assets.paySaved"));
      setPayAmount("");
      onClose();
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });


  const dispose = useMutation({
    mutationFn: async () => {
      if (!asset) return;
      const { error } = await table()
        .update({
          status: "disposed",
          disposed_on: disposeDate,
          disposal_amount: Number(disposeAmount) || 0,
          disposal_note: disposeNote.trim() || null,
        })
        .eq("id", asset.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("assets.disposedSaved"));
      setDisposeAmount(""); setDisposeNote("");
      onClose();
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (!asset) return;
      const { error } = await table().delete().eq("id", asset.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("assets.removed"));
      onClose();
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!asset) return null;
  const dep = depreciation(asset);
  const book = bookValue(asset);
  const dept = departments.find((d) => d.id === asset.department_id);
  const acct = accounts.find((a) => a.id === asset.payment_account_id);
  const owed = owedOn(asset);

  return (
    <Sheet open={!!asset} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-5 overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{asset.name}</SheetTitle>
        </SheetHeader>

        <div className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <Row label={t("assets.category")} value={t(`assets.categories.${asset.category}`)} />
          <Row label={t("common.quantity")} value={formatNumber(Number(asset.quantity))} />
          <Row label={t("assets.acquired")} value={asset.acquisition_date} />
          <Row label={t("assets.cost")} value={formatCurrency(Number(asset.acquisition_cost), currency)} />
          <Row label={t("assets.usedUp")} value={formatCurrency(dep, currency)} />
          <Row label={t("assets.worthNow")} value={formatCurrency(book, currency)} strong />
          <Row
            label={t("assets.life")}
            value={asset.useful_life_years ? t("assets.years", { count: Number(asset.useful_life_years) }) : t("assets.lifeNone")}
          />
          {dept && <Row label={t("assets.department")} value={dept.name} />}
          {acct && <Row label={t("assets.paidFrom")} value={acct.name} />}
          {asset.supplier_name && <Row label={t("assets.supplier")} value={asset.supplier_name} />}
          {!asset.already_owned && (
            <Row
              label={t("assets.owed")}
              value={owed > 0 ? formatCurrency(owed, currency) : t("assets.payFull")}
              strong={owed > 0}
            />
          )}
          {asset.note && <Row label={t("common.note")} value={asset.note} />}
        </div>

        {canManage && owed > 0 && asset.status !== "disposed" && (
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            <div>
              <div className="text-sm font-medium">{t("assets.payTitle")}</div>
              <div className="text-xs text-muted-foreground">{t("assets.payHint")}</div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>{t("assets.payAmount")}</Label>
                <Input
                  inputMode="decimal"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={String(owed)}
                />
              </div>
              <div className="grid gap-2">
                <Label>{t("assets.payDate")}</Label>
                <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>{t("assets.payMethod")}</Label>
              <Select value={payAccount} onValueChange={setPayAccount}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__cash__">{t("assets.cashDefault")}</SelectItem>
                  {accounts.map((a: any) => (
                    <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button onClick={() => pay.mutate()} disabled={pay.isPending}>
              {pay.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("assets.payAction")}
            </Button>
          </div>
        )}


        {asset.status === "disposed" ? (
          <div className="rounded-lg border p-4 text-sm">
            <div className="font-medium">{t("assets.disposed")}</div>
            <div className="text-muted-foreground">
              {asset.disposed_on} · {formatCurrency(Number(asset.disposal_amount), currency)}
            </div>
            {asset.disposal_note && <div className="mt-1 text-muted-foreground">{asset.disposal_note}</div>}
          </div>
        ) : canManage ? (
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            <div>
              <div className="text-sm font-medium">{t("assets.disposeTitle")}</div>
              <div className="text-xs text-muted-foreground">{t("assets.disposeHint")}</div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>{t("assets.disposeDate")}</Label>
                <Input type="date" value={disposeDate} onChange={(e) => setDisposeDate(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label>{t("assets.disposeAmount")}</Label>
                <Input inputMode="decimal" value={disposeAmount} onChange={(e) => setDisposeAmount(e.target.value)} placeholder="0" />
              </div>
            </div>
            <Textarea value={disposeNote} onChange={(e) => setDisposeNote(e.target.value)} rows={2} placeholder={t("common.note")} />
            <Button variant="secondary" onClick={() => dispose.mutate()} disabled={dispose.isPending}>
              {dispose.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("assets.disposeAction")}
            </Button>
          </div>
        ) : null}

        {canManage && (
          <Button variant="ghost" className="text-destructive" onClick={() => remove.mutate()} disabled={remove.isPending}>
            <Trash2 className="mr-2 h-4 w-4" />{t("assets.remove")}
          </Button>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? "text-right font-semibold" : "text-right"}>{value}</span>
    </div>
  );
}
