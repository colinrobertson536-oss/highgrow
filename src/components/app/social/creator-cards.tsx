import { useMemo } from "react";
import { Music2, Users, Mail, Instagram, Youtube, Twitter } from "lucide-react";
import { getCollaborators, type DiscoveredCreator } from "@/lib/social.functions";
import { initials } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export type Collaborator = Awaited<ReturnType<typeof getCollaborators>>[number];

export function platformSearchUrl(
  platform: string | null | undefined,
  name: string,
): string | null {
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
            <IconLink
              href={platformSearchUrl("Instagram", name) ?? socials.instagram}
              label="Instagram"
            >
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
