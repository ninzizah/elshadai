import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useBakeryMode } from "@/hooks/useBakeryMode";
import { Home, Croissant, MoreHorizontal, Church as ChurchIcon } from "lucide-react";

import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness, useOrgType } from "@/hooks/useBusiness";
import { LanguageSwitcher } from "@/components/language-switcher";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Receipt,
  BarChart3,
  History,
  Settings,
  LogOut,
  Menu,
  Store,
  Users,
} from "lucide-react";
import {
  Truck,
  ChefHat,
  UserCog,
  FileClock,
  CalendarCheck,
  BookOpen,
  CupSoda,
  UtensilsCrossed,
  Wheat,
  Landmark,
  Boxes,
  Factory,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { ORG_CONFIG, orgAllows, orgTypeOf } from "@/lib/org-types";
import { Shield } from "lucide-react";
import { hasProductionModule, hasServiceModule } from "@/lib/business-types";
import {
  GraduationCap,
  Wallet,
  HardHat,
  BadgeDollarSign,
  Handshake,
  Coins,
  Sprout,
  HandCoins,
} from "lucide-react";
import { useMe } from "@/hooks/useDepartments";
import { ForcePasswordChange } from "@/components/force-password-change";
import { Palette, BookUser, CalendarDays } from "lucide-react";
import { useApplyChurchTheme, useChurchBranding, useThemePrefs } from "@/hooks/useChurchTheme";

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard; group: string };

/** The five screens a bakery lives in, in order. */
const BAKERY_PRIMARY = ["/bakery", "/sales", "/production", "/ingredients", "/recipes"];

function useNav(): NavItem[] {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const bakery = useBakeryMode();
  const showProduction = hasProductionModule(business?.business_types as string[] | undefined);
  const showService = hasServiceModule(business?.business_types as string[] | undefined);
  const isManager = me?.isOwner || me?.isManager;
  const { org } = useOrgType();
  const items: NavItem[] = [
    { to: "/bakery", label: t("bakery.home"), icon: Home, group: "bakery" },
    { to: "/school", label: t("school.home"), icon: GraduationCap, group: "school" },
    { to: "/students", label: t("school.nav.students"), icon: Users, group: "school" },
    { to: "/school-purchases", label: t("school.nav.purchases"), icon: Truck, group: "school" },
    { to: "/school-budget", label: t("school.nav.budget"), icon: Wallet, group: "school" },
    { to: "/payroll", label: t("payroll.nav"), icon: BadgeDollarSign, group: "school" },
    { to: "/school-parents", label: t("parents.nav"), icon: Users, group: "school" },
    { to: "/bank-reconciliation", label: t("bankrec.nav"), icon: Landmark, group: "school" },
    { to: "/construction", label: t("construction.title"), icon: HardHat, group: "construction" },
    { to: "/church", label: t("church.home"), icon: ChurchIcon, group: "church" },
    { to: "/church-services", label: t("church.services.nav"), icon: Users, group: "church" },
    { to: "/church-people", label: t("church.people.nav"), icon: BookUser, group: "church" },
    {
      to: "/church-activities",
      label: t("church.activities.nav"),
      icon: CalendarDays,
      group: "church",
    },
    { to: "/church-worship", label: t("worship.nav"), icon: BookOpen, group: "church" },
    { to: "/church-appearance", label: t("appearance.nav"), icon: Palette, group: "church" },
    { to: "/cooperative", label: t("cooperative.title"), icon: Handshake, group: "cooperative" },
    {
      to: "/cooperative/members",
      label: t("cooperative.members"),
      icon: Users,
      group: "cooperative",
    },
    {
      to: "/cooperative/shares",
      label: t("cooperative.shares"),
      icon: Coins,
      group: "cooperative",
    },
    {
      to: "/cooperative/agri",
      label: t("cooperative.agri"),
      icon: Sprout,
      group: "cooperative",
    },
    {
      to: "/cooperative/production",
      label: t("cooperative.production"),
      icon: Factory,
      group: "cooperative",
    },
    {
      to: "/cooperative/governance",
      label: t("cooperative.governance"),
      icon: CalendarCheck,
      group: "cooperative",
    },
    {
      to: "/cooperative/payments",
      label: t("cooperative.payments"),
      icon: HandCoins,
      group: "cooperative",
    },
    {
      to: "/construction-suppliers",
      label: t("construction.suppliers.title"),
      icon: Truck,
      group: "construction",
    },
    { to: "/dashboard", label: t("nav.dashboard"), icon: LayoutDashboard, group: "sell" },
    { to: "/sales", label: t("nav.sales"), icon: ShoppingCart, group: "sell" },

    { to: "/inventory", label: t("nav.inventory"), icon: Package, group: "stock" },
    { to: "/purchases", label: t("nav.purchases"), icon: Truck, group: "stock" },
    { to: "/production", label: t("nav.production"), icon: ChefHat, group: "stock" },
    { to: "/ingredients", label: t("nav.ingredients"), icon: Wheat, group: "stock" },
    { to: "/recipes", label: t("nav.recipes"), icon: BookOpen, group: "stock" },
    { to: "/beverages", label: t("nav.beverages"), icon: CupSoda, group: "stock" },
    { to: "/buffet", label: t("nav.buffet"), icon: UtensilsCrossed, group: "stock" },
    { to: "/expenses", label: t("nav.expenses"), icon: Receipt, group: "money" },
    { to: "/customers", label: t("nav.customers"), icon: Users, group: "money" },
    { to: "/reports", label: t("nav.reports"), icon: BarChart3, group: "money" },
    { to: "/finance", label: t("nav.finance"), icon: Landmark, group: "money" },
    { to: "/assets", label: t("nav.assets"), icon: Boxes, group: "business" },
    { to: "/staff", label: t("nav.staff"), icon: UserCog, group: "business" },
    { to: "/attendance", label: t("nav.attendance"), icon: CalendarCheck, group: "business" },
    { to: "/history", label: t("nav.history"), icon: History, group: "more" },
    { to: "/audit", label: t("nav.audit"), icon: FileClock, group: "more" },
    { to: "/settings", label: t("nav.settings"), icon: Settings, group: "more" },
  ];
  // Screens that only make sense for people who run the organisation (owner + manager).
  const MANAGER_ONLY = [
    "/purchases",
    "/reports",
    "/assets",
    "/staff",
    "/attendance",
    "/audit",
    "/settings",
    "/school",
    "/students",
    "/school-purchases",
    "/school-budget",
    "/payroll",
    "/school-parents",
    "/bank-reconciliation",
    "/construction-suppliers",
  ];
  const AUDITOR_SCREENS = ["/finance", "/reports", "/audit", "/history"];
  const filtered = items.filter((item) => {
    // The organisation type decides which modules exist at all.
    if (!orgAllows(org, item.to)) return false;
    if (me?.isAuditor) return AUDITOR_SCREENS.includes(item.to);
    if (item.to === "/bakery" && !bakery.isBakeryBusiness) return false;
    if (item.to === "/production" && !showProduction) return false;
    if (item.to === "/recipes" && !showProduction) return false;
    if (item.to === "/ingredients" && !showProduction) return false;
    if ((item.to === "/beverages" || item.to === "/beverage-sales") && !showService) return false;
    if ((item.to === "/buffet" || item.to === "/buffet-sales") && !showService) return false;

    if (item.to === "/finance" && me && !me.isOwner) return false;
    if (MANAGER_ONLY.includes(item.to) && me && !isManager) return false;
    // Bakery workers: the full dashboard is a manager's screen; Home replaces it.
    if (item.to === "/dashboard" && bakery.active && me && !isManager) return false;
    return true;
  });
  if (!bakery.active) return filtered.filter((i) => i.group !== "bakery");
  // Bakery Mode: the five primary screens first, everything else the role may use under "More".
  return filtered.map((i) => ({
    ...i,
    group: BAKERY_PRIMARY.includes(i.to) ? "bakery" : "more",
  }));
}

function useNavGroups() {
  return ORG_CONFIG[useOrgType().org].navGroups;
}

/**
 * Menus only hide screens; this sends anyone who types a hidden address
 * straight back to their home screen.
 */
function useAccessGuard(nav: NavItem[]) {
  const loc = useLocation();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const bakery = useBakeryMode();
  const { org, known } = useOrgType();
  const ready = !!me && known && !bakery.loading;
  const home = me?.isAuditor
    ? "/finance"
    : org === "business" && bakery.active
      ? "/bakery"
      : ORG_CONFIG[org].home;
  const allowed =
    !ready ||
    nav.some((i) => loc.pathname === i.to || loc.pathname.startsWith(i.to + "/")) ||
    (bakery.canSwitch && loc.pathname === "/bakery");
  useEffect(() => {
    if (ready && !allowed) navigate({ to: home, replace: true });
  }, [ready, allowed, home, navigate]);
  // First open lands on the organisation's own home, not the shop dashboard.
  const landed = useRef(false);
  useEffect(() => {
    if (!ready || landed.current) return;
    landed.current = true;
    if (loc.pathname === "/dashboard" && home !== "/dashboard")
      navigate({ to: home, replace: true });
  }, [ready, home, loc.pathname, navigate]);
}

function ModeSwitch({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const bakery = useBakeryMode();
  const navigate = useNavigate();
  if (!bakery.canSwitch) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full justify-start gap-3 text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      onClick={() => {
        const next = !bakery.fullMode;
        bakery.setFullMode(next);
        onNavigate?.();
        navigate({ to: next ? "/dashboard" : "/bakery" });
      }}
    >
      {bakery.fullMode ? (
        <Croissant className="h-4 w-4" />
      ) : (
        <LayoutDashboard className="h-4 w-4" />
      )}
      {bakery.fullMode ? t("bakery.switchToBakery") : t("bakery.switchToFull")}
    </Button>
  );
}

function BottomTabs({ onMore }: { onMore: () => void }) {
  const { t } = useTranslation();
  const nav = useNav();
  const loc = useLocation();
  const primary = nav.filter((i) => i.group === "bakery");
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 grid border-t bg-card md:hidden"
      style={{ gridTemplateColumns: `repeat(${primary.length + 1}, minmax(0, 1fr))` }}
      aria-label={t("bakery.home")}
    >
      {primary.map((item) => {
        const active = loc.pathname === item.to || loc.pathname.startsWith(item.to + "/");
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            className={cn(
              "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="h-5 w-5" />
            <span className="max-w-full truncate px-1">{item.label}</span>
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onMore}
        className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground"
      >
        <MoreHorizontal className="h-5 w-5" />
        <span>{t("nav.groups.more")}</span>
      </button>
    </nav>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const nav = useNav();
  const groups = useNavGroups();
  const loc = useLocation();
  const { data: isAdmin } = useIsAdmin();
  return (
    <nav className="flex flex-col gap-4 p-3">
      {groups.map((group) => {
        const items = nav.filter((i) => i.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group} className="flex flex-col gap-1">
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-sidebar-foreground/45">
              {t(`nav.groups.${group}`)}
            </div>
            {items.map((item) => {
              const active = loc.pathname === item.to || loc.pathname.startsWith(item.to + "/");
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onNavigate}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-sidebar-primary text-sidebar-primary-foreground"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        );
      })}
      {isAdmin && (
        <Link
          to="/admin"
          onClick={onNavigate}
          className={cn(
            "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors border-t border-sidebar-border pt-3",
            loc.pathname.startsWith("/admin")
              ? "bg-sidebar-primary text-sidebar-primary-foreground"
              : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          )}
        >
          <Shield className="h-4 w-4" /> {t("admin.title")}
        </Link>
      )}
    </nav>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const { data: business } = useBusiness();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const nav = useNav();
  const bakery = useBakeryMode();
  useAccessGuard(nav);
  const isChurch = useOrgType().org === "church";
  const branding = useChurchBranding(isChurch);
  const prefs = useThemePrefs(isChurch);
  useApplyChurchTheme(isChurch, branding.data, prefs.data);
  const brandMark =
    isChurch && branding.data?.logoUrl ? (
      <img
        src={branding.data.logoUrl}
        alt=""
        className="h-8 w-8 shrink-0 rounded-sm object-contain"
      />
    ) : isChurch ? (
      <ChurchIcon className="h-5 w-5 text-sidebar-primary" />
    ) : (
      <Store className="h-5 w-5 text-sidebar-primary" />
    );
  // Parent/guardian accounts never use the school's internal screens.
  useEffect(() => {
    if (business) return;
    (supabase as any).rpc("parent_is_parent").then(({ data }: { data: boolean }) => {
      if (data) navigate({ to: "/parent", replace: true });
    });
  }, [business, navigate]);

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", search: { mode: undefined }, replace: true });
  }

  return (
    <div className="flex min-h-screen bg-background">
      <ForcePasswordChange />
      {/* Desktop sidebar */}
      <aside className="hidden w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-5">
          {brandMark}
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{business?.name ?? "Elshadai"}</div>
            <div className="truncate text-xs text-sidebar-foreground/60">
              {business?.owner_name}
            </div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          <NavList />
        </div>
        <div className="space-y-1 border-t border-sidebar-border p-3">
          <ModeSwitch />
          <Button
            variant="ghost"
            size="sm"
            onClick={signOut}
            className="w-full justify-start gap-3 text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <LogOut className="h-4 w-4" /> {t("nav.signOut")}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b bg-card px-4">
          <div className="flex items-center gap-3 md:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="flex h-full w-72 flex-col bg-sidebar p-0 text-sidebar-foreground"
              >
                <SheetTitle className="sr-only">{t("nav.groups.more")}</SheetTitle>
                <div className="flex h-16 shrink-0 items-center gap-2 border-b border-sidebar-border px-5">
                  {brandMark}
                  <div className="text-sm font-semibold">{business?.name ?? "Elshadai"}</div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  <NavList onNavigate={() => setMenuOpen(false)} />
                </div>
                <div className="shrink-0 space-y-1 border-t border-sidebar-border p-3">
                  <ModeSwitch onNavigate={() => setMenuOpen(false)} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={signOut}
                    className="w-full justify-start gap-3 text-sidebar-foreground/80 hover:bg-sidebar-accent"
                  >
                    <LogOut className="h-4 w-4" /> {t("nav.signOut")}
                  </Button>
                </div>
              </SheetContent>
            </Sheet>

            <div className="text-sm font-semibold">{business?.name ?? t("app.name")}</div>
          </div>
          <div className="hidden md:block" />
          <div className="flex items-center gap-3">
            {me?.name && (
              <div className="hidden text-right sm:block">
                <div className="text-xs font-medium leading-tight">{me.name}</div>
                <div className="text-[11px] leading-tight text-muted-foreground">
                  {t(`staff.roles.${me.role}`)}
                </div>
              </div>
            )}
            <LanguageSwitcher />
          </div>
        </header>
        <main
          className={cn(
            "min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 md:p-6 md:pb-6",
            bakery.active ? "pb-40" : "pb-24",
          )}
        >
          <Outlet />
        </main>
        {bakery.active && <BottomTabs onMore={() => setMenuOpen(true)} />}
      </div>
    </div>
  );
}
