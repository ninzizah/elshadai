import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LanguageSwitcher } from "@/components/language-switcher";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Church,
  ClipboardList,
  CreditCard,
  Globe,
  GraduationCap,
  Hammer,
  Handshake,
  History,
  Languages,
  Menu,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Store,
  Users,
  Wallet,
} from "lucide-react";

const CONTACT_EMAIL = "info@elshadai.app";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Elshadai — One Platform for Your Organization" },
      {
        name: "description",
        content:
          "Elshadai helps businesses, schools, churches, construction teams and cooperatives in Rwanda and Burundi manage operations, finances, people and reporting in one platform.",
      },
      { property: "og:title", content: "Elshadai — One Platform for Your Organization" },
      {
        property: "og:description",
        content:
          "Manage operations, finances, people, inventory and daily activities from one centralized platform.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function HomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setReady(true);
        return;
      }
      setHasSession(true);
      const { data: biz } = await supabase.from("businesses").select("onboarded").maybeSingle();
      const staffOf = biz
        ? null
        : (
            await (supabase.rpc as (fn: string) => Promise<{ data: string | null }>)(
              "current_business_id",
            )
          ).data;
      if (staffOf) navigate({ to: "/dashboard", replace: true });
      else if (!biz || !biz.onboarded) navigate({ to: "/onboarding", replace: true });
      else navigate({ to: "/dashboard", replace: true });
    })();
  }, [navigate]);

  if (!ready && hasSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="text-sm text-muted-foreground">{t("common.loading")}</div>
      </div>
    );
  }
  if (!ready) return <div className="min-h-screen bg-background" />;

  const navItems = [
    { label: t("home.nav.home"), id: "home" },
    { label: t("home.nav.solutions"), id: "solutions" },
    { label: t("home.nav.features"), id: "features" },
    { label: t("home.nav.industries"), id: "industries" },
    { label: t("home.nav.about"), id: "about" },
  ];

  const go = (id: string) => {
    setMobileOpen(false);
    scrollToId(id);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main id="home">
        <Hero
          t={t}
          navItems={navItems}
          go={go}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
        />
        <TrustSection t={t} />
        <SolutionsSection t={t} />
        <FeaturesSection t={t} />
        <HowItWorks t={t} />
        <RegionalSection t={t} />
        <WhySection t={t} />
        <FaqSection t={t} />
        <FinalCta t={t} />
      </main>
      <Footer t={t} onNavigate={go} />
    </div>
  );
}

type T = (key: string) => string;

function SectionEyebrow({ children }: { children: ReactNode }) {
  return <p className="text-sm font-semibold tracking-wide text-primary">{children}</p>;
}

function Hero({
  t,
  navItems,
  go,
  mobileOpen,
  setMobileOpen,
}: {
  t: T;
  navItems: { label: string; id: string }[];
  go: (id: string) => void;
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
}) {
  return (
    <section className="overflow-hidden bg-[linear-gradient(180deg,oklch(0.975_0.012_75)_0%,oklch(0.992_0.004_85)_55%,oklch(0.985_0.008_85)_100%)]">
      <div className="px-4 pt-5 sm:px-6 lg:px-8">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between rounded-2xl border border-border/70 bg-background/95 px-4 py-3 shadow-sm backdrop-blur sm:px-6">
          <button
            onClick={() => go("home")}
            className="flex items-center gap-2.5"
            aria-label={t("app.name")}
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Store className="h-5 w-5" />
            </div>
            <span className="text-base font-semibold tracking-tight text-foreground sm:text-[17px]">
              {t("app.name")}
            </span>
          </button>

          <nav className="hidden items-center gap-7 lg:flex" aria-label="Primary">
            {navItems.map((n) => (
              <button
                key={n.id}
                onClick={() => go(n.id)}
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {n.label}
              </button>
            ))}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <LanguageSwitcher />
            <Button asChild variant="ghost" className="text-foreground/80 hover:text-foreground">
              <Link to="/auth" search={{ mode: "signin" }}>
                {t("home.signIn")}
              </Link>
            </Button>
            <Button asChild className="rounded-xl px-5">
              <Link to="/auth" search={{ mode: "signup" }}>
                {t("home.getStarted")}
              </Link>
            </Button>
          </div>

          <div className="flex items-center gap-2 lg:hidden">
            <LanguageSwitcher />
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Open menu" className="rounded-xl">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-[300px] p-0">
                <div className="flex h-full flex-col">
                  <div className="border-b px-5 py-4">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                        <Store className="h-4 w-4" />
                      </div>
                      <span className="font-semibold">{t("app.name")}</span>
                    </div>
                  </div>
                  <nav className="flex flex-1 flex-col px-3 py-4">
                    {navItems.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => go(n.id)}
                        className="rounded-md px-3 py-3 text-left text-sm font-medium text-foreground/80 hover:bg-muted/30"
                      >
                        {n.label}
                      </button>
                    ))}
                  </nav>
                  <div className="space-y-3 border-t p-5">
                    <Button asChild variant="outline" className="w-full">
                      <Link
                        to="/auth"
                        search={{ mode: "signin" }}
                        onClick={() => setMobileOpen(false)}
                      >
                        {t("home.signIn")}
                      </Link>
                    </Button>
                    <Button asChild className="w-full">
                      <Link
                        to="/auth"
                        search={{ mode: "signup" }}
                        onClick={() => setMobileOpen(false)}
                      >
                        {t("home.getStarted")}
                      </Link>
                    </Button>
                  </div>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 pt-12 sm:px-6 sm:pt-16 lg:px-8 lg:pt-20">
        <div className="mx-auto max-w-4xl text-center">
          <h1 className="mx-auto max-w-4xl text-4xl font-bold leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            <span className="block">{t("home.hero.headline1")}</span>
            <span className="block">{t("home.hero.headline2")}</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
            {t("home.hero.sub")}
          </p>
          <div className="mt-9 flex justify-center">
            <Button
              size="lg"
              className="h-12 rounded-xl px-8 text-[15px]"
              onClick={() => scrollToId("solutions")}
            >
              {t("home.hero.ctaPrimary")}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="relative mx-auto mt-12 max-w-[1280px] sm:mt-16">
          <HeroPreview t={t} />
        </div>
      </div>
    </section>
  );
}

function HeroPreview({ t }: { t: T }) {
  return (
    <div className="relative mx-auto w-full">
      <div className="relative mx-auto w-full sm:w-[94%]">
        <DesktopPreview t={t} />
        <div className="absolute -right-1 -top-5 z-20 hidden w-[28%] sm:block md:-top-8 md:right-[1%] md:w-[27%] lg:-top-10 lg:right-[2%] lg:w-[25%]">
          <MobilePreview t={t} />
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[oklch(0.985_0.008_85)] to-transparent sm:h-32" />
      </div>
      <div className="mx-auto mt-6 w-full max-w-[280px] px-1 sm:hidden">
        <MobilePreview t={t} />
      </div>
    </div>
  );
}

function DesktopPreview({ t }: { t: T }) {
  const bars = [38, 56, 44, 72, 60, 82, 66];
  const nav = [
    t("home.preview.nav.overview"),
    t("home.preview.nav.sales"),
    t("home.preview.nav.inventory"),
    t("home.preview.nav.expenses"),
    t("home.preview.nav.reports"),
  ];
  const rows = [
    {
      name: "Sales / POS",
      type: t("home.preview.rowSale"),
      amount: "RWF 12,000",
      status: t("home.preview.statusDone"),
    },
    {
      name: "Office supplies",
      type: t("home.preview.rowExpense"),
      amount: "RWF 5,000",
      status: t("home.preview.statusDone"),
    },
    {
      name: "Stock purchase",
      type: t("home.preview.rowSale"),
      amount: "RWF 24,500",
      status: t("home.preview.statusPending"),
    },
  ];
  return (
    <div className="overflow-hidden rounded-[1.25rem] border border-border bg-background shadow-[0_18px_50px_-20px_rgba(0,0,0,0.22)]">
      <div className="flex items-center justify-between gap-4 border-b border-border bg-muted/30 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Store className="h-4 w-4" />
          </div>
          <span className="truncate text-sm font-semibold text-foreground">{t("app.name")}</span>
        </div>
        <div className="hidden items-center gap-6 md:flex">
          {nav.map((label, i) => (
            <span
              key={label}
              className={
                "text-xs font-medium " + (i === 0 ? "text-foreground" : "text-muted-foreground")
              }
            >
              {label}
            </span>
          ))}
        </div>
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
          E
        </div>
      </div>
      <div className="max-h-[520px] overflow-hidden p-4 sm:max-h-[620px] sm:p-6 lg:max-h-[700px] lg:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-lg font-semibold tracking-tight text-foreground">
              {t("home.preview.title")}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{t("home.preview.subtitle")}</p>
          </div>
          <div className="hidden rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground sm:block">
            {t("home.preview.days")}
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <MockMetric label={t("home.preview.revenue")} value="RWF 245,000" delta="+12%" positive />
          <MockMetric
            label={t("home.preview.expenses")}
            value="RWF 68,500"
            delta="-4%"
            positive={false}
          />
          <MockMetric label={t("home.preview.sales")} value="38" delta="+6" positive />
          <MockMetric
            label={t("home.preview.stock")}
            value="3"
            delta={t("home.preview.low")}
            positive={false}
            warn
          />
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <div className="rounded-xl border border-border bg-background p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-foreground">{t("home.preview.activity")}</p>
              <p className="text-xs text-muted-foreground">{t("home.preview.days")}</p>
            </div>
            <div className="mt-5 flex h-36 items-end gap-2 sm:h-44 sm:gap-3">
              {bars.map((h, i) => (
                <div key={i} className="flex h-full flex-1 items-end">
                  <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${h}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-3 flex justify-between gap-1 text-[10px] text-muted-foreground sm:text-[11px]">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <span key={d} className="w-full text-center">
                  {d}
                </span>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-background p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-foreground">{t("home.preview.recent")}</p>
              <p className="text-xs text-muted-foreground">{t("home.preview.today")}</p>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[260px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="pb-2 font-medium">{t("home.preview.colItem")}</th>
                    <th className="pb-2 font-medium">{t("home.preview.colType")}</th>
                    <th className="pb-2 text-right font-medium">{t("home.preview.colAmount")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.name} className="border-b border-border/60 last:border-0">
                      <td className="py-3 pr-2">
                        <p className="font-medium text-foreground">{row.name}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{row.status}</p>
                      </td>
                      <td className="py-3 pr-2 text-muted-foreground">{row.type}</td>
                      <td className="py-3 text-right font-medium text-foreground">{row.amount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MobilePreview({ t }: { t: T }) {
  return (
    <div className="overflow-hidden rounded-[2.2rem] border border-border bg-background shadow-[0_24px_60px_-24px_rgba(0,0,0,0.30)]">
      <div className="border-b border-border bg-muted/30 px-4 pb-3 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] text-muted-foreground">{t("app.name")}</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground">
              {t("home.preview.mobileTitle")}
            </p>
          </div>
          <img
            src="/avatar-man.svg"
            alt="Profile"
            className="h-9 w-9 rounded-full border border-border object-cover"
          />
        </div>
      </div>
      <div className="space-y-3 p-4 pb-5">
        <div className="rounded-xl bg-primary p-4 text-primary-foreground">
          <p className="text-[10px] text-primary-foreground/75">{t("home.preview.revenue")}</p>
          <p className="mt-1.5 text-xl font-semibold tracking-tight">RWF 245,000</p>
          <p className="mt-2 text-[10px] text-primary-foreground/75">
            +12% {t("home.preview.thisWeek")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-border p-3">
            <p className="text-[10px] text-muted-foreground">{t("home.preview.expenses")}</p>
            <p className="mt-1.5 text-sm font-semibold text-foreground">68,500</p>
          </div>
          <div className="rounded-xl border border-border p-3">
            <p className="text-[10px] text-muted-foreground">{t("home.preview.sales")}</p>
            <p className="mt-1.5 text-sm font-semibold text-foreground">38</p>
          </div>
        </div>
        <div className="rounded-xl border border-border p-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-foreground">{t("home.preview.activity")}</p>
            <p className="text-[10px] text-muted-foreground">{t("home.preview.days")}</p>
          </div>
          <div className="mt-3 flex h-24 items-end gap-1.5">
            {[35, 52, 44, 68, 58, 76, 62].map((h, i) => (
              <div key={i} className="flex h-full flex-1 items-end">
                <div className="w-full rounded-sm bg-primary/75" style={{ height: `${h}%` }} />
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-border p-3">
          <p className="text-[10px] font-medium text-muted-foreground">
            {t("home.preview.recent")}
          </p>
          <div className="mt-2 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-foreground/80">Sales / POS</span>
              <span className="font-medium text-foreground">12,000</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-foreground/80">Stock</span>
              <span className="font-medium text-foreground">24,500</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MockMetric({
  label,
  value,
  delta,
  positive,
  warn,
}: {
  label: string;
  value: string;
  delta: string;
  positive: boolean;
  warn?: boolean;
}) {
  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-base font-semibold tracking-tight text-foreground sm:text-lg">
        {value}
      </p>
      <p
        className={
          "mt-2 text-xs font-medium " +
          (warn ? "text-destructive" : positive ? "text-primary" : "text-muted-foreground")
        }
      >
        {delta}
      </p>
    </div>
  );
}

function TrustSection({ t }: { t: T }) {
  const items = [
    {
      icon: Building2,
      title: t("home.value.centralized.title"),
      desc: t("home.value.centralized.desc"),
    },
    {
      icon: BarChart3,
      title: t("home.value.visibility.title"),
      desc: t("home.value.visibility.desc"),
    },
    { icon: ShieldCheck, title: t("home.value.access.title"), desc: t("home.value.access.desc") },
  ];
  return (
    <section className="border-b border-border bg-background">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <SectionEyebrow>{t("home.value.eyebrow")}</SectionEyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {t("home.value.title")}
          </h2>
          <p className="mt-4 text-lg leading-8 text-muted-foreground">{t("home.value.sub")}</p>
        </div>
        <div className="mt-12 grid gap-8 md:grid-cols-3">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <div key={it.title} className="border-t border-border pt-6">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-lg font-semibold text-foreground">{it.title}</h3>
                <p className="mt-2 text-sm leading-7 text-muted-foreground">{it.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function SolutionsSection({ t }: { t: T }) {
  const cards = [
    {
      icon: Store,
      title: t("home.solutions.business.title"),
      desc: t("home.solutions.business.desc"),
    },
    {
      icon: GraduationCap,
      title: t("home.solutions.school.title"),
      desc: t("home.solutions.school.desc"),
    },
    {
      icon: Church,
      title: t("home.solutions.church.title"),
      desc: t("home.solutions.church.desc"),
    },
    {
      icon: Hammer,
      title: t("home.solutions.construction.title"),
      desc: t("home.solutions.construction.desc"),
    },
    {
      icon: Handshake,
      title: t("home.solutions.cooperative.title"),
      desc: t("home.solutions.cooperative.desc"),
    },
  ];
  return (
    <section id="solutions" className="scroll-mt-20 border-b border-border bg-muted/30">
      <div id="industries" />
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <SectionEyebrow>{t("home.solutions.eyebrow")}</SectionEyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {t("home.solutions.title")}
          </h2>
          <p className="mt-4 text-lg leading-8 text-muted-foreground">{t("home.solutions.sub")}</p>
        </div>
        <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <Card
                key={c.title}
                className="group border-border bg-background shadow-sm transition-shadow hover:shadow-md"
              >
                <CardContent className="flex h-full flex-col p-6">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-base font-semibold text-foreground">{c.title}</h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{c.desc}</p>
                  <button
                    onClick={() => scrollToId("features")}
                    className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-primary hover:text-primary/80"
                  >
                    {t("home.solutions.explore")}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function FeaturesSection({ t }: { t: T }) {
  const features = [
    {
      icon: ShoppingCart,
      title: t("home.features.sales.title"),
      desc: t("home.features.sales.desc"),
    },
    {
      icon: Package,
      title: t("home.features.inventory.title"),
      desc: t("home.features.inventory.desc"),
    },
    {
      icon: Wallet,
      title: t("home.features.finance.title"),
      desc: t("home.features.finance.desc"),
    },
    {
      icon: CalendarCheck,
      title: t("home.features.staff.title"),
      desc: t("home.features.staff.desc"),
    },
    {
      icon: CreditCard,
      title: t("home.features.payroll.title"),
      desc: t("home.features.payroll.desc"),
    },
    { icon: Boxes, title: t("home.features.assets.title"), desc: t("home.features.assets.desc") },
    {
      icon: BarChart3,
      title: t("home.features.reports.title"),
      desc: t("home.features.reports.desc"),
    },
    {
      icon: ClipboardList,
      title: t("home.features.purchases.title"),
      desc: t("home.features.purchases.desc"),
    },
    { icon: History, title: t("home.features.audit.title"), desc: t("home.features.audit.desc") },
  ];
  return (
    <section id="features" className="scroll-mt-20 border-b border-border bg-background">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <SectionEyebrow>{t("home.features.eyebrow")}</SectionEyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {t("home.features.title")}
          </h2>
          <p className="mt-4 text-lg leading-8 text-muted-foreground">{t("home.features.sub")}</p>
        </div>
        <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="flex gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/30 text-primary">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-foreground">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{f.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function HowItWorks({ t }: { t: T }) {
  const steps = [
    { n: "01", title: t("home.how.s1.title"), desc: t("home.how.s1.desc") },
    { n: "02", title: t("home.how.s2.title"), desc: t("home.how.s2.desc") },
    { n: "03", title: t("home.how.s3.title"), desc: t("home.how.s3.desc") },
  ];
  return (
    <section className="border-b border-border bg-muted/30">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <SectionEyebrow>{t("home.how.eyebrow")}</SectionEyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {t("home.how.title")}
          </h2>
        </div>
        <div className="mt-12 grid gap-8 lg:grid-cols-3">
          {steps.map((s) => (
            <div
              key={s.n}
              className="relative rounded-2xl border border-border bg-background p-7 shadow-sm"
            >
              <span className="text-sm font-bold tracking-wider text-primary">{s.n}</span>
              <h3 className="mt-4 text-xl font-semibold text-foreground">{s.title}</h3>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function RegionalSection({ t }: { t: T }) {
  const items = [
    {
      icon: Languages,
      title: t("home.region.languages.title"),
      desc: t("home.region.languages.desc"),
    },
    {
      icon: Globe,
      title: t("home.region.currencies.title"),
      desc: t("home.region.currencies.desc"),
    },
    { icon: Building2, title: t("home.region.orgs.title"), desc: t("home.region.orgs.desc") },
  ];
  return (
    <section
      id="about"
      className="scroll-mt-20 border-b border-border bg-primary text-primary-foreground"
    >
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8 lg:py-20">
        <div>
          <p className="text-sm font-semibold tracking-wide text-primary-foreground/75">
            {t("home.region.eyebrow")}
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
            {t("home.region.title")}
          </h2>
          <p className="mt-5 max-w-xl text-lg leading-8 text-primary-foreground/80">
            {t("home.region.sub")}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {[
              "Rwanda",
              "Burundi",
              "English",
              "Français",
              "Kinyarwanda",
              "Kiswahili",
              "RWF",
              "BIF",
            ].map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-primary-foreground/15 bg-primary-foreground/10 px-3 py-1.5 text-xs font-medium text-primary-foreground/90"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
        <div className="grid gap-4">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <div
                key={it.title}
                className="flex gap-4 rounded-xl border border-primary-foreground/10 bg-primary-foreground/5 p-5"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-foreground/10 text-primary-foreground/90">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-primary-foreground">{it.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-primary-foreground/75">{it.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function WhySection({ t }: { t: T }) {
  const points = [
    t("home.why.p1"),
    t("home.why.p2"),
    t("home.why.p3"),
    t("home.why.p4"),
    t("home.why.p5"),
  ];
  return (
    <section className="border-b border-border bg-background">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8 lg:py-20">
        <div>
          <SectionEyebrow>{t("home.why.eyebrow")}</SectionEyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {t("home.why.title")}
          </h2>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">{t("home.why.sub")}</p>
          <ul className="mt-8 space-y-4">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-3 text-sm leading-6 text-foreground/80">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-border bg-muted/30 p-6 shadow-sm">
          <div className="rounded-xl border border-border bg-background p-5">
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div>
                <p className="text-sm font-semibold text-foreground">{t("home.why.panel.title")}</p>
                <p className="text-xs text-muted-foreground">{t("home.why.panel.sub")}</p>
              </div>
              <span className="rounded-md bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                {t("home.why.panel.badge")}
              </span>
            </div>
            <div className="mt-4 space-y-3">
              {[
                { label: t("home.why.panel.row1"), value: t("home.why.panel.row1v") },
                { label: t("home.why.panel.row2"), value: t("home.why.panel.row2v") },
                { label: t("home.why.panel.row3"), value: t("home.why.panel.row3v") },
                { label: t("home.why.panel.row4"), value: t("home.why.panel.row4v") },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-4 rounded-lg border border-border/60 px-4 py-3"
                >
                  <span className="text-sm text-foreground/80">{row.label}</span>
                  <span className="text-sm font-medium text-foreground">{row.value}</span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-[11px] text-muted-foreground/70">
              {t("home.preview.disclaimer")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function FaqSection({ t }: { t: T }) {
  const faqs = [
    { q: t("home.faq.q1"), a: t("home.faq.a1") },
    { q: t("home.faq.q2"), a: t("home.faq.a2") },
    { q: t("home.faq.q3"), a: t("home.faq.a3") },
    { q: t("home.faq.q4"), a: t("home.faq.a4") },
    { q: t("home.faq.q5"), a: t("home.faq.a5") },
    { q: t("home.faq.q6"), a: t("home.faq.a6") },
    { q: t("home.faq.q7"), a: t("home.faq.a7") },
  ];
  return (
    <section id="faq" className="scroll-mt-20 border-b border-border bg-muted/30">
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="text-center">
          <SectionEyebrow>{t("home.faq.eyebrow")}</SectionEyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {t("home.faq.title")}
          </h2>
          <p className="mt-4 text-lg leading-8 text-muted-foreground">{t("home.faq.sub")}</p>
        </div>
        <Accordion
          type="single"
          collapsible
          className="mt-10 rounded-2xl border border-border bg-background px-6 shadow-sm"
        >
          {faqs.map((f, i) => (
            <AccordionItem key={f.q} value={`faq-${i}`} className="border-border">
              <AccordionTrigger className="py-5 text-left text-[15px] font-medium text-foreground hover:no-underline">
                {f.q}
              </AccordionTrigger>
              <AccordionContent className="pb-5 pr-6 text-sm leading-7 text-muted-foreground">
                {f.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

function FinalCta({ t }: { t: T }) {
  return (
    <section className="bg-background">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="rounded-3xl border border-primary/20 bg-primary px-6 py-10 text-primary-foreground sm:px-10 sm:py-12 lg:flex lg:items-center lg:justify-between lg:gap-10">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{t("home.cta.title")}</h2>
            <p className="mt-4 text-lg leading-8 text-primary-foreground/80">{t("home.cta.sub")}</p>
          </div>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row lg:mt-0 lg:shrink-0">
            <Button
              asChild
              size="lg"
              variant="secondary"
              className="h-12 bg-background px-7 text-primary hover:bg-background/90"
            >
              <Link to="/auth" search={{ mode: "signup" }}>
                {t("home.getStarted")}
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 border-primary-foreground/30 bg-transparent px-7 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            >
              <Link to="/auth" search={{ mode: "signin" }}>
                {t("home.signIn")}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Footer({ t, onNavigate }: { t: T; onNavigate: (id: string) => void }) {
  return (
    <footer className="border-t border-border bg-muted/30">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Store className="h-5 w-5" />
              </div>
              <span className="text-lg font-semibold text-foreground">{t("app.name")}</span>
            </div>
            <p className="mt-4 max-w-sm text-sm leading-7 text-muted-foreground">
              {t("home.footer.desc")}
            </p>
            <p className="mt-4 text-sm text-muted-foreground">
              <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-foreground">
                {CONTACT_EMAIL}
              </a>
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">{t("home.footer.platform")}</p>
            <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
              <li>
                <button onClick={() => onNavigate("features")} className="hover:text-foreground">
                  {t("home.nav.features")}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate("solutions")} className="hover:text-foreground">
                  {t("home.nav.solutions")}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate("industries")} className="hover:text-foreground">
                  {t("home.nav.industries")}
                </button>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">{t("home.footer.organization")}</p>
            <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
              <li>
                <button onClick={() => onNavigate("about")} className="hover:text-foreground">
                  {t("home.nav.about")}
                </button>
              </li>
              <li>
                <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-foreground">
                  {t("home.footer.contact")}
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">{t("home.footer.account")}</p>
            <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
              <li>
                <Link to="/auth" search={{ mode: "signin" }} className="hover:text-foreground">
                  {t("home.signIn")}
                </Link>
              </li>
              <li>
                <Link to="/auth" search={{ mode: "signup" }} className="hover:text-foreground">
                  {t("home.getStarted")}
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-border pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center">
          <p>
            © {new Date().getFullYear()} {t("app.name")}. {t("home.footer.rights")}
          </p>
          <div className="flex items-center gap-5">
            <span>{t("home.footer.privacy")}</span>
            <span>{t("home.footer.terms")}</span>
          </div>
        </div>
        <p className="mt-4 text-xs text-muted-foreground/70">{t("home.footer.legalNote")}</p>
      </div>
    </footer>
  );
}
