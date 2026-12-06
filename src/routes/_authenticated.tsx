import { useEffect, useState } from "react";
import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app/AppSidebar";
import { Topbar } from "@/components/app/Topbar";
import { CommandPalette } from "@/components/app/CommandPalette";
import { LeadFormProvider } from "@/lib/lead-form-store";
import { RouteError } from "@/components/app/RouteError";
import { rememberRoute } from "@/lib/last-route";

export const Route = createFileRoute("/_authenticated")({
  // Signed-in pages depend on browser-only state (session, saved choices), so
  // render them in the window only: server rendering just caused mismatches.
  ssr: false,
  component: AuthenticatedLayout,
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
});

function AuthenticatedLayout() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [searchOpen, setSearchOpen] = useState(false);

  // Remember where you were so unlocking returns you to the same page.
  useEffect(() => {
    if (session) rememberRoute(pathname);
  }, [session, pathname]);

  useEffect(() => {
    if (!loading && !session) {
      navigate({ to: "/auth" });
    }
  }, [loading, session, navigate]);

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-emerald" />
      </div>
    );
  }

  return (
    <LeadFormProvider>
      <SidebarProvider>
        <div className="flex h-screen w-full overflow-hidden bg-background">
          <AppSidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center">
              <SidebarTrigger className="ml-2 shrink-0" />
              <div className="min-w-0 flex-1">
                <Topbar onOpenSearch={() => setSearchOpen(true)} />
              </div>
            </div>
            <main className="flex-1 overflow-y-auto">
              <Outlet />
            </main>
          </div>
          <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
        </div>
      </SidebarProvider>
    </LeadFormProvider>
  );
}
