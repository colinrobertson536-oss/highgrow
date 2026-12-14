import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, ExternalLink, Loader2, Mail, Search, Trash2 } from "lucide-react";
import {
  deleteAffiliate,
  findAffiliates,
  listAffiliates,
  saveAffiliate,
  updateAffiliate,
  type AffiliateCandidate,
} from "@/lib/affiliate.functions";
import { draftCreatorOutreach } from "@/lib/creator-outreach.functions";
import {
  AFFILIATE_STATUSES,
  buildAffiliateNote,
  DEFAULT_AFFILIATE_FLOOR,
  type AffiliateStatus,
} from "@/lib/affiliate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const PLATFORMS = ["any", "TikTok", "Instagram", "YouTube", "X"] as const;
const selectClass = "h-9 rounded-md border border-border bg-background px-2 text-sm";
const onError = (e: Error) => toast.error(e.message);

type Affiliate = Awaited<ReturnType<typeof listAffiliates>>[number];

function LinkBadge({ check }: { check: string }) {
  return check === "found" ? (
    <Badge variant="outline" className="border-primary/30 text-primary">
      Account exists
    </Badge>
  ) : (
    <Badge variant="outline" className="text-muted-foreground">
      Link not checked
    </Badge>
  );
}

function Who({
  person,
}: {
  person: {
    name: string;
    platform: string | null;
    profile_url: string;
    email: string | null;
    followers: number | null;
    description: string | null;
    link_check: string;
  };
}) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={person.profile_url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-medium hover:text-emerald"
        >
          {person.name} <ExternalLink className="h-3 w-3" />
        </a>
        {person.platform && <Badge variant="outline">{person.platform}</Badge>}
        <LinkBadge check={person.link_check} />
      </div>
      <p className="text-xs text-muted-foreground">
        {[
          person.followers != null ? `about ${person.followers.toLocaleString()} followers` : null,
          person.email ? `${person.email} (unverified)` : null,
          person.description,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}

function AffiliateRow({ affiliate, orgId }: { affiliate: Affiliate; orgId: string }) {
  const qc = useQueryClient();
  const update = useServerFn(updateAffiliate);
  const remove = useServerFn(deleteAffiliate);
  const draft = useServerFn(draftCreatorOutreach);
  const [rate, setRate] = useState(affiliate.commission_rate?.toString() ?? "");
  const [code, setCode] = useState(affiliate.discount_code ?? "");
  const [status, setStatus] = useState(affiliate.status as AffiliateStatus);
  const [email, setEmail] = useState(affiliate.email ?? "");
  const [pitch, setPitch] = useState<{ subject: string; body: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["affiliates", orgId] });

  const saveM = useMutation({
    mutationFn: () =>
      update({
        data: {
          id: affiliate.id,
          status,
          commission_rate: rate ? Number(rate) : null,
          discount_code: code.trim() || null,
          email: email.trim() || null,
        },
      }),
    onSuccess: () => {
      toast.success("Saved");
      void refresh();
    },
    onError,
  });
  const removeM = useMutation({
    mutationFn: () => remove({ data: { id: affiliate.id } }),
    onSuccess: refresh,
    onError,
  });
  // Drafts use the saved terms, never what is still being typed.
  const pitchM = useMutation({
    mutationFn: () =>
      draft({
        data: {
          name: affiliate.name,
          platform: affiliate.platform,
          handle: affiliate.handle,
          description: affiliate.description,
          followers: affiliate.followers?.toString() ?? null,
          memory: buildAffiliateNote({
            commissionRate: affiliate.commission_rate,
            discountCode: affiliate.discount_code,
          }),
          tone: "professional",
          org_id: orgId,
        },
      }),
    onSuccess: (r) => setPitch({ subject: r.subject, body: r.body }),
    onError,
  });

  return (
    <li className="space-y-3 rounded-lg border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <Who person={affiliate} />
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Remove ${affiliate.name}`}
          disabled={removeM.isPending}
          onClick={() => {
            if (confirm(`Remove ${affiliate.name} from your affiliates?`)) removeM.mutate();
          }}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <form
        className="flex flex-wrap items-end gap-2 text-xs text-muted-foreground"
        onSubmit={(e) => {
          e.preventDefault();
          saveM.mutate();
        }}
      >
        <label className="flex flex-col gap-1">
          Status
          <select
            className={selectClass}
            value={status}
            onChange={(e) => setStatus(e.target.value as AffiliateStatus)}
          >
            {AFFILIATE_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Commission %
          <Input
            type="number"
            min="0.01"
            max="100"
            step="0.01"
            className="w-28"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Discount code
          <Input className="w-32" value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          Email
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <Button type="submit" variant="outline" size="sm" disabled={saveM.isPending}>
          Save terms
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!affiliate.commission_rate || pitchM.isPending}
          title={affiliate.commission_rate ? undefined : "Save a commission rate first"}
          onClick={() => pitchM.mutate()}
        >
          {pitchM.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
          Draft pitch
        </Button>
      </form>
      {pitch && (
        <div className="space-y-2 rounded-md border p-2">
          <Input
            aria-label="Pitch subject"
            value={pitch.subject}
            onChange={(e) => setPitch({ ...pitch, subject: e.target.value })}
          />
          <Textarea
            aria-label="Pitch message"
            rows={8}
            value={pitch.body}
            onChange={(e) => setPitch({ ...pitch, body: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Check the terms before sending. Nothing is sent from here.
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void navigator.clipboard
                  .writeText(`${pitch.subject}\n\n${pitch.body}`)
                  .then(() => toast.success("Copied"));
              }}
            >
              <Copy className="mr-1 h-4 w-4" /> Copy
            </Button>
            {affiliate.email && (
              <Button variant="outline" size="sm" asChild>
                <a
                  href={`mailto:${encodeURIComponent(affiliate.email)}?subject=${encodeURIComponent(pitch.subject)}&body=${encodeURIComponent(pitch.body)}`}
                >
                  <Mail className="mr-1 h-4 w-4" /> Open in email
                </a>
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function AffiliatesSection({ orgId }: { orgId: string | null }) {
  const qc = useQueryClient();
  const list = useServerFn(listAffiliates);
  const find = useServerFn(findAffiliates);
  const save = useServerFn(saveAffiliate);
  const [niche, setNiche] = useState("");
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]>("any");
  const [floor, setFloor] = useState(String(DEFAULT_AFFILIATE_FLOOR));
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [results, setResults] = useState<AffiliateCandidate[]>([]);

  const { data: affiliates, error } = useQuery({
    queryKey: ["affiliates", orgId],
    queryFn: () => list({ data: { org_id: orgId! } }),
    enabled: !!orgId,
  });

  const findM = useMutation({
    mutationFn: () =>
      find({
        data: {
          org_id: orgId!,
          niche: niche.trim() || undefined,
          platform,
          min_followers: Number(floor) || 0,
        },
      }),
    onSuccess: (r) => {
      setResults(r);
      if (!r.length) toast.info("Nobody new passed the checks. Try a different focus.");
    },
    onError,
  });
  const saveM = useMutation({
    mutationFn: (person: Omit<AffiliateCandidate, "link_check">) =>
      save({ data: { org_id: orgId!, ...person } }),
    onSuccess: (_r, person) => {
      setResults((all) => all.filter((c) => c.profile_url !== person.profile_url));
      if (person.profile_url === link.trim()) {
        setName("");
        setLink("");
      }
      void qc.invalidateQueries({ queryKey: ["affiliates", orgId] });
    },
    onError,
  });

  const addByHand = (e: FormEvent) => {
    e.preventDefault();
    saveM.mutate({
      name: name.trim(),
      profile_url: link.trim(),
      platform: null,
      handle: null,
      email: null,
      followers: null,
      description: null,
    });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <form
          className="flex flex-wrap items-end gap-2 text-xs text-muted-foreground"
          onSubmit={(e) => {
            e.preventDefault();
            findM.mutate();
          }}
        >
          <label className="flex min-w-48 flex-1 flex-col gap-1">
            Focus (optional)
            <Input
              value={niche}
              maxLength={120}
              placeholder="glass reviewers, budtenders in Maryland…"
              onChange={(e) => setNiche(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            Platform
            <select
              className={selectClass}
              value={platform}
              onChange={(e) => setPlatform(e.target.value as typeof platform)}
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p === "any" ? "Any" : p}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Minimum followers
            <Input
              type="number"
              min="0"
              max="1000000"
              className="w-32"
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={!orgId || findM.isPending}>
            {findM.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Search className="mr-1 h-4 w-4" />
            )}
            Find affiliates
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Names come from your AI provider. YouTube, TikTok and X links are checked live and dead
          ones are dropped. Follower counts and emails are not verified.
        </p>
        <form
          className="flex flex-wrap items-end gap-2 border-t pt-3 text-xs text-muted-foreground"
          onSubmit={addByHand}
        >
          <label className="flex flex-col gap-1">
            Name
            <Input
              required
              maxLength={160}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex min-w-56 flex-1 flex-col gap-1">
            Profile link
            <Input
              required
              type="url"
              placeholder="https://"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </label>
          <Button type="submit" variant="outline" disabled={!orgId || saveM.isPending}>
            Add to list
          </Button>
        </form>
      </div>

      {results.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Found ({results.length})</h2>
          <ul className="space-y-2">
            {results.map((c) => (
              <li
                key={c.profile_url}
                className="flex items-start justify-between gap-2 rounded-lg border bg-card p-3"
              >
                <Who person={c} />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saveM.isPending}
                  onClick={() => {
                    const { link_check: _checked, ...person } = c;
                    saveM.mutate(person);
                  }}
                >
                  Add to list
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Your affiliates ({affiliates?.length ?? 0})</h2>
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        {affiliates?.length === 0 && (
          <p className="text-sm text-muted-foreground">No affiliates yet.</p>
        )}
        <ul className="space-y-2">
          {orgId && affiliates?.map((a) => <AffiliateRow key={a.id} affiliate={a} orgId={orgId} />)}
        </ul>
      </section>
    </div>
  );
}
