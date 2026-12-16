import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CheckCircle2, CircleHelp, Sparkles } from "lucide-react";
import { toast } from "sonner";

type PositionRow = {
  account_id: string;
  code: string;
  name: string;
  type: "asset" | "liability";
  is_cash: boolean;
  known_now: number | null;
  movements: number;
  suggested_opening: number | null;
  existing_opening: number;
  status: "calculated" | "needs_confirmation";
  basis: "stock_records" | "credit_records" | "purchase_records" | "unknown";
  opening_date: string;
};

const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(name, args);

const num = (v: unknown) => Number(v ?? 0);

/** Optional accounts that only exist once the owner first uses them. */
const OPTIONAL: { code: string; type: "asset" | "liability"; nameKey: string }[] = [
  { code: "2500", type: "liability", nameKey: "opening.loans" },
];

/** Equipment only ever enters the books through the Assets register, never here. */
const ASSET_REGISTER_CODE = "1500";

export function StartingPosition({ currency }: { currency: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const position = useQuery({
    queryKey: ["gl-opening-position"],
    queryFn: async () => {
      const { data, error } = await rpc("gl_opening_position", {});
      if (error) throw new Error(error.message);
      return (data as PositionRow[]) ?? [];
    },
  });

  const rows = useMemo(() => {
    const base = position.data ?? [];
    const extra: PositionRow[] = OPTIONAL.filter((o) => !base.some((r) => r.code === o.code)).map((o) => ({
      account_id: "",
      code: o.code,
      name: t(o.nameKey),
      type: o.type,
      is_cash: false,
      known_now: null,
      movements: 0,
      suggested_opening: null,
      existing_opening: 0,
      status: "needs_confirmation",
      basis: "unknown",
      opening_date: base[0]?.opening_date ?? "",
    }));
    return [...base, ...extra];
  }, [position.data, t]);

  const calculated = rows.filter((r) => r.status === "calculated");
  const toConfirm = rows.filter((r) => r.status === "needs_confirmation");
  const alreadySet = rows.some((r) => num(r.existing_opening) !== 0);
  const openingDate = rows[0]?.opening_date;

  // Editable values: calculated rows hold the opening balance; confirmation rows hold "balance today".
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    const next: Record<string, string> = {};
    for (const r of rows) {
      if (r.status === "calculated") {
        next[r.code] = String(Math.round(num(r.suggested_opening)));
      } else if (num(r.existing_opening) !== 0) {
        next[r.code] = String(Math.round(num(r.existing_opening) + num(r.movements)));
      } else {
        next[r.code] = "";
      }
    }
    setValues(next);
  }, [open, rows]);

  function openingFor(r: PositionRow): number {
    const raw = values[r.code];
    if (raw === undefined || raw.trim() === "") return 0;
    const v = Number(raw);
    if (!Number.isFinite(v)) return 0;
    return r.status === "calculated" ? v : v - num(r.movements);
  }

  const totals = useMemo(() => {
    let assets = 0;
    let liabilities = 0;
    for (const r of rows) {
      const o = openingFor(r);
      if (r.type === "asset") assets += o;
      else liabilities += o;
    }
    return { assets, liabilities, equity: assets - liabilities };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, values]);

  const save = useMutation({
    mutationFn: async () => {
      const lines = rows
        .filter((r) => r.code !== ASSET_REGISTER_CODE)
        .map((r) => ({ account_id: r.account_id || undefined, code: r.code, opening: Math.round(openingFor(r) * 100) / 100 }))
        .filter((l) => l.opening !== 0);
      const { error } = await rpc("gl_post_opening_balances", { p_lines: lines, p_note: null });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      toast.success(t("opening.saved"));
      setOpen(false);
      await qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("gl-") });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (position.isLoading) return null;

  return (
    <>
      <Card className={alreadySet ? "" : "border-primary/40 bg-primary/5"}>
        <CardContent className="p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h2 className="text-lg font-semibold">
                  {alreadySet ? t("opening.titleSet") : t("opening.title")}
                </h2>
              </div>
              <p className="text-sm text-muted-foreground">
                {alreadySet
                  ? t("opening.subtitleSet", { date: openingDate })
                  : t("opening.subtitle")}
              </p>

              <ul className="space-y-2">
                {calculated.map((r) => (
                  <li key={r.code} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                    <span className="font-medium">{t(`opening.accounts.${r.code}`, { defaultValue: r.name })}</span>
                    <span className="flex flex-wrap items-baseline gap-2">
                      <span className="tabular-nums font-semibold">
                        {formatCurrency(alreadySet ? num(r.existing_opening) : num(r.suggested_opening), currency)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        {t(`opening.basis.${r.basis}`)}
                      </span>
                    </span>
                  </li>
                ))}
                {alreadySet &&
                  toConfirm
                    .filter((r) => num(r.existing_opening) !== 0)
                    .map((r) => (
                      <li key={r.code} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                        <span className="font-medium">{t(`opening.accounts.${r.code}`, { defaultValue: r.name })}</span>
                        <span className="flex flex-wrap items-baseline gap-2">
                          <span className="tabular-nums font-semibold">{formatCurrency(num(r.existing_opening), currency)}</span>
                          <span className="text-xs text-muted-foreground">{t("opening.confirmedByYou")}</span>
                        </span>
                      </li>
                    ))}
              </ul>

              {!alreadySet && (
                <div className="inline-flex items-center gap-2 rounded-md bg-background px-3 py-2 text-sm">
                  <CircleHelp className="h-4 w-4 text-primary" />
                  {t("opening.needConfirmation", { count: toConfirm.length })}
                </div>
              )}
            </div>
            <Button size="lg" onClick={() => setOpen(true)} className="shrink-0">
              {alreadySet ? t("opening.review") : t("opening.reviewConfirm")}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>{t("opening.sheetTitle")}</SheetTitle>
          </SheetHeader>
          <div className="space-y-8 px-4 pb-10 pt-4">
            <p className="text-sm text-muted-foreground">{t("opening.sheetHint", { date: openingDate })}</p>

            {/* ---- Calculated from records ---- */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <h3 className="font-semibold">{t("opening.sectionCalculated")}</h3>
              </div>
              <p className="text-sm text-muted-foreground">{t("opening.sectionCalculatedHint")}</p>
              {calculated.map((r) => (
                <div key={r.code} className="space-y-3 rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium">{t(`opening.accounts.${r.code}`, { defaultValue: r.name })}</div>
                    <Badge variant="secondary">{t(`opening.basis.${r.basis}`)}</Badge>
                  </div>
                  <dl className="grid gap-2 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("opening.valueToday")}</dt>
                      <dd className="tabular-nums font-medium">{formatCurrency(num(r.known_now), currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("opening.recordedSinceStart")}</dt>
                      <dd className="tabular-nums font-medium">{formatCurrency(num(r.movements), currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("opening.openingBalance")}</dt>
                      <dd className="tabular-nums font-semibold text-primary">{formatCurrency(num(r.suggested_opening), currency)}</dd>
                    </div>
                  </dl>
                  {r.code === ASSET_REGISTER_CODE ? (
                    <p className="text-sm text-muted-foreground">{t("opening.fromAssetRegister")}</p>
                  ) : (
                    <details className="text-sm">
                      <summary className="cursor-pointer text-muted-foreground">{t("opening.adjust")}</summary>
                      <div className="mt-2 max-w-xs">
                        <Label htmlFor={`op-${r.code}`}>{t("opening.openingBalance")}</Label>
                        <Input
                          id={`op-${r.code}`}
                          type="number"
                          inputMode="decimal"
                          value={values[r.code] ?? ""}
                          onChange={(e) => setValues((v) => ({ ...v, [r.code]: e.target.value }))}
                        />
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </section>

            {/* ---- Needs confirmation ---- */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <CircleHelp className="h-4 w-4 text-primary" />
                <h3 className="font-semibold">{t("opening.sectionConfirm")}</h3>
              </div>
              <p className="text-sm text-muted-foreground">{t("opening.sectionConfirmHint")}</p>
              {toConfirm.map((r) => {
                const opening = openingFor(r);
                const filled = (values[r.code] ?? "").trim() !== "";
                return (
                  <div key={r.code} className="space-y-3 rounded-lg border p-4">
                    <div className="font-medium">{t(`opening.accounts.${r.code}`, { defaultValue: r.name })}</div>
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                      <div className="max-w-xs">
                        <Label htmlFor={`today-${r.code}`}>
                          {r.type === "asset" ? t("opening.balanceToday") : t("opening.owedToday")}
                        </Label>
                        <Input
                          id={`today-${r.code}`}
                          type="number"
                          inputMode="decimal"
                          placeholder={t("opening.leaveBlank")}
                          value={values[r.code] ?? ""}
                          onChange={(e) => setValues((v) => ({ ...v, [r.code]: e.target.value }))}
                        />
                      </div>
                      <div className="text-sm">
                        <div className="text-xs text-muted-foreground">{t("opening.recordedSinceStart")}</div>
                        <div className="tabular-nums">{formatCurrency(num(r.movements), currency)}</div>
                      </div>
                    </div>
                    {filled && (
                      <div className="text-sm">
                        {t("opening.openingBalance")}:{" "}
                        <span className="tabular-nums font-semibold text-primary">{formatCurrency(opening, currency)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>

            {/* ---- Summary ---- */}
            <section className="space-y-2 rounded-lg border bg-muted/40 p-4 text-sm">
              <div className="flex justify-between gap-4"><span>{t("finance.assets")}</span><span className="tabular-nums font-medium">{formatCurrency(totals.assets, currency)}</span></div>
              <div className="flex justify-between gap-4"><span>{t("finance.liabilities")}</span><span className="tabular-nums font-medium">{formatCurrency(totals.liabilities, currency)}</span></div>
              <div className="flex justify-between gap-4 border-t pt-2"><span className="font-semibold">{t("opening.ownerFunds")}</span><span className="tabular-nums font-semibold">{formatCurrency(totals.equity, currency)}</span></div>
              <p className="pt-1 text-xs text-muted-foreground">{t("opening.safety")}</p>
            </section>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
              <Button size="lg" onClick={() => save.mutate()} disabled={save.isPending}>
                {save.isPending ? t("common.loading") : t("opening.confirm")}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
