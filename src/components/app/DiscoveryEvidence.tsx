import { ExternalLink } from "lucide-react";
import { discoveryEvidence } from "@/lib/discovery-evidence";

export function DiscoveryEvidence({
  place,
}: {
  place: { maps_uri?: string | null; retrieved_at?: string | null };
}) {
  const evidence = discoveryEvidence(place);
  return (
    <section
      aria-label="Listing source"
      className="mt-3 rounded-lg bg-muted/50 p-3 text-xs leading-relaxed"
    >
      {evidence.sourceUrl ? (
        <a
          href={evidence.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md font-medium text-emerald focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Google Maps listing
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        </a>
      ) : (
        <p className="font-medium">Listing source link unavailable</p>
      )}
      <p className="text-muted-foreground">
        {evidence.retrievedAt ? (
          <>
            {evidence.olderThanDay ? "Older result · " : ""}Retrieved{" "}
            <time dateTime={evidence.retrievedAt}>
              {evidence.retrievedAt.slice(0, 10)} {evidence.retrievedAt.slice(11, 16)} UTC
            </time>
            {evidence.olderThanDay ? ". Search again for current details." : "."}
          </>
        ) : (
          "Retrieval date unknown. Search again for current details."
        )}
      </p>
      <p className="mt-1 text-muted-foreground">
        Listing details do not verify buying authority or stocking interest.
      </p>
    </section>
  );
}
