import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Shared error boundary body for routes. Keeps a failed fetch from blanking
 * the whole app and always offers a retry.
 */
export function RouteError({ error, reset }: { error?: unknown; reset?: () => void }) {
  const message =
    error instanceof Error ? error.message : "Something went wrong loading this page.";
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="rounded-full border border-destructive/30 bg-destructive/10 p-3">
        <AlertTriangle className="h-6 w-6 text-destructive" />
      </div>
      <p className="text-sm font-medium text-foreground">This page hit a snag</p>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      <Button
        variant="glass"
        size="sm"
        onClick={() => (reset ? reset() : window.location.reload())}
      >
        <RotateCw className="h-4 w-4" /> Try again
      </Button>
    </div>
  );
}
