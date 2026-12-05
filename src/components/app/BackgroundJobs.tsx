import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { enrichLeadEmails } from "@/lib/enrich.functions";
import { scanEmailReplies, syncSentFromGmail } from "@/lib/gmail.functions";
import { getMyContext } from "@/lib/crm.functions";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";

// Background loops must never fire without a live bearer token — the server
// functions require auth and would throw "No authorization header provided".
async function hasToken() {
  const { data } = await supabase.auth.getSession();
  return !!data.session?.access_token;
}

// Don't burn Gmail/API quota while the tab is hidden or the device is offline.
function isActive() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  return true;
}

// Silently scans lead websites for missing emails AND polls Gmail for
// replies from leads, both on a background loop. Runs only when the user
// is signed in. No UI, no toasts — statuses and email fields just
// update in the background.
export function BackgroundJobs() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const enrich = useServerFn(enrichLeadEmails);
  const scanReplies = useServerFn(scanEmailReplies);
  const syncSent = useServerFn(syncSentFromGmail);
  const fetchContext = useServerFn(getMyContext);
  const { data: context } = useQuery({
    queryKey: ["my-context"],
    queryFn: () => fetchContext(),
    enabled: !!user,
  });
  const orgId = context?.currentOrgId ?? null;

  const runningEnrich = useRef(false);
  const runningReplies = useRef(false);
  const runningSent = useRef(false);

  // Email scraping loop — every 45s.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function tick() {
      if (runningEnrich.current || cancelled || !isActive()) return;
      if (!(await hasToken())) return;
      runningEnrich.current = true;
      try {
        const res = await enrich({ data: { batch: 6 } });
        if (res.found > 0) {
          qc.invalidateQueries({ queryKey: ["leads"] });
          qc.invalidateQueries({ queryKey: ["leads-missing-email"] });
        }
      } catch {
        // Silent — auth errors happen briefly during sign-out, ignore.
      } finally {
        runningEnrich.current = false;
      }
    }
    const initial = window.setTimeout(tick, 4000);
    const interval = window.setInterval(tick, 45_000);
    const wake = () => {
      if (isActive()) void tick();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      cancelled = true;
      window.clearTimeout(initial);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [user, enrich, qc]);

  // Reply-scan loop — every 90s once we know the org.
  useEffect(() => {
    if (!user || !orgId) return;
    let cancelled = false;
    async function tick() {
      if (runningReplies.current || cancelled || !isActive()) return;
      if (!(await hasToken())) return;
      runningReplies.current = true;
      try {
        const res = await scanReplies({ data: { org_id: orgId! } });
        if (res.hits.some((h) => h.moved)) {
          qc.invalidateQueries({ queryKey: ["leads"] });
          qc.invalidateQueries({ queryKey: ["dashboard"] });
          qc.invalidateQueries({ queryKey: ["outreach-activity"] });
        }
      } catch {
        // Silent — Gmail sometimes 401s during token refresh.
      } finally {
        runningReplies.current = false;
      }
    }
    const initial = window.setTimeout(tick, 8000);
    const interval = window.setInterval(tick, 90_000);
    const wake = () => {
      if (isActive()) void tick();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      cancelled = true;
      window.clearTimeout(initial);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [user, orgId, scanReplies, qc]);

  // Back-fill sent-folder loop — runs once ~10s after sign-in, then every
  // 10 minutes. Catches emails sent from Gmail (or from prior sessions) that
  // never got logged as activity, so Outreach grays them out correctly.
  useEffect(() => {
    if (!user || !orgId) return;
    let cancelled = false;
    async function tick() {
      if (runningSent.current || cancelled || !isActive()) return;
      if (!(await hasToken())) return;
      runningSent.current = true;
      try {
        const res = await syncSent({ data: { org_id: orgId! } });
        if (res.added > 0) {
          qc.invalidateQueries({ queryKey: ["leads"] });
          qc.invalidateQueries({ queryKey: ["outreach-activity"] });
          qc.invalidateQueries({ queryKey: ["dashboard"] });
        }
      } catch {
        // silent
      } finally {
        runningSent.current = false;
      }
    }
    const initial = window.setTimeout(tick, 10_000);
    const interval = window.setInterval(tick, 600_000);
    return () => {
      cancelled = true;
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [user, orgId, syncSent, qc]);

  return null;
}
