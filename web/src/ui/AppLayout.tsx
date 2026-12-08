import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { apiPost } from "@/api/client";
import { useAuthStatus } from "@/api/queries";
import { useI18n } from "@/i18n/I18nProvider";

export function AppLayout() {
  const { locale, localeLabels, setLocale, t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const authQuery = useAuthStatus();

  const logoutMutation = useMutation({
    mutationFn: () => apiPost("/api/auth/logout"),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["auth-status"] });
      navigate("/login", { replace: true });
    },
  });

  const navItems = [
    { to: "/", label: t("nav.overview"), end: true },
    { to: "/traffic", label: t("nav.traffic") },
    { to: "/zashboard", label: t("nav.zashboard") },
    { to: "/logs", label: t("nav.logs") },
  ];
  const currentPath = location.pathname.replace(/\/$/, "") || "/";
  const pageTitle = navItems.find((item) => item.to === currentPath)?.label;

  return (
    <div className="dashboard-shell">
      <aside className="app-rail">
        <Link className="app-brand" to="/">
          <img src="/graydeck-logo.svg" alt="" width="34" height="34" />
          <span>{t("layout.title")}</span>
        </Link>
        <nav aria-label={t("layout.navigation")} className="app-navigation">
          {navItems.map((item) => (
            <NavLink key={item.to} end={item.end} to={item.to}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="app-workspace">
        <header className="app-toolbar">
          <h1>{pageTitle}</h1>
          <div className="app-toolbar-actions">
            <div className="segmented-control" role="group" aria-label={t("layout.language")}>
              {(Object.keys(localeLabels) as Array<keyof typeof localeLabels>).map((item) => (
                <button key={item} className={item === locale ? "segmented-button active" : "segmented-button"}
                  aria-pressed={item === locale} onClick={() => setLocale(item)} type="button">
                  {localeLabels[item]}
                </button>
              ))}
            </div>
            {authQuery.data?.username ? <span className="auth-user">{authQuery.data.username}</span> : null}
            {authQuery.data?.enabled ? (
              <button className="secondary-pill" disabled={logoutMutation.isPending} onClick={() => logoutMutation.mutate()} type="button">
                {logoutMutation.isPending ? t("common.loading") : t("auth.logout")}
              </button>
            ) : null}
          </div>
        </header>
        <main className="workspace-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
