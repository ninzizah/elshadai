import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileUp } from "lucide-react";

const db = supabase as any;

export type ParsedLine = { date: string; description: string; reference: string; txn: string; amount: number; balance: number | null };

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const KEYS: Record<string, string[]> = {
  date: ["date", "transaction date", "value date", "posting date", "booking date", "txn date", "trans date", "date valeur", "date operation", "itariki", "tarehe"],
  description: ["description", "details", "narration", "particulars", "transaction details", "libelle", "memo", "remarks", "beneficiary", "maelezo", "ibisobanuro"],
  reference: ["reference", "ref", "cheque", "cheque no", "check no", "reference no", "ref no", "document no"],
  txn: ["transaction id", "txn id", "trans id", "transaction reference", "transaction no", "id"],
  debit: ["debit", "debits", "money out", "withdrawal", "withdrawals", "paid out", "out", "debit amount", "retrait", "sortie"],
  credit: ["credit", "credits", "money in", "deposit", "deposits", "paid in", "in", "credit amount", "versement", "entree"],
  amount: ["amount", "transaction amount", "montant", "value", "kiasi", "amafaranga"],
  balance: ["balance", "running balance", "closing balance", "solde", "salio"],
};

function findCol(header: string[], key: string, used: Set<number>) {
  const opts = KEYS[key];
  let idx = header.findIndex((h, i) => !used.has(i) && opts.includes(h));
  if (idx < 0) idx = header.findIndex((h, i) => !used.has(i) && h.length > 1 && opts.some((o) => o.length > 3 && h.includes(o)));
  return idx;
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v;
  let s = String(v).trim();
  const neg = /^\(.*\)$/.test(s) || /-$/.test(s) || /\bdr\b/i.test(s);
  s = s.replace(/[^0-9.,-]/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = /,\d{3}(,|$)/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  const n = Number(s);
  if (!isFinite(n)) return null;
  return neg && n > 0 ? -n : n;
}

function iso(y: number, m: number, d: number) {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Decide day-first vs month-first from all values in the date column. */
function dateParser(values: unknown[]) {
  let dayFirst = true;
  for (const v of values) {
    const m = String(v ?? "").match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
    if (m && Number(m[2]) > 12) { dayFirst = false; break; }
    if (m && Number(m[1]) > 12) { dayFirst = true; break; }
  }
  return (v: unknown): string | null => {
    if (v instanceof Date && !isNaN(+v)) return iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === "number" && v > 20000 && v < 80000) {
      const d = XLSX.SSF.parse_date_code(v);
      return d ? iso(d.y, d.m, d.d) : null;
    }
    const s = String(v ?? "").trim();
    let m = s.match(/^(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})/);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
    if (m) return dayFirst ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);
    const t = Date.parse(s);
    if (!isNaN(t) && /[a-z]/i.test(s)) { const d = new Date(t); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
    return null;
  };
}

export function parseStatement(rows: unknown[][]): ParsedLine[] | null {
  for (let h = 0; h < Math.min(rows.length, 40); h++) {
    const header = (rows[h] ?? []).map(norm);
    const used = new Set<number>();
    const col: Record<string, number> = {};
    for (const k of ["date", "debit", "credit", "balance", "txn", "reference", "description", "amount"]) {
      const i = findCol(header, k, used);
      col[k] = i;
      if (i >= 0) used.add(i);
    }
    const money = (col.debit >= 0 && col.credit >= 0) || col.amount >= 0;
    if (col.date < 0 || !money) continue;
    const body = rows.slice(h + 1);
    const pd = dateParser(body.map((r) => r?.[col.date]));
    const out: ParsedLine[] = [];
    for (const r of body) {
      if (!r || r.every((c) => c == null || c === "")) continue;
      const date = pd(r[col.date]);
      let amount: number | null;
      if (col.debit >= 0 && col.credit >= 0) {
        const cr = num(r[col.credit]) ?? 0, dr = num(r[col.debit]) ?? 0;
        amount = Math.abs(cr) - Math.abs(dr);
      } else amount = num(r[col.amount]);
      if (!date || !amount) continue;
      out.push({
        date, amount: Math.round(amount * 100) / 100,
        description: col.description >= 0 ? String(r[col.description] ?? "").trim() : "",
        reference: col.reference >= 0 ? String(r[col.reference] ?? "").trim() : "",
        txn: col.txn >= 0 ? String(r[col.txn] ?? "").trim() : "",
        balance: col.balance >= 0 ? num(r[col.balance]) : null,
      });
    }
    if (out.length > 0 && out.length >= body.filter((r) => r && r.some((c) => c != null && c !== "")).length * 0.5) return out;
  }
  return null;
}

export function BankStatementImport({ recId, periodStart, periodEnd, cur, onDone }: { recId: string; periodStart: string; periodEnd: string; cur: string; onDone: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<ParsedLine[] | null>(null);
  const [dupes, setDupes] = useState<number[]>([]);
  const [failed, setFailed] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy(true); setFailed(false);
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true, raw: false, dense: true });
      let parsed: ParsedLine[] | null = null;
      for (const name of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: "" });
        parsed = parseStatement(rows);
        if (parsed) break;
      }
      if (!parsed) { setFailed(true); setLines(null); return; }
      const { data, error } = await db.rpc("bank_rec_import_lines", { _rec: recId, _lines: parsed, _dry: true });
      if (error) throw error;
      setDupes(data?.duplicates ?? []);
      setLines(parsed);
    } catch {
      setFailed(true); setLines(null);
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }

  async function confirm() {
    if (!lines) return;
    setBusy(true);
    const { data, error } = await db.rpc("bank_rec_import_lines", { _rec: recId, _lines: lines, _dry: false, _skip: dupes });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("bankrec.imp.done", { count: data?.inserted ?? 0 }));
    setLines(null); onDone();
  }

  const outside = lines ? lines.filter((l) => l.date < periodStart || l.date > periodEnd).length : 0;
  const ready = lines ? lines.length - dupes.length : 0;
  const total = (lines ?? []).filter((_, i) => !dupes.includes(i)).reduce((s, l) => s + l.amount, 0);

  return (
    <>
      <input ref={ref} type="file" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <Button size="lg" variant="outline" disabled={busy} onClick={() => ref.current?.click()}>
        <FileUp className="mr-2 h-5 w-5" />{busy ? t("bankrec.imp.reading") : t("bankrec.imp.button")}
      </Button>

      <Dialog open={failed} onOpenChange={setFailed}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("bankrec.imp.failTitle")}</DialogTitle></DialogHeader>
          <p className="text-base text-muted-foreground">{t("bankrec.imp.failBody")}</p>
          <DialogFooter><Button size="lg" onClick={() => { setFailed(false); ref.current?.click(); }}>{t("bankrec.imp.another")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!lines} onOpenChange={(o) => { if (!o) { setLines(null); setReview(false); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t("bankrec.imp.found")}</DialogTitle></DialogHeader>
          {lines && (
            <div className="space-y-3 text-base">
              <div className="flex justify-between"><span>{t("bankrec.imp.total")}</span><strong>{lines.length}</strong></div>
              <div className="flex justify-between"><span>{t("bankrec.imp.ready")}</span><strong>{ready}</strong></div>
              {dupes.length > 0 && <div className="flex justify-between text-destructive"><span>{t("bankrec.imp.dupes")}</span><strong>{dupes.length}</strong></div>}
              {outside > 0 && <div className="flex justify-between text-muted-foreground"><span>{t("bankrec.imp.outside")}</span><strong>{outside}</strong></div>}
              <div className="flex justify-between border-t pt-2"><span>{t("bankrec.imp.net")}</span><strong>{formatCurrency(total, cur)}</strong></div>
              {dupes.length > 0 && <p className="text-sm text-muted-foreground">{t("bankrec.imp.dupesHint")}</p>}
              {review && (
                <ul className="divide-y rounded-md border">
                  {lines.map((l, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <div className="text-sm text-muted-foreground">{l.date}{l.reference ? ` · ${l.reference}` : ""}</div>
                        <div className="break-words">{l.description || "—"}</div>
                        {dupes.includes(i) && <Badge variant="destructive" className="mt-1">{t("bankrec.imp.dupeBadge")}</Badge>}
                      </div>
                      <div className={`shrink-0 font-semibold ${l.amount < 0 ? "text-destructive" : ""}`}>{formatCurrency(l.amount, cur)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button size="lg" variant="outline" onClick={() => setReview((r) => !r)}>{t("bankrec.imp.review")}</Button>
            <Button size="lg" disabled={busy || ready === 0} onClick={confirm}>{t("bankrec.imp.import", { count: ready })}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
