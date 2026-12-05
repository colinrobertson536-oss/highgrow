import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search, Sun, Moon, LogOut, Mail } from "lucide-react";
import { NotificationCenter } from "@/components/app/NotificationCenter";
import { BusinessCardScanner } from "@/components/app/BusinessCardScanner";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { useSendFrom } from "@/lib/send-from-store";
import { listConnectedGmailAccounts } from "@/lib/gmail-connect.functions";
import { getGmailAccounts } from "@/lib/gmail.functions";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function Topbar({ onOpenSearch }: { onOpenSearch: () => void }) {

  const { user, signOut } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();

  const sendFrom = useSendFrom();
  const fetchConnected = useServerFn(listConnectedGmailAccounts);
  const fetchAccounts = useServerFn(getGmailAccounts);
  const { data: connected } = useQuery({
    queryKey: ["connected-gmail"],
    queryFn: () => fetchConnected(),
  });
  const { data: accounts } = useQuery({
    queryKey: ["gmail-accounts"],
    queryFn: () => fetchAccounts(),
  });

  // Same resolution order as Settings/Outreach so the header always shows the
  // inbox outgoing email actually goes out from.
  const inboxes = [
    ...(connected ?? []).map((c) => ({ id: c.id, email: c.email ?? "Connected Gmail" })),
    ...(accounts ?? []).map((a) => ({ id: a.id, email: a.email })),
  ];
  const activeInbox = inboxes.find((i) => i.id === sendFrom) ?? inboxes[0] ?? null;

  const name =
    (user?.user_metadata?.full_name as string | undefined) ?? user?.email?.split("@")[0] ?? "User";

  const handleSignOut = async () => {
    await signOut();
    navigate({ to: "/auth" });
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur-xl sm:px-6">
      <button
        onClick={onOpenSearch}

        className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card/60 px-3 text-sm text-muted-foreground transition-colors hover:bg-card sm:max-w-xl lg:max-w-3xl"
      >
        <Search className="h-4 w-4" />
        <span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">
          Search stores, people, deals…
        </span>
        <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium sm:inline">
          ⌘K
        </kbd>
      </button>

      <div className="flex-1" />

      <BusinessCardScanner compact label="Snap Lead" />

      <button
        onClick={toggle}
        className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        aria-label="Toggle theme"
      >
        {theme === "dark" ? (
          <Sun className="h-[18px] w-[18px]" />
        ) : (
          <Moon className="h-[18px] w-[18px]" />
        )}
      </button>

      <NotificationCenter />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="inline-flex items-center gap-2 rounded-lg border border-destructive/70 px-3 py-1.5 text-sm font-semibold text-destructive outline-none ring-ring transition-colors hover:bg-destructive/10 focus-visible:ring-2">
            Admin
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>
            <div className="truncate font-medium">Admin</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{activeInbox?.email ?? "No sending inbox connected"}</span>
            </div>
            <div className="mt-0.5 text-[11px] font-normal text-muted-foreground">
              {activeInbox ? "Sending from this inbox" : name}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => navigate({ to: "/settings" })}>
            <Mail className="mr-2 h-4 w-4" /> Manage inboxes
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleSignOut} className="text-destructive">
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
