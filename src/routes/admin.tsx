import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Shield, LayoutDashboard, Users, Store, Activity, ChevronLeft } from "lucide-react";

export const Route = createFileRoute("/admin")({
  ssr: false,
  component: AdminLayout,
});

function AdminLayout() {
  const { t } = useTranslation();
  const { data: isAdmin, isLoading } = useIsAdmin();
  const loc = useLocation();

  if (isLoading) return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">{t("common.loading")}</div>;
  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="max-w-sm rounded-md border p-6 text-center space-y-3">
          <Shield className="mx-auto h-8 w-8 text-muted-foreground" />
          <div className="text-sm">{t("admin.notAuthorized")}</div>
          <Button asChild variant="outline" size="sm"><Link to="/dashboard">{t("admin.backToApp")}</Link></Button>
        </div>
      </div>
    );
  }

  const nav: { to: string; label: string; icon: typeof LayoutDashboard; exact?: boolean }[] = [
    { to: "/admin", label: t("admin.overview"), icon: LayoutDashboard, exact: true },
    { to: "/admin/users", label: t("admin.users"), icon: Users },
    { to: "/admin/businesses", label: t("admin.businesses"), icon: Store },
    { to: "/admin/activity", label: t("admin.activity"), icon: Activity },
  ];

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-60 flex-col border-r bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-5">
          <Shield className="h-5 w-5 text-sidebar-primary" />
          <div className="text-sm font-semibold">{t("admin.portal")}</div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {nav.map((item) => {
            const active = item.exact ? loc.pathname === item.to : (loc.pathname === item.to || loc.pathname.startsWith(item.to + "/"));
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to as any} className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium",
                active ? "bg-sidebar-primary text-sidebar-primary-foreground" : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              )}>
                <Icon className="h-4 w-4" /> {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-sidebar-border p-3">
          <Button asChild variant="ghost" size="sm" className="w-full justify-start gap-2 text-sidebar-foreground/80">
            <Link to="/dashboard"><ChevronLeft className="h-4 w-4" />{t("admin.backToApp")}</Link>
          </Button>
        </div>
      </aside>
      <div className="flex flex-1 flex-col">
        <header className="flex h-16 items-center border-b bg-card px-4">
          <div className="text-sm font-semibold">{t("admin.portal")}</div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 md:p-6"><Outlet /></main>
      </div>
    </div>
  );
}