import { useEffect, useMemo, useRef, useState } from "react";
import { readSet, writeSet } from "@/lib/local-store";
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


export type Collaborator = Awaited<ReturnType<typeof getCollaborators>>[number];

export function platformSearchUrl(platform: string | null | undefined, name: string): string | null {
  const q = encodeURIComponent(name);
  switch ((platform ?? "").toLowerCase()) {
    case "tiktok":
      return `https://www.tiktok.com/search?q=${q}`;
    case "youtube":
      return `https://www.youtube.com/results?search_query=${q}`;
    case "instagram":
      return `https://www.google.com/search?q=${encodeURIComponent(`site:instagram.com ${name}`)}`;
    case "x":
    case "twitter":
      return `https://x.com/search?q=${q}`;
    case "linkedin":
      return `https://www.google.com/search?q=${encodeURIComponent(`site:linkedin.com/in ${name}`)}`;
    default:
      return null;
  }
}

export function CreatorCard({
  creator,
  action,
  badge,
  dimmed,
  location,
  contacted,
}: {
  creator: DiscoveredCreator;
  action: React.ReactNode;
  badge?: React.ReactNode;
  dimmed?: boolean;
  location?: string | null;
  contacted?: boolean;
}) {
  const { name, platform, description, email, socials, avatar_url, followers, po_box } = creator;
  const platforms = useMemo(() => {
    const set = new Set<string>();
    if (platform) set.add(platform);
    if (socials?.tiktok) set.add("TikTok");
    if (socials?.instagram) set.add("Instagram");
    if (socials?.youtube) set.add("YouTube");
    if (socials?.twitter) set.add("X");
    return Array.from(set);
  }, [platform, socials]);
  return (
    <div
      className={`flex items-start gap-3 rounded-lg border p-3 ${contacted ? "border-emerald/40 bg-emerald/5" : "bg-card"} ${dimmed ? "opacity-60" : ""}`}
    >
      <Avatar className="h-11 w-11 shrink-0">
        <AvatarImage src={avatar_url ?? undefined} alt={name} />
        <AvatarFallback>{initials(name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{name}</p>
          {platforms.map((p) => (
            <Badge key={p} variant="outline">
              {p}
            </Badge>
          ))}
          {followers && (
            <Badge variant="outline" className="border-primary/30 text-primary">
              <Users className="mr-1 h-3 w-3" /> {followers}
            </Badge>
          )}
          {location && (
            <Badge variant="outline" className="text-muted-foreground">
              📍 {location}
            </Badge>
          )}
          {badge}
        </div>
        {description && (
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{description}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {socials?.tiktok && (
            <IconLink href={platformSearchUrl("TikTok", name) ?? socials.tiktok} label="TikTok">
              <Music2 className="h-4 w-4" />
            </IconLink>
          )}
          {socials?.instagram && (
            <IconLink href={platformSearchUrl("Instagram", name) ?? socials.instagram} label="Instagram">
              <Instagram className="h-4 w-4" />
            </IconLink>
          )}
          {socials?.youtube && (
            <IconLink href={platformSearchUrl("YouTube", name) ?? socials.youtube} label="YouTube">
              <Youtube className="h-4 w-4" />
            </IconLink>
          )}
          {socials?.twitter && (
            <IconLink href={platformSearchUrl("X", name) ?? socials.twitter} label="X">
              <Twitter className="h-4 w-4" />
            </IconLink>
          )}
          {email && (
            <a
              href={`mailto:${email}`}
              className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <Mail className="h-3.5 w-3.5" /> {email}
            </a>
          )}
          {po_box && (
            <span className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
              📮 {po_box}
            </span>
          )}
        </div>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

// One-click platform links for a saved collaborator.
export function SocialLinks({ c, big }: { c: Collaborator; big?: boolean }) {
  const size = big ? "h-9 w-9" : "h-8 w-8";
  return (
    <>
      {c.tiktok_url && (
        <IconLink href={c.tiktok_url} label="TikTok" className={size}>
          <Music2 className="h-4 w-4" />
        </IconLink>
      )}
      {c.instagram && (
        <IconLink href={normalizeUrl(c.instagram, "instagram")} label="Instagram" className={size}>
          <Instagram className="h-4 w-4" />
        </IconLink>
      )}
      {c.youtube && (
        <IconLink href={normalizeUrl(c.youtube, "youtube")} label="YouTube" className={size}>
          <Youtube className="h-4 w-4" />
        </IconLink>
      )}
      {c.twitter && (
        <IconLink href={normalizeUrl(c.twitter, "twitter")} label="X" className={size}>
          <Twitter className="h-4 w-4" />
        </IconLink>
      )}
      {c.discord && (
        <IconLink
          href={c.discord.startsWith("http") ? c.discord : "https://discord.com"}
          label={`Discord: ${c.discord}`}
          className={size}
        >
          <MessageCircle className="h-4 w-4" />
        </IconLink>
      )}
      {c.website && (
        <IconLink href={normalizeUrl(c.website, "web")} label="Website" className={size}>
          <Globe className="h-4 w-4" />
        </IconLink>
      )}
      {c.email && (
        <IconLink href={`mailto:${c.email}`} label={`Email: ${c.email}`} className={size}>
          <Mail className="h-4 w-4" />
        </IconLink>
      )}
    </>
  );
}

export function IconLink({
  href,
  label,
  children,
  className,
}: {
  href: string;
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      title={label}
      className={`flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground ${className ?? "h-8 w-8"}`}
    >
      {children}
    </a>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function normalizeUrl(v: string, kind: "instagram" | "youtube" | "twitter" | "web"): string {
  if (/^https?:\/\//i.test(v)) return v;
  const handle = v.replace(/^@/, "");
  if (kind === "instagram") return `https://www.instagram.com/${handle}`;
  if (kind === "twitter") return `https://x.com/${handle}`;
  if (kind === "youtube") return `https://www.youtube.com/${v.startsWith("@") ? v : `@${handle}`}`;
  return `https://${v}`;
}
