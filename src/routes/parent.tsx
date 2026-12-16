import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "@/integrations/supabase/client";
import { activateParent, signInParent } from "@/lib/parent-auth.functions";
import { formatCurrency } from "@/lib/format";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, Download, GraduationCap, LogOut } from "lucide-react";

export const Route = createFileRoute("/parent")({
  head: () => ({
    meta: [
      { title: "Parent portal — EL SHADAI" },
      { name: "description", content: "Parents and guardians: see your children's school fees, payments and receipts." },
      { property: "og:title", content: "Parent portal — EL SHADAI" },
      { property: "og:description", content: "Your children's school fees, payments and receipts in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ParentPage,
});

const db = supabase as any;

function ParentPage() {
  const { t } = useTranslation();
  const [state, setState] = useState<"loading" | "out" | "in">("loading");
  useEffect(() => {
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return setState("out");
      const { data: isParent } = await db.rpc("parent_is_parent");
      setState(isParent ? "in" : "out");
    };
    check();
    const { data: sub } = supabase.auth.onAuthStateChange((e) => { if (e === "SIGNED_IN" || e === "SIGNED_OUT") check(); });
    return () => sub.subscription.unsubscribe();
  }, []);
  return (
    <div className="min-h-screen bg-background">
      <header className="flex h-16 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2 font-semibold"><GraduationCap className="h-5 w-5 text-primary" />{t("portal.title")}</div>
        <LanguageSwitcher />
      </header>
      <main className="mx-auto max-w-2xl p-4">
        {state === "loading" ? null : state === "out" ? <SignIn /> : <Portal />}
      </main>
    </div>
  );
}

function SignIn() {
  const { t } = useTranslation();
  const signIn = useServerFn(signInParent);
  const activate = useServerFn(activateParent);
  const [mode, setMode] = useState<"signin" | "activate">("signin");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(pin)) return toast.error(t("portal.pinRule"));
    if (mode === "activate" && pin !== pin2) return toast.error(t("portal.pinMismatch"));
    if (mode === "activate" && !/^\d{8}$/.test(code)) return toast.error(t("portal.codeRule"));
    setBusy(true);
    try {
      const r = mode === "signin" ? await signIn({ data: { phone, pin } }) : await activate({ data: { phone, code, pin } });
      if (!r.ok) return toast.error(t(`portal.err.${r.error}`));
      await supabase.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
    } catch {
      toast.error(t("portal.err.server"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mt-6">
      <CardContent className="space-y-5 p-6">
        <div>
          <h1 className="text-2xl font-semibold">{mode === "signin" ? t("portal.signIn") : t("portal.firstTime")}</h1>
          <p className="text-muted-foreground">{mode === "signin" ? t("portal.signInHint") : t("portal.firstTimeHint")}</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2"><Label>{t("parents.phone")}</Label>
            <Input className="h-12 text-lg" inputMode="tel" autoComplete="tel" placeholder="+250 7XX XXX XXX" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          {mode === "activate" && (
            <div className="space-y-2"><Label>{t("portal.code")}</Label>
              <Input className="h-12 font-mono text-lg tracking-widest" inputMode="numeric" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></div>
          )}
          <div className="space-y-2"><Label>{mode === "signin" ? t("portal.pin") : t("portal.newPin")}</Label>
            <Input className="h-12 font-mono text-lg tracking-widest" type="password" inputMode="numeric" maxLength={6} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></div>
          {mode === "activate" && (
            <div className="space-y-2"><Label>{t("portal.repeatPin")}</Label>
              <Input className="h-12 font-mono text-lg tracking-widest" type="password" inputMode="numeric" maxLength={6} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ""))} /></div>
          )}
          <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy}>
            {busy ? t("common.saving") : mode === "signin" ? t("portal.signIn") : t("portal.activate")}
          </Button>
        </form>
        <Button variant="link" className="w-full" onClick={() => setMode(mode === "signin" ? "activate" : "signin")}>
          {mode === "signin" ? t("portal.haveCode") : t("portal.backToSignIn")}
        </Button>
        {mode === "signin" && <p className="text-center text-sm text-muted-foreground">{t("portal.forgot")}</p>}
      </CardContent>
    </Card>
  );
}

type Child = { student_id: string; full_name: string; class_name: string | null; student_code: string | null; school_name: string; currency: string; balance: number };

function Portal() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<string | null>(null);
  const children = useQuery({
    queryKey: ["parent-children"],
    queryFn: async (): Promise<Child[]> => {
      const { data, error } = await db.rpc("parent_my_children");
      if (error) throw error;
      return data ?? [];
    },
  });
  async function signOut() {
    await qc.cancelQueries(); qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/parent", replace: true });
  }
  const list = children.data ?? [];
  const child = list.find((c) => c.student_id === selected);
  useEffect(() => { if (list.length === 1 && !selected) setSelected(list[0].student_id); }, [list, selected]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        {child && list.length > 1 ? (
          <Button variant="ghost" onClick={() => setSelected(null)}><ArrowLeft className="mr-2 h-4 w-4" />{t("portal.myChildren")}</Button>
        ) : <h1 className="text-2xl font-semibold">{t("portal.myChildren")}</h1>}
        <Button variant="ghost" size="sm" onClick={signOut}><LogOut className="mr-2 h-4 w-4" />{t("portal.signOut")}</Button>
      </div>
      {!child && (
        <div className="space-y-3">
          {list.length === 0 && !children.isLoading && <p className="py-10 text-center text-muted-foreground">{t("portal.noChildren")}</p>}
          {list.map((c) => (
            <button key={c.student_id} type="button" onClick={() => setSelected(c.student_id)}
              className="flex w-full items-center justify-between rounded-xl border bg-card p-5 text-left">
              <div>
                <div className="text-lg font-semibold">{c.full_name}</div>
                <div className="text-muted-foreground">{[c.class_name, c.school_name].filter(Boolean).join(" · ")}</div>
                <div className={`mt-1 font-medium ${c.balance > 0 ? "text-destructive" : "text-primary"}`}>
                  {c.balance > 0 ? t("portal.owes", { amount: formatCurrency(c.balance, c.currency) }) : t("portal.paidUp")}
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-muted-foreground" />
            </button>
          ))}
        </div>
      )}
      {child && <ChildView child={child} />}
    </div>
  );
}

type Account = {
  student: { id: string; full_name: string; class_name: string | null; student_code: string | null };
  school: { name: string; phone: string | null; currency: string };
  fees: { id: string; kind: string; term: string | null; description: string | null; amount: number; due_date: string | null; date: string }[];
  payments: { id: string; amount: number; method: string; receipt_no: string | null; paid_on: string; account: string | null; created_at: string }[];
};

function ChildView({ child }: { child: Child }) {
  const { t } = useTranslation();
  const acc = useQuery({
    queryKey: ["parent-child", child.student_id],
    queryFn: async (): Promise<Account> => {
      const { data, error } = await db.rpc("parent_child_account", { _student_id: child.student_id });
      if (error) throw error;
      return data;
    },
  });
  const a = acc.data;
  const cur = child.currency;
  const rows = a ? [
    ...a.fees.map((f) => ({ date: f.date.slice(0, 10), label: [f.description || t(`portal.kind.${f.kind}`, f.kind), f.term].filter(Boolean).join(" · "), charge: f.kind === "discount" ? -f.amount : f.amount, paid: 0 })),
    ...a.payments.map((p) => ({ date: p.paid_on, label: `${t("portal.payment")}${p.receipt_no ? " · " + p.receipt_no : ""}`, charge: 0, paid: p.amount })),
  ].sort((x, y) => x.date.localeCompare(y.date)) : [];
  let run = 0;
  const statement = rows.map((r) => ({ ...r, balance: (run += r.charge - r.paid) }));
  const totalCharged = rows.reduce((s, r) => s + r.charge, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paid, 0);

  function statementPdf() {
    if (!a) return;
    const doc = new jsPDF();
    doc.setFontSize(16); doc.text(a.school.name, 14, 18);
    doc.setFontSize(12); doc.text(t("portal.statement"), 14, 26);
    doc.setFontSize(10);
    doc.text(`${a.student.full_name}${a.student.class_name ? " — " + a.student.class_name : ""}${a.student.student_code ? " · " + a.student.student_code : ""}`, 14, 33);
    doc.text(new Date().toLocaleDateString(), 196, 18, { align: "right" });
    autoTable(doc, {
      startY: 40,
      head: [[t("portal.date"), t("portal.item"), t("portal.charged"), t("portal.paid"), t("portal.balance")]],
      body: statement.map((r) => [r.date, r.label, r.charge ? formatCurrency(r.charge, cur) : "", r.paid ? formatCurrency(r.paid, cur) : "", formatCurrency(r.balance, cur)]),
      foot: [["", t("portal.total"), formatCurrency(totalCharged, cur), formatCurrency(totalPaid, cur), formatCurrency(totalCharged - totalPaid, cur)]],
    });
    doc.save(`statement-${a.student.full_name.replace(/\s+/g, "-")}.pdf`);
  }
  function receiptPdf(p: Account["payments"][number]) {
    if (!a) return;
    const doc = new jsPDF({ format: "a5" });
    doc.setFontSize(15); doc.text(a.school.name, 74, 16, { align: "center" });
    if (a.school.phone) { doc.setFontSize(9); doc.text(a.school.phone, 74, 22, { align: "center" }); }
    doc.setFontSize(13); doc.text(t("portal.receipt"), 74, 32, { align: "center" });
    autoTable(doc, {
      startY: 38, theme: "plain",
      body: [
        [t("portal.receiptNo"), p.receipt_no || p.id.slice(0, 8).toUpperCase()],
        [t("portal.student"), a.student.full_name],
        [t("portal.class"), a.student.class_name || "—"],
        [t("portal.date"), p.paid_on],
        [t("portal.method"), t(`payment.${p.method}`, p.method)],
        ...(p.account ? [[t("portal.account"), p.account]] : []),
        [t("portal.amount"), formatCurrency(p.amount, cur)],
      ],
    });
    doc.save(`receipt-${p.receipt_no || p.id.slice(0, 8)}.pdf`);
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">{child.full_name}</h2>
        <p className="text-muted-foreground">{[child.class_name, child.student_code, child.school_name].filter(Boolean).join(" · ")}</p>
      </div>
      <Tabs defaultValue="fees">
        <TabsList className="flex h-auto w-full flex-wrap">
          <TabsTrigger value="fees" className="flex-1">{t("portal.tabs.fees")}</TabsTrigger>
          <TabsTrigger value="attendance" className="flex-1">{t("portal.tabs.attendance")}</TabsTrigger>
          <TabsTrigger value="results" className="flex-1">{t("portal.tabs.results")}</TabsTrigger>
          <TabsTrigger value="comments" className="flex-1">{t("portal.tabs.comments")}</TabsTrigger>
          <TabsTrigger value="receipts" className="flex-1">{t("portal.tabs.receipts")}</TabsTrigger>
        </TabsList>
        <TabsContent value="fees" className="space-y-4 pt-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label={t("portal.charged")} value={formatCurrency(totalCharged, cur)} />
            <Stat label={t("portal.paid")} value={formatCurrency(totalPaid, cur)} />
            <Stat label={t("portal.balance")} value={formatCurrency(totalCharged - totalPaid, cur)} strong />
          </div>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{t("portal.statement")}</h3>
            <Button variant="outline" onClick={statementPdf} disabled={!a}><Download className="mr-2 h-4 w-4" />{t("portal.download")}</Button>
          </div>
          {statement.length === 0 && <p className="text-muted-foreground">{t("portal.nothingYet")}</p>}
          <div className="space-y-2">
            {statement.map((r, i) => (
              <div key={i} className="rounded-lg border p-4">
                <div className="flex justify-between gap-3"><span className="font-medium">{r.label}</span>
                  <span className={r.paid ? "text-primary" : ""}>{r.paid ? "−" + formatCurrency(r.paid, cur) : formatCurrency(r.charge, cur)}</span></div>
                <div className="mt-1 flex justify-between text-sm text-muted-foreground"><span>{r.date}</span><span>{t("portal.balance")}: {formatCurrency(r.balance, cur)}</span></div>
              </div>
            ))}
          </div>
        </TabsContent>
        {(["attendance", "results", "comments"] as const).map((k) => (
          <TabsContent key={k} value={k}><p className="py-10 text-center text-muted-foreground">{t("portal.notShared")}</p></TabsContent>
        ))}
        <TabsContent value="receipts" className="space-y-2 pt-2">
          {(a?.payments ?? []).length === 0 && <p className="py-10 text-center text-muted-foreground">{t("portal.nothingYet")}</p>}
          {(a?.payments ?? []).slice().reverse().map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border p-4">
              <div>
                <div className="font-medium">{formatCurrency(p.amount, cur)}</div>
                <div className="text-sm text-muted-foreground">{p.paid_on} · {t(`payment.${p.method}`, p.method)}{p.receipt_no ? ` · ${p.receipt_no}` : ""}</div>
              </div>
              <Button variant="outline" onClick={() => receiptPdf(p)}><Download className="mr-2 h-4 w-4" />{t("portal.receipt")}</Button>
            </div>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={`mt-1 text-xl ${strong ? "font-bold" : "font-semibold"}`}>{value}</div>
    </div>
  );
}
