import { Video, CalendarClock, Mail, Building2, ExternalLink, Inbox } from "lucide-react";
import { relativeDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

export type MeetingLike = {
  subject: string;
  from?: string;
  account?: string;
  meetLink: string;
  whenISO: string | null;
  whenText: string | null;
  snippet?: string;
  lead_name?: string | null;
};

// A Google-panel-style popup for a scheduled Google Meet, mirroring LeadQuickView.
export function MeetingQuickView({
  meeting,
  onClose,
}: {
  meeting: MeetingLike | null;
  onClose: () => void;
}) {
  const open = !!meeting;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md overflow-hidden p-0">
        {meeting && (
          <div>
            <div className="bg-gradient-to-br from-emerald/15 to-emerald/5 p-5">
              <div className="flex items-start gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald/20 text-emerald">
                  <Video className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-lg font-bold leading-tight line-clamp-2">
                    {meeting.subject}
                  </h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">Google Meet</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {(meeting.whenISO || meeting.whenText) && (
                      <span className="flex items-center gap-1 font-medium text-emerald">
                        <CalendarClock className="h-3.5 w-3.5" />
                        {meeting.whenISO ? relativeDate(meeting.whenISO) : meeting.whenText}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {meeting.lead_name && (
                <div className="mt-3">
                  <Badge variant="outline" className="border-border">
                    <Building2 className="mr-1 h-3 w-3" /> {meeting.lead_name}
                  </Badge>
                </div>
              )}
            </div>

            <div className="space-y-2.5 p-5 text-sm">
              {meeting.whenText && (
                <DetailRow icon={<CalendarClock className="h-4 w-4" />}>
                  {meeting.whenText}
                </DetailRow>
              )}
              {meeting.from && (
                <DetailRow icon={<Mail className="h-4 w-4" />}>From {meeting.from}</DetailRow>
              )}
              {meeting.account && (
                <DetailRow icon={<Inbox className="h-4 w-4" />}>Inbox: {meeting.account}</DetailRow>
              )}
              {meeting.snippet && (
                <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                  {meeting.snippet}
                </p>
              )}
              <a href={meeting.meetLink} target="_blank" rel="noreferrer">
                <Button variant="hero" size="sm" className="mt-1 w-full">
                  <Video className="h-4 w-4" /> Join Meet
                  <ExternalLink className="h-3.5 w-3.5 opacity-70" />
                </Button>
              </a>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetailRow({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 text-muted-foreground">
      <span className="mt-0.5 shrink-0 text-emerald/70">{icon}</span>
      <span className="min-w-0 break-words text-foreground">{children}</span>
    </div>
  );
}
