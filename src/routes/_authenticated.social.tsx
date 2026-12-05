import { useEffect, useMemo, useRef, useState } from "react";
import { readSet, writeSet } from "@/lib/local-store";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError } from "@/components/app/RouteError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Music2,
  Users,
  Heart,
  Eye,
  Plus,
  Pencil,
  Trash2,
  ExternalLink,
  Mail,
  Instagram,
  Youtube,
  Twitter,
  Globe,
  MessageCircle,
  Trophy,
  Loader2,
  Sparkles,
  Upload,
  RefreshCw,
  Info,
  Briefcase,
  Linkedin,
  Send,
  Check,
  X,
} from "lucide-react";
import {
  getTikTokAccounts,
  getTikTokVideos,
  getCollaborators,
  upsertCollaborator,
  deleteCollaborator,
  importCreators,
  getInteractions,
  addInteraction,
  deleteInteraction,
  discoverIndustryLeaders,
  getRecommendedCreators,
  getDiscoveredCreators,
  parseFollowers,
  MIN_CREATOR_FOLLOWERS,
  saveDiscoveredCreator,
  setLeaderContactStatus,
  pushCreatorsToOutreach,
  type DiscoveredCreator,
} from "@/lib/social.functions";
import { parseImportFile, type ImportedCreator } from "@/lib/creator-import";
import { getMyContext } from "@/lib/crm.functions";
import { formatNumber, initials, relativeDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  readSocialCache,
  writeSocialCache,
  readDismissed,
  writeDismissed,
} from "@/lib/social-cache";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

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

import { CreatorCard, SocialLinks, IconLink, Field, platformSearchUrl, normalizeUrl, type Collaborator } from "@/components/app/social/creator-cards";

const FOLLOW_LABEL: Record<string, { label: string; cls: string }> = {
  mutual: { label: "Mutual", cls: "bg-emerald/15 text-emerald border-emerald/30" },
  following: { label: "Following", cls: "bg-primary/10 text-primary border-primary/30" },
  follower: { label: "Follower", cls: "bg-muted text-muted-foreground" },
  none: { label: "", cls: "" },
};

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
          Your creator relationship hub — collaborator network and fresh creators worth reaching.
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
        </TabsList>

        <TabsContent value="discover" className="mt-4">
          <DiscoverSection orgId={orgId} />
        </TabsContent>
        <TabsContent value="leaders" className="mt-4">
          <LeadersSection orgId={orgId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ----------------------------- TikTok ----------------------------- */

function TikTokSection() {
  const qc = useQueryClient();
  const fetchAccounts = useServerFn(getTikTokAccounts);
  const fetchVideos = useServerFn(getTikTokVideos);

  const {
    data: accounts,
    isLoading: loadingAcc,
    isFetching: refetchingAcc,
  } = useQuery({
    queryKey: ["tiktok-accounts"],
    queryFn: () => fetchAccounts(),
  });
  const { data: videos, isLoading: loadingVid } = useQuery({
    queryKey: ["tiktok-videos"],
    queryFn: () => fetchVideos(),
  });

  const handleConnect = () => {
    window.open("https://lovable.dev/projects", "_blank", "noopener,noreferrer");
    toast.message("Add a TikTok account", {
      description:
        "Open Connectors → TikTok in your Lovable workspace, sign in with the TikTok account, then click Refresh here.",
    });
  };

  const handleRefresh = () => {
    qc.invalidateQueries({ queryKey: ["tiktok-accounts"] });
    qc.invalidateQueries({ queryKey: ["tiktok-videos"] });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            TikTok is workspace-scoped — each additional account (e.g.{" "}
            <b className="text-foreground">@justapinch_</b>) is added from{" "}
            <b className="text-foreground">Connectors → TikTok</b> in your Lovable workspace, then
            appears here automatically. A true per-user in-app sign-in isn't offered by TikTok's
            connector yet.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="outline" onClick={handleRefresh} disabled={refetchingAcc}>
            <RefreshCw className={`mr-1 h-4 w-4 ${refetchingAcc ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={handleConnect}>
            <Plus className="mr-1 h-4 w-4" /> Connect TikTok account
          </Button>
        </div>
      </div>

      {loadingAcc ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : !accounts || accounts.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <Music2 className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 font-medium">No TikTok account connected</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Click <b className="text-foreground">Connect TikTok account</b> above to open your
            workspace Connectors, sign in with TikTok, then hit Refresh. You can connect more than
            one account.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button size="sm" variant="outline" onClick={handleRefresh}>
              <RefreshCw className="mr-1 h-4 w-4" /> Refresh
            </Button>
            <Button size="sm" onClick={handleConnect}>
              <Plus className="mr-1 h-4 w-4" /> Connect TikTok account
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {accounts.map((a) => (
              <div key={a.id} className="flex items-center gap-4 rounded-xl border bg-card p-4">
                <Avatar className="h-14 w-14">
                  <AvatarImage src={a.avatar_url} alt={a.display_name} />
                  <AvatarFallback>{initials(a.display_name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold">{a.display_name}</p>
                    {a.profile_url && (
                      <a
                        href={a.profile_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    <span>
                      <b className="text-foreground">{formatNumber(a.follower_count)}</b> followers
                    </span>
                    <span>
                      <b className="text-foreground">{formatNumber(a.likes_count)}</b> likes
                    </span>
                    <span>
                      <b className="text-foreground">{formatNumber(a.video_count)}</b> posts
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div>
            <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Recent posts</h2>
            {loadingVid ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="aspect-[3/4] w-full rounded-lg" />
                ))}
              </div>
            ) : !videos || videos.length === 0 ? (
              <p className="text-sm text-muted-foreground">No posts found.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {videos.map((v) => (
                  <a
                    key={v.id}
                    href={v.share_url}
                    target="_blank"
                    rel="noreferrer"
                    className="group overflow-hidden rounded-lg border bg-card"
                  >
                    <div className="relative aspect-[3/4] overflow-hidden bg-muted">
                      {v.cover_image_url ? (
                        <img
                          src={v.cover_image_url}
                          alt={v.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center">
                          <Music2 className="h-6 w-6 text-muted-foreground" />
                        </div>
                      )}
                      <div className="absolute bottom-0 left-0 right-0 flex items-center gap-2 bg-gradient-to-t from-black/70 to-transparent p-2 text-[11px] text-white">
                        <span className="flex items-center gap-0.5">
                          <Eye className="h-3 w-3" /> {formatNumber(v.view_count)}
                        </span>
                        <span className="flex items-center gap-0.5">
                          <Heart className="h-3 w-3" /> {formatNumber(v.like_count)}
                        </span>
                      </div>
                    </div>
                    <p className="line-clamp-2 p-2 text-xs">{v.title}</p>
                  </a>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------- Collaborators -------------------------- */

const emptyCollab = {
  name: "",
  tiktok_handle: "",
  tiktok_url: "",
  instagram: "",
  youtube: "",
  twitter: "",
  discord: "",
  website: "",
  email: "",
  notes: "",
  follow_status: "none" as "mutual" | "following" | "follower" | "none",
  campaigns: "",
  content_count: 0,
  interactions: 0,
  follower_count: 0,
};

function CollaboratorsSection({ orgId }: { orgId: string | null }) {
  const qc = useQueryClient();
  const fetchCollabs = useServerFn(getCollaborators);
  const upsert = useServerFn(upsertCollaborator);
  const del = useServerFn(deleteCollaborator);

  const { data: collabs, isLoading } = useQuery({
    queryKey: ["collaborators"],
    queryFn: () => fetchCollabs(),
  });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Collaborator | null>(null);
  const [form, setForm] = useState({ ...emptyCollab });
  const [detail, setDetail] = useState<Collaborator | null>(null);
  const [query, setQuery] = useState("");

  const invalidate = () => qc.invalidateQueries({ queryKey: ["collaborators"] });

  const saveM = useMutation({
    mutationFn: () =>
      upsert({
        data: {
          id: editing?.id,
          org_id: orgId!,
          name: form.name,
          tiktok_handle: form.tiktok_handle || null,
          tiktok_url: form.tiktok_url || null,
          instagram: form.instagram || null,
          youtube: form.youtube || null,
          twitter: form.twitter || null,
          discord: form.discord || null,
          website: form.website || null,
          email: form.email || null,
          notes: form.notes || null,
          follow_status: form.follow_status,
          campaigns: form.campaigns
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          content_count: Number(form.content_count) || 0,
          interactions: Number(form.interactions) || 0,
          follower_count: Number(form.follower_count) || 0,
        },
      }),
    onSuccess: () => {
      invalidate();
      setOpen(false);
      toast.success(editing ? "Collaborator updated" : "Collaborator added");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delM = useMutation({
    mutationFn: (id: string) => del({ data: { id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Collaborator removed");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openNew = () => {
    setEditing(null);
    setForm({ ...emptyCollab });
    setOpen(true);
  };
  const openEdit = (c: Collaborator) => {
    setEditing(c);
    setForm({
      name: c.name,
      tiktok_handle: c.tiktok_handle ?? "",
      tiktok_url: c.tiktok_url ?? "",
      instagram: c.instagram ?? "",
      youtube: c.youtube ?? "",
      twitter: c.twitter ?? "",
      discord: c.discord ?? "",
      website: c.website ?? "",
      email: c.email ?? "",
      notes: c.notes ?? "",
      follow_status: (c.follow_status as typeof emptyCollab.follow_status) ?? "none",
      campaigns: (c.campaigns ?? []).join(", "),
      content_count: c.content_count,
      interactions: c.interactions,
      follower_count: c.follower_count,
    });
    setOpen(true);
  };

  const filtered = useMemo(() => {
    if (!collabs) return [];
    const q = query.trim().toLowerCase();
    if (!q) return collabs;
    return collabs.filter((c) =>
      `${c.name} ${c.tiktok_handle ?? ""} ${c.email ?? ""}`.toLowerCase().includes(q),
    );
  }, [collabs, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {collabs?.length ?? 0} creators · ranked by content, then interactions.
        </p>
        <div className="flex items-center gap-2">
          <ImportButton orgId={orgId} />
          <Button size="sm" onClick={openNew} disabled={!orgId}>
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </div>
      </div>

      {collabs && collabs.length > 0 && (
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search collaborators…"
          className="max-w-sm"
        />
      )}

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      ) : !collabs || collabs.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 font-medium">No collaborators yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Import your TikTok data export to instantly rebuild your network, or add creators
            manually.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((c, i) => {
            const fs = FOLLOW_LABEL[c.follow_status] ?? FOLLOW_LABEL.none;
            return (
              <div
                key={c.id}
                className="flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-accent/40"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold">
                  {i === 0 && !query ? <Trophy className="h-4 w-4 text-emerald" /> : i + 1}
                </div>
                <Avatar className="h-10 w-10">
                  <AvatarImage src={c.avatar_url ?? undefined} alt={c.name} />
                  <AvatarFallback>{initials(c.name)}</AvatarFallback>
                </Avatar>
                <button
                  type="button"
                  onClick={() => setDetail(c)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <p className="truncate font-medium">{c.name}</p>
                    {fs.label && (
                      <Badge variant="outline" className={fs.cls}>
                        {fs.label}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{formatNumber(c.content_count)} posts</span>
                    <span>·</span>
                    <span>{formatNumber(c.interactions)} interactions</span>
                    {c.follower_count > 0 && (
                      <>
                        <span>·</span>
                        <span>{formatNumber(c.follower_count)} followers</span>
                      </>
                    )}
                  </div>
                </button>
                <div className="hidden items-center gap-0.5 sm:flex">
                  <SocialLinks c={c} />
                </div>
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => openEdit(c)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive"
                    onClick={() => delM.mutate(c.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit / add dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit collaborator" : "Add collaborator"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Field label="Name">
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Creator name"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="TikTok handle">
                <Input
                  value={form.tiktok_handle}
                  onChange={(e) => setForm({ ...form, tiktok_handle: e.target.value })}
                  placeholder="@handle"
                />
              </Field>
              <Field label="TikTok URL">
                <Input
                  value={form.tiktok_url}
                  onChange={(e) => setForm({ ...form, tiktok_url: e.target.value })}
                  placeholder="https://tiktok.com/@..."
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Instagram">
                <Input
                  value={form.instagram}
                  onChange={(e) => setForm({ ...form, instagram: e.target.value })}
                  placeholder="@handle or URL"
                />
              </Field>
              <Field label="YouTube">
                <Input
                  value={form.youtube}
                  onChange={(e) => setForm({ ...form, youtube: e.target.value })}
                  placeholder="Channel URL"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="X / Twitter">
                <Input
                  value={form.twitter}
                  onChange={(e) => setForm({ ...form, twitter: e.target.value })}
                  placeholder="@handle or URL"
                />
              </Field>
              <Field label="Discord">
                <Input
                  value={form.discord}
                  onChange={(e) => setForm({ ...form, discord: e.target.value })}
                  placeholder="username#0000 or invite"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Website">
                <Input
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://..."
                />
              </Field>
              <Field label="Email">
                <Input
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="creator@email.com"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Follow status">
                <Select
                  value={form.follow_status}
                  onValueChange={(v) =>
                    setForm({
                      ...form,
                      follow_status: v as typeof emptyCollab.follow_status,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mutual">Mutual</SelectItem>
                    <SelectItem value="following">Following</SelectItem>
                    <SelectItem value="follower">Follower</SelectItem>
                    <SelectItem value="none">Not connected</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Campaigns (comma-separated)">
                <Input
                  value={form.campaigns}
                  onChange={(e) => setForm({ ...form, campaigns: e.target.value })}
                  placeholder="Summer drop, Launch"
                />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Posts made">
                <Input
                  type="number"
                  value={form.content_count}
                  onChange={(e) => setForm({ ...form, content_count: Number(e.target.value) })}
                />
              </Field>
              <Field label="Interactions">
                <Input
                  type="number"
                  value={form.interactions}
                  onChange={(e) => setForm({ ...form, interactions: Number(e.target.value) })}
                />
              </Field>
              <Field label="Followers">
                <Input
                  type="number"
                  value={form.follower_count}
                  onChange={(e) => setForm({ ...form, follower_count: Number(e.target.value) })}
                />
              </Field>
            </div>
            <Field label="Notes">
              <Textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Collab history, deliverables, rates…"
                rows={3}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveM.mutate()} disabled={!form.name.trim() || saveM.isPending}>
              {saveM.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail / contact hub dialog */}
      <CreatorDetail
        collaborator={detail}
        orgId={orgId}
        onClose={() => setDetail(null)}
        onEdit={(c) => {
          setDetail(null);
          openEdit(c);
        }}
      />
    </div>
  );
}

/* ------------------------- Import creators ------------------------ */

function ImportButton({ orgId }: { orgId: string | null }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const runImport = useServerFn(importCreators);
  const [open, setOpen] = useState(false);
  const [parsed, setParsed] = useState<ImportedCreator[] | null>(null);
  const [parsing, setParsing] = useState(false);
  const [fileName, setFileName] = useState("");

  const importM = useMutation({
    mutationFn: () =>
      runImport({
        data: { org_id: orgId!, creators: parsed! },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["collaborators"] });
      toast.success(`Imported ${r.imported} new, updated ${r.merged} existing creators.`);
      setOpen(false);
      setParsed(null);
      setFileName("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const onFile = async (file: File) => {
    setParsing(true);
    setFileName(file.name);
    try {
      const rows = await parseImportFile(file);
      if (rows.length === 0) {
        toast.error("No creators found in that file.");
        setParsed(null);
      } else {
        setParsed(rows);
      }
    } catch (e) {
      toast.error((e as Error).message);
      setParsed(null);
    } finally {
      setParsing(false);
    }
  };

  const followCounts = useMemo(() => {
    const c = { mutual: 0, following: 0, follower: 0, none: 0 };
    for (const r of parsed ?? []) c[r.follow_status ?? "none"]++;
    return c;
  }, [parsed]);

  return (
    <>
      <Button size="sm" variant="outline" disabled={!orgId} onClick={() => setOpen(true)}>
        <Upload className="mr-1 h-4 w-4" /> Import
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import your creator network</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">
                Rebuild your network from your TikTok data
              </p>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                <li>
                  TikTok app → <b>Settings → Account → Download your data</b>
                </li>
                <li>
                  Choose <b>JSON</b> format, then request &amp; download the file
                </li>
                <li>Upload the .zip (or .json) here</li>
              </ol>
              <p className="mt-1">
                Your following &amp; followers become collaborators with the right follow status. A{" "}
                <b>.csv</b> list works too.
              </p>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".zip,.json,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
                e.target.value = "";
              }}
            />

            <Button
              variant="outline"
              className="w-full"
              onClick={() => fileRef.current?.click()}
              disabled={parsing}
            >
              {parsing ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="mr-1 h-4 w-4" />
              )}
              {fileName || "Choose file (.zip / .json / .csv)"}
            </Button>

            {parsed && (
              <div className="rounded-lg border p-3">
                <p className="font-medium">{parsed.length} creators found</p>
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  {followCounts.mutual > 0 && <span>{followCounts.mutual} mutual</span>}
                  {followCounts.following > 0 && <span>{followCounts.following} following</span>}
                  {followCounts.follower > 0 && <span>{followCounts.follower} followers</span>}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Duplicates are merged automatically.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => importM.mutate()} disabled={!parsed || importM.isPending}>
              {importM.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Import {parsed ? `${parsed.length}` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* --------------------- Creator detail / hub ---------------------- */

const CHANNEL_LABEL: Record<string, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube",
  email: "Email",
  discord: "Discord",
  call: "Call",
  dm: "DM",
  other: "Other",
};

function CreatorDetail({
  collaborator,
  orgId,
  onClose,
  onEdit,
}: {
  collaborator: Collaborator | null;
  orgId: string | null;
  onClose: () => void;
  onEdit: (c: Collaborator) => void;
}) {
  const qc = useQueryClient();
  const fetchInteractions = useServerFn(getInteractions);
  const add = useServerFn(addInteraction);
  const delInt = useServerFn(deleteInteraction);
  const [kind, setKind] = useState<"note" | "message" | "collab" | "campaign" | "call">("note");
  const [body, setBody] = useState("");

  const id = collaborator?.id;
  const { data: interactions, isLoading } = useQuery({
    queryKey: ["interactions", id],
    queryFn: () => fetchInteractions({ data: { collaborator_id: id! } }),
    enabled: !!id,
  });

  const addM = useMutation({
    mutationFn: () =>
      add({
        data: {
          org_id: orgId!,
          collaborator_id: id!,
          kind,
          channel: null,
          body,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["interactions", id] });
      qc.invalidateQueries({ queryKey: ["collaborators"] });
      setBody("");
      toast.success("Logged");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delM = useMutation({
    mutationFn: (iid: string) => delInt({ data: { id: iid } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["interactions", id] }),
  });

  if (!collaborator) return null;
  const c = collaborator;

  return (
    <Dialog open={!!collaborator} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <Avatar className="h-10 w-10">
              <AvatarImage src={c.avatar_url ?? undefined} alt={c.name} />
              <AvatarFallback>{initials(c.name)}</AvatarFallback>
            </Avatar>
            <span className="truncate">{c.name}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <SocialLinks c={c} big />
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => onEdit(c)}>
              <Pencil className="mr-1 h-4 w-4" /> Edit
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <Stat label="Posts" value={formatNumber(c.content_count)} />
            <Stat label="Interactions" value={formatNumber(c.interactions)} />
            <Stat label="Followers" value={formatNumber(c.follower_count)} />
          </div>

          {c.campaigns && c.campaigns.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">Campaigns</p>
              <div className="flex flex-wrap gap-1">
                {c.campaigns.map((cp) => (
                  <Badge key={cp} variant="secondary">
                    {cp}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {c.notes && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">Notes</p>
              <p className="whitespace-pre-wrap rounded-lg border bg-muted/40 p-2 text-sm">
                {c.notes}
              </p>
            </div>
          )}

          {/* Communication history */}
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Communication &amp; collab history
            </p>
            <div className="flex flex-col gap-2 rounded-lg border p-2 sm:flex-row">
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger className="sm:w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="note">Note</SelectItem>
                  <SelectItem value="message">Message</SelectItem>
                  <SelectItem value="collab">Collab</SelectItem>
                  <SelectItem value="campaign">Campaign</SelectItem>
                  <SelectItem value="call">Call</SelectItem>
                </SelectContent>
              </Select>
              <Input
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && body.trim()) addM.mutate();
                }}
                placeholder="Log a message, collab, or note…"
                className="flex-1"
              />
              <Button
                onClick={() => addM.mutate()}
                disabled={!body.trim() || addM.isPending || !orgId}
              >
                {addM.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </Button>
            </div>

            <div className="mt-3 space-y-2">
              {isLoading ? (
                <Skeleton className="h-12 w-full rounded-lg" />
              ) : !interactions || interactions.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No history yet. Log your first interaction above.
                </p>
              ) : (
                interactions.map((it) => (
                  <div
                    key={it.id}
                    className="group flex items-start gap-2 rounded-lg border bg-card p-2 text-sm"
                  >
                    <Badge variant="outline" className="shrink-0 capitalize">
                      {it.kind}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-wrap break-words">{it.body}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {it.channel ? `${CHANNEL_LABEL[it.channel] ?? it.channel} · ` : ""}
                        {relativeDate(it.occurred_at)}
                      </p>
                    </div>
                    <button
                      onClick={() => delM.mutate(it.id)}
                      className="text-muted-foreground opacity-0 transition hover:text-destructive group-hover:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card p-2">
      <p className="text-base font-semibold">{value}</p>
      <p className="text-muted-foreground">{label}</p>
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
    const fallback = s.tiktok ? "TikTok" : s.instagram ? "Instagram" : s.youtube ? "YouTube" : s.twitter ? "X" : null;
    return platformSearchUrl(c.platform, c.name) ?? (fallback && platformSearchUrl(fallback, c.name));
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
