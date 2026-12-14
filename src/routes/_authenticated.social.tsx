import { useEffect, useMemo, useRef, useState } from "react";
import { readSet, writeSet } from "@/lib/local-store";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ExternalLink,
  Mail,
  Loader2,
  Sparkles,
  RefreshCw,
  Briefcase,
  Linkedin,
  Send,
  Check,
  X,
  Handshake,
} from "lucide-react";
import {
  discoverIndustryLeaders,
  getRecommendedCreators,
  getDiscoveredCreators,
  parseFollowers,
  MIN_CREATOR_FOLLOWERS,
  setLeaderContactStatus,
  pushCreatorsToOutreach,
  type DiscoveredCreator,
} from "@/lib/social.functions";
import { getMyContext } from "@/lib/crm.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  readSocialCache,
  writeSocialCache,
  readDismissed,
  writeDismissed,
} from "@/lib/social-cache";

export const Route = createFileRoute("/_authenticated/social")({
  head: () => ({
    meta: [
      { title: "Social — Highgrow" },
      {
        name: "description",
        content:
          "Discover cannabis creators and industry leaders to collaborate with across every platform.",
      },
      { property: "og:title", content: "Social — Highgrow" },
      {
        property: "og:description",
        content:
          "Discover cannabis creators and industry leaders to collaborate with across every platform.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  component: SocialPage,
});

import { CreatorCard, platformSearchUrl } from "@/components/app/social/creator-cards";
import { AffiliatesSection } from "@/components/app/social/affiliates";

function SocialPage() {
  const fetchContext = useServerFn(getMyContext);
  const { data: context } = useQuery({
    queryKey: ["my-context"],
    queryFn: () => fetchContext(),
  });
  const orgId = context?.currentOrgId ?? null;

  // Remember the last tab the user had open across visits.
  // Read after mount so the server and browser render the same first frame.
  const [tab, setTabState] = useState("discover");
  useEffect(() => {
    const saved = localStorage.getItem("social-tab");
    if (saved) setTabState(saved);
  }, []);
  const setTab = (t: string) => {
    setTabState(t);
    localStorage.setItem("social-tab", t);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Social</h1>
        <p className="text-sm text-muted-foreground">
          Industry leaders and cannabis creators worth reaching out to.
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList>
          <TabsTrigger value="leaders" className="gap-1.5">
            <Briefcase className="h-4 w-4" /> Leaders
          </TabsTrigger>
          <TabsTrigger value="discover" className="gap-1.5">
            <Sparkles className="h-4 w-4" /> Discover
          </TabsTrigger>
          <TabsTrigger value="affiliates" className="gap-1.5">
            <Handshake className="h-4 w-4" /> Affiliates
          </TabsTrigger>
        </TabsList>

        <TabsContent value="discover" className="mt-4">
          <DiscoverSection orgId={orgId} />
        </TabsContent>
        <TabsContent value="leaders" className="mt-4">
          <LeadersSection orgId={orgId} />
        </TabsContent>
        <TabsContent value="affiliates" className="mt-4">
          <AffiliatesSection orgId={orgId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ---------------------------- Discover ---------------------------- */

function DiscoverSection({ orgId: _orgId }: { orgId: string | null }) {
  const recommend = useServerFn(getRecommendedCreators);
  const fetchSaved = useServerFn(getDiscoveredCreators);
  const pushFn = useServerFn(pushCreatorsToOutreach);
  const qc = useQueryClient();
  // Remember which creators already went to Outreach so the green "In Outreach"
  // state survives a page reload instead of resetting to "To Outreach".
  const PUSHED_KEY = "greenreach.social.pushed";
  const [pushedKeys, setPushedKeys] = useState<Set<string>>(() => readSet(PUSHED_KEY));
  const persistPushed = (next: Set<string>) => writeSet(PUSHED_KEY, next);

  // Creators you've reached out to — the card turns green and the Contact
  // button becomes "Contacted"; clicking it again sends a follow-up.
  const CONTACTED_KEY = "greenreach.social.contacted";
  const [contactedKeys, setContactedKeys] = useState<Set<string>>(() => readSet(CONTACTED_KEY));

  const markContacted = (key: string) => {
    setContactedKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      writeSet(CONTACTED_KEY, next);
      return next;
    });
  };

  const creatorKey = (c: DiscoveredCreator) => (c.profile_url ?? c.email ?? c.name).toLowerCase();

  const pushM = useMutation({
    mutationFn: async (creators: DiscoveredCreator[]) => {
      if (!_orgId) throw new Error("No workspace loaded yet");
      const orgId = _orgId;
      // Chunk into batches of 100 — the server function caps each call at
      // 100 creators, so large "send all" batches would otherwise fail.
      const totals = { added: 0, skipped: 0, skippedNames: [] as string[] };
      for (let i = 0; i < creators.length; i += 100) {
        const batch = creators.slice(i, i + 100).map((c) => ({
          name: c.name,
          handle: c.handle,
          platform: c.platform,
          profile_url: c.profile_url,
          email: c.email,
          followers: c.followers,
          description: c.description,
          socials: c.socials,
        }));
        const r = await pushFn({ data: { org_id: orgId, creators: batch } });
        totals.added += r.added;
        totals.skipped += r.skipped;
        totals.skippedNames.push(...r.skippedNames);
      }
      return totals;
    },
    onSuccess: (r, creators) => {
      setPushedKeys((prev) => {
        const next = new Set(prev);
        for (const c of creators) next.add(creatorKey(c));
        persistPushed(next);
        return next;
      });
      qc.invalidateQueries({ queryKey: ["leads"] });
      if (r.added) toast.success(`${r.added} creator${r.added === 1 ? "" : "s"} sent to Outreach`);
      if (r.skipped) toast.info(`${r.skipped} already in your leads`);
      if (!r.added && !r.skipped) toast.info("Nothing to send");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [recs, setRecs] = useState<DiscoveredCreator[]>([]);
  const [lastMode, setLastMode] = useState<"refresh" | "more">("refresh");
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed());
  const loadedOnce = useRef(false);
  const offsetRef = useRef(0);

  const { data: saved } = useQuery({
    queryKey: ["discovered-creators"],
    queryFn: () => fetchSaved(),
  });

  const savedKeys = useMemo(
    () => new Set((saved ?? []).map((s) => (s.profile_url ?? s.email ?? s.name).toLowerCase())),
    [saved],
  );
  const dismissedKeys = useMemo(() => new Set(dismissed), [dismissed]);

  const dismiss = (key: string) => {
    setDismissed((prev) => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      writeDismissed(next);
      return next;
    });
    toast.success("Removed from your list");
  };

  const recM = useMutation({
    mutationFn: (mode: "refresh" | "more") => {
      setLastMode(mode);
      const page = mode === "more" ? offsetRef.current + 1 : 0;
      return recommend({ data: { offset: page } }).then((r) => ({ r, mode, page }));
    },
    onSuccess: ({ r, mode, page }) => {
      offsetRef.current = page;
      if (mode === "refresh") {
        setRecs(r);
        writeSocialCache("creators", r);
        if (r.length === 0) toast.info("No creators returned — hit Refresh again.");
      } else {
        setRecs((prev) => {
          const seen = new Set(prev.map((c) => (c.profile_url ?? c.email ?? c.name).toLowerCase()));
          const extra = r.filter(
            (c) => !seen.has((c.profile_url ?? c.email ?? c.name).toLowerCase()),
          );
          if (extra.length === 0) toast.info("No new creators this time — try again.");
          const merged = [...prev, ...extra];
          writeSocialCache("creators", merged);
          return merged;
        });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const loadingMore = recM.isPending && lastMode === "more";

  useEffect(() => {
    if (loadedOnce.current) return;
    loadedOnce.current = true;
    const cached = readSocialCache<DiscoveredCreator[]>("creators");
    if (cached && cached.length) {
      setRecs(cached);
      return;
    }
    recM.mutate("refresh");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Merge recs + saved into one list, dedupe, drop LinkedIn people and dismissed.
  const unified = useMemo(() => {
    const map = new Map<string, DiscoveredCreator>();
    const isLinkedIn = (c: DiscoveredCreator) =>
      c.platform === "LinkedIn" || /linkedin\.com/i.test(c.profile_url ?? "");
    const push = (c: DiscoveredCreator) => {
      if (isLinkedIn(c)) return;
      // B/A-tier only — under 10K followers (or unknown size) isn't worth pitching.
      if ((parseFollowers(c.followers) ?? 0) < MIN_CREATOR_FOLLOWERS) return;
      const key = (c.profile_url ?? c.email ?? c.name).toLowerCase();
      if (dismissedKeys.has(key)) return;
      if (!map.has(key)) map.set(key, c);
    };
    for (const c of recs) push(c);
    for (const s of saved ?? []) {
      push({
        name: s.name,
        handle: s.handle,
        platform: s.platform,
        profile_url: s.profile_url,
        email: s.email,
        socials: (s.socials as DiscoveredCreator["socials"] | null) ?? {},
        followers: s.followers,
        avatar_url: null,
        po_box: null,
        description: s.description,
      });
    }
    return Array.from(map.values());
  }, [recs, saved, dismissedKeys]);

  // AI-suggested profile URLs can point at the wrong person (guessed handles),
  // so "View" opens a platform search for the creator's name instead — that
  // always surfaces the real account.
  const primaryLink = (c: DiscoveredCreator): string | null => {
    const s = c.socials ?? {};
    const fallback = s.tiktok
      ? "TikTok"
      : s.instagram
        ? "Instagram"
        : s.youtube
          ? "YouTube"
          : s.twitter
            ? "X"
            : null;
    return (
      platformSearchUrl(c.platform, c.name) ?? (fallback && platformSearchUrl(fallback, c.name))
    );
  };

  const busy = recM.isPending && recs.length === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Sparkles className="h-3 w-3" /> Cannabis creators across TikTok, Instagram, YouTube and X
          — B/A-tier only (10K+ followers). X out anyone who isn't a fit.
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            disabled={
              pushM.isPending || !unified.some((c) => c.email && !pushedKeys.has(creatorKey(c)))
            }
            title="Add every creator with an email to Outreach as a lead"
            onClick={() =>
              pushM.mutate(unified.filter((c) => c.email && !pushedKeys.has(creatorKey(c))))
            }
          >
            {pushM.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-1 h-4 w-4" />
            )}
            Send all with emails to Outreach
          </Button>
          <Button onClick={() => recM.mutate("refresh")} disabled={recM.isPending}>
            {recM.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-1 h-4 w-4" />
            )}
            Refresh
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
          <Sparkles className="h-4 w-4" /> Creators
          {unified.length ? ` (${unified.length})` : ""}
        </h2>

        {busy ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full rounded-lg" />
            ))}
          </div>
        ) : unified.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center">
            <Sparkles className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 font-medium">No creators yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Hit Refresh to pull a fresh list.</p>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              {unified.map((c, i) => {
                const key = (c.profile_url ?? c.email ?? c.name).toLowerCase();
                const already = savedKeys.has(key);
                const link = primaryLink(c);
                return (
                  <CreatorCard
                    key={`u-${key}-${i}`}
                    creator={c}
                    dimmed={already}
                    contacted={pushedKeys.has(key) || contactedKeys.has(key)}
                    badge={
                      already ? (
                        <Badge variant="secondary">Saved</Badge>
                      ) : c.reason ? (
                        <Badge variant="outline" className="border-primary/30 text-primary">
                          {c.reason}
                        </Badge>
                      ) : null
                    }
                    action={
                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!link}
                          onClick={() => link && window.open(link, "_blank", "noreferrer")}
                        >
                          <ExternalLink className="mr-1 h-4 w-4" /> View
                        </Button>

                        {c.email ? (
                          pushedKeys.has(key) ? (
                            <Button size="sm" variant="ghost" disabled>
                              <Check className="mr-1 h-4 w-4 text-emerald" /> In Outreach
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={pushM.isPending}
                              title="Add this creator to Outreach as a lead"
                              onClick={() => pushM.mutate([c])}
                            >
                              <Send className="mr-1 h-4 w-4" /> To Outreach
                            </Button>
                          )
                        ) : null}

                        {contactedKeys.has(key) ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-emerald/40 text-emerald"
                            disabled={!c.email && !link}
                            title="Click to send a follow-up"
                            onClick={() => {
                              if (c.email)
                                window.location.href = `mailto:${c.email}?subject=${encodeURIComponent("Following up — Just a Pinch")}`;
                              else if (link) window.open(link, "_blank", "noreferrer");
                            }}
                          >
                            <Check className="mr-1 h-4 w-4" /> Contacted — follow up
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!c.email && !link}
                            onClick={() => {
                              if (c.email) window.location.href = `mailto:${c.email}`;
                              else if (link) window.open(link, "_blank", "noreferrer");
                              markContacted(key);
                            }}
                          >
                            <Mail className="mr-1 h-4 w-4" /> Contact
                          </Button>
                        )}

                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          aria-label={`Remove ${c.name}`}
                          title="Not a fit — remove"
                          onClick={() => dismiss(key)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    }
                  />
                );
              })}
            </div>
            <div className="flex justify-center pt-2">
              <Button variant="outline" onClick={() => recM.mutate("more")} disabled={loadingMore}>
                {loadingMore ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                Load more creators
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* -------------------- Industry leaders (LinkedIn + YouTube) ------------ */

function LeadersSection({ orgId }: { orgId: string | null }) {
  const qc = useQueryClient();
  const run = useServerFn(discoverIndustryLeaders);
  const setStatus = useServerFn(setLeaderContactStatus);
  const fetchSaved = useServerFn(getDiscoveredCreators);

  const [data, setData] = useState<{
    linkedin: DiscoveredCreator[];
  } | null>(null);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed());
  const dismissedKeys = useMemo(() => new Set(dismissed), [dismissed]);
  const dismiss = (key: string) => {
    setDismissed((prev) => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      writeDismissed(next);
      return next;
    });
    toast.success("Removed from your list");
  };

  const loadedOnce = useRef(false);

  const { data: saved } = useQuery({
    queryKey: ["discovered-creators"],
    queryFn: () => fetchSaved(),
  });

  type LeaderStatus = "no_contact" | "contact_attempted" | "contact_made";
  const KNOWN: readonly LeaderStatus[] = ["no_contact", "contact_attempted", "contact_made"];
  const statusByUrl = useMemo(() => {
    const m = new Map<string, LeaderStatus>();
    for (const s of saved ?? []) {
      const key = (s.profile_url ?? "").toLowerCase();
      if (!key) continue;
      const st = (s.status ?? "") as LeaderStatus;
      if (KNOWN.includes(st)) m.set(key, st);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const offsetRef = useRef(0);
  const [leadersMode, setLeadersMode] = useState<"refresh" | "more">("refresh");
  const loadM = useMutation({
    mutationFn: (mode: "refresh" | "more") => {
      setLeadersMode(mode);
      return run({
        data: {
          kind: "linkedin",
          offset: mode === "more" ? offsetRef.current : 0,
        },
      }).then((r) => ({ r, mode }));
    },
    onSuccess: ({ r, mode }) => {
      if (mode === "more") offsetRef.current += 8;
      else offsetRef.current = 0;
      setData((prev) => {
        if (mode === "refresh" || !prev) {
          writeSocialCache("leaders", r.linkedin);
          return { linkedin: r.linkedin };
        }
        // Merge and dedupe by profile URL / name.
        const seen = new Set(prev.linkedin.map((c) => (c.profile_url ?? c.name).toLowerCase()));
        const extra = r.linkedin.filter((c) => !seen.has((c.profile_url ?? c.name).toLowerCase()));
        if (extra.length === 0) toast.info("No new leaders this time — try again.");
        const merged = [...prev.linkedin, ...extra];
        writeSocialCache("leaders", merged);
        return { linkedin: merged };
      });
      if (r.linkedin.length === 0 && mode === "refresh") {
        toast.info("No leaders found — try a different query.");
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const loadingMoreLeaders = loadM.isPending && leadersMode === "more";

  useEffect(() => {
    if (loadedOnce.current) return;
    loadedOnce.current = true;
    const cached = readSocialCache<DiscoveredCreator[]>("leaders");
    if (cached && cached.length) {
      setData({ linkedin: cached });
      return;
    }
    loadM.mutate("refresh");

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusM = useMutation({
    mutationFn: (args: { c: DiscoveredCreator; status: LeaderStatus }) =>
      setStatus({
        data: {
          org_id: orgId!,
          name: args.c.name,
          handle: args.c.handle,
          platform: args.c.platform,
          profile_url: args.c.profile_url,
          email: args.c.email,
          socials: args.c.socials,
          followers: args.c.followers,
          description: args.c.description,
          avatar_url: args.c.avatar_url,
          status: args.status,
        },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["discovered-creators"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const STATUS_META: Record<
    LeaderStatus,
    { label: string; dot: string; ring: string; tint: string }
  > = {
    no_contact: {
      label: "No contact",
      dot: "bg-red-500",
      ring: "border-l-4 border-red-500",
      tint: "",
    },
    contact_attempted: {
      label: "Attempted",
      dot: "bg-yellow-500",
      ring: "border-l-4 border-yellow-500",
      tint: "opacity-60",
    },
    contact_made: {
      label: "Contact made",
      dot: "bg-emerald-500",
      ring: "border-l-4 border-emerald-500",
      tint: "bg-emerald/5",
    },
  };

  const sortedLinkedin = useMemo(() => {
    const order: Record<LeaderStatus, number> = {
      contact_made: 0,
      contact_attempted: 1,
      no_contact: 2,
    };
    return [...(data?.linkedin ?? [])]
      .filter((c) => !dismissedKeys.has((c.profile_url ?? c.email ?? c.name).toLowerCase()))
      .sort((a, b) => {
        const sa = statusByUrl.get((a.profile_url ?? "").toLowerCase()) ?? "no_contact";
        const sb = statusByUrl.get((b.profile_url ?? "").toLowerCase()) ?? "no_contact";
        return order[sa] - order[sb];
      });
  }, [data, statusByUrl, dismissedKeys]);

  const renderList = (items: DiscoveredCreator[]) =>
    items.map((c, i) => {
      const key = (c.profile_url ?? c.email ?? c.name).toLowerCase();
      const current = statusByUrl.get((c.profile_url ?? "").toLowerCase()) ?? "no_contact";
      const meta = STATUS_META[current];
      const handleConnect = () => {
        if (!c.profile_url || !orgId) return;
        window.open(c.profile_url, "_blank", "noreferrer");
        if (current === "no_contact") {
          statusM.mutate({ c, status: "contact_attempted" });
        }
      };
      return (
        <div key={`${key}-${i}`} className={`rounded-lg ${meta.ring} ${meta.tint}`}>
          <CreatorCard
            creator={c}
            action={
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  size="sm"
                  variant="default"
                  disabled={!c.profile_url || !orgId}
                  onClick={handleConnect}
                >
                  <Linkedin className="mr-1 h-4 w-4" /> Connect
                </Button>
                <select
                  aria-label="Contact status"
                  className="h-8 rounded-md border bg-background px-2 text-xs font-medium"
                  value={current}
                  disabled={!orgId || statusM.isPending}
                  onChange={(e) => statusM.mutate({ c, status: e.target.value as LeaderStatus })}
                >
                  <option value="no_contact">🔴 No contact</option>
                  <option value="contact_attempted">🟡 Attempted</option>
                  <option value="contact_made">🟢 Contact made</option>
                </select>
                <span
                  aria-hidden
                  className={`ml-0.5 h-2.5 w-2.5 rounded-full ${meta.dot}`}
                  title={meta.label}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  aria-label={`Remove ${c.name}`}
                  title="Not a fit — remove"
                  onClick={() => dismiss(key)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            }
          />
        </div>
      );
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Sparkles className="h-3 w-3" /> Cannabis-industry decision makers worth pitching. Connect
          opens their LinkedIn search result; X removes anyone who isn&apos;t a fit.
        </p>
        <div>
          <Button onClick={() => loadM.mutate("refresh")} disabled={loadM.isPending}>
            {loadM.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-1 h-4 w-4" />
            )}
            Refresh
          </Button>
        </div>
      </div>

      {loadM.isPending && !data ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-lg" />
          ))}
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
              <Linkedin className="h-4 w-4" /> LinkedIn — Industry leaders
              {data?.linkedin.length ? ` (${data.linkedin.length})` : ""}
            </h2>
            {data && data.linkedin.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                No LinkedIn results. Try adding a focus like "edibles" or a location.
              </p>
            ) : (
              <>
                <div className="space-y-2">{renderList(sortedLinkedin)}</div>
                <div className="pt-2 flex justify-center">
                  <Button
                    variant="outline"
                    onClick={() => loadM.mutate("more")}
                    disabled={loadingMoreLeaders}
                  >
                    {loadingMoreLeaders ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                    Load more leaders
                  </Button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ----------------------------- helpers ----------------------------- */

// AI-suggested handles are sometimes wrong, so social links open a platform
// search for the creator's name — guaranteed to surface the real person.
