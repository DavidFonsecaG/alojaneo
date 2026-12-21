import {
  Ban,
  Building2,
  CheckCircle2,
  KeyRound,
  Pencil,
  Sparkles,
  Trash2,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { Card, Spinner } from "../components/ui";
import { useAuditEvents } from "../lib/hooks";
import type { AuditEvent } from "../types";

const DESCRIPTORS: Record<
  string,
  { icon: LucideIcon; verb: string; tone: string; bg: string }
> = {
  "hotel.created": {
    icon: Building2,
    verb: "created hotel",
    tone: "text-blue-600",
    bg: "bg-blue-50",
  },
  "hotel.updated": {
    icon: Pencil,
    verb: "updated hotel",
    tone: "text-neutral-600",
    bg: "bg-neutral-100",
  },
  "hotel.suspended": {
    icon: Ban,
    verb: "suspended hotel",
    tone: "text-destructive",
    bg: "bg-destructive/10",
  },
  "hotel.reactivated": {
    icon: CheckCircle2,
    verb: "reactivated hotel",
    tone: "text-emerald-600",
    bg: "bg-emerald-50",
  },
  "hotel.deleted": {
    icon: Trash2,
    verb: "deleted hotel",
    tone: "text-destructive",
    bg: "bg-destructive/10",
  },
  "hotel.signup": {
    icon: Sparkles,
    verb: "signed up",
    tone: "text-emerald-600",
    bg: "bg-emerald-50",
  },
  "user.added": {
    icon: UserPlus,
    verb: "added user",
    tone: "text-blue-600",
    bg: "bg-blue-50",
  },
  "user.reset_password": {
    icon: KeyRound,
    verb: "sent a reset code to",
    tone: "text-neutral-600",
    bg: "bg-neutral-100",
  },
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function actorName(e: AuditEvent): string {
  if (e.action === "hotel.signup") return e.actor_email ?? "A new hotel";
  return e.actor_email ?? (e.actor_type === "system" ? "System" : "Owner");
}

function metaTag(e: AuditEvent): string | null {
  const via = e.metadata?.via;
  if (via === "google") return "via Google";
  if (via === "password") return "via email";
  const role = e.metadata?.role;
  if (typeof role === "string") return role;
  return null;
}

export function ActivityPage() {
  const q = useAuditEvents();
  const events = q.data ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Activity</h1>
        <p className="text-sm text-muted-foreground">
          Recent platform events. Kept for 90 days.
        </p>
      </div>

      {q.isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : q.isError ? (
        <Card className="p-6 text-sm text-destructive">
          {(q.error as Error).message}
        </Card>
      ) : events.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          No activity yet.
        </Card>
      ) : (
        <Card className="divide-y divide-border">
          {events.map((e) => {
            const d = DESCRIPTORS[e.action] ?? {
              icon: Sparkles,
              verb: e.action,
              tone: "text-neutral-600",
              bg: "bg-neutral-100",
            };
            const Icon = d.icon;
            const tag = metaTag(e);
            return (
              <div key={e.id} className="flex items-center gap-3 px-4 py-3">
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-full ${d.bg} ${d.tone}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">{actorName(e)}</span>{" "}
                  <span className="text-muted-foreground">{d.verb}</span>{" "}
                  {e.target_label && (
                    <span className="font-medium">{e.target_label}</span>
                  )}
                  {tag && (
                    <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-xs capitalize text-muted-foreground">
                      {tag}
                    </span>
                  )}
                </div>
                <time
                  className="shrink-0 text-xs text-muted-foreground"
                  title={new Date(e.created_at).toLocaleString()}
                >
                  {relativeTime(e.created_at)}
                </time>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
