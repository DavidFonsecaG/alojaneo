import { sqlUnscoped } from "../db.js";

// Records a platform activity/audit event. Best-effort: it never throws, so a
// logging hiccup can't break the action it's recording. Display fields are
// denormalized (a snapshot), and old rows are pruned opportunistically to keep
// storage bounded.

export interface AuditInput {
  action: string; // e.g. 'hotel.suspended'
  actorType?: string; // 'platform_owner' | 'system'
  actorId?: string | null;
  actorEmail?: string | null;
  targetType?: string | null; // 'hotel' | 'user'
  targetId?: string | null;
  targetLabel?: string | null;
  metadata?: Record<string, unknown> | null;
}

const RETENTION_DAYS = 90;

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    // Resolve the actor's email for display if only an id was given.
    let email = input.actorEmail ?? null;
    if (!email && input.actorId) {
      const [u] = await sqlUnscoped`
        select email from users where id = ${input.actorId}
      `;
      email = (u?.email as string) ?? null;
    }

    await sqlUnscoped`
      insert into audit_events
        (actor_type, actor_id, actor_email, action,
         target_type, target_id, target_label, metadata)
      values
        (${input.actorType ?? "system"}, ${input.actorId ?? null}, ${email},
         ${input.action}, ${input.targetType ?? null}, ${input.targetId ?? null},
         ${input.targetLabel ?? null},
         ${input.metadata ? sqlUnscoped.json(input.metadata) : null})
    `;

    // Opportunistic retention — prune on a small fraction of writes so growth
    // stays bounded without a scheduler.
    if (Math.random() < 0.02) {
      await sqlUnscoped`
        delete from audit_events
        where created_at < now() - make_interval(days => ${RETENTION_DAYS})
      `;
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[audit] record failed:", (err as Error).message);
  }
}
