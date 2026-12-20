import { AsyncLocalStorage } from "node:async_hooks";
import { getCurrentAuthEndpointContext, getCurrentDBAdapterAsyncLocalStorage } from "@better-auth/core/context";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { db, requireRow, starterClaimHashes, tables, transaction, type Database } from "@waka/db";
import { isPlaceholderEmail } from "@waka/db/placeholder-email";
import type { BetterAuthOptions, DBAdapter } from "better-auth";
import { APIError } from "better-auth/api";
import { organization, type OrganizationOptions } from "better-auth/plugins";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import { captureProductEvent } from "../analytics/product-server";
import { hasResendKey } from "../email";
import { setSlackAccountBlock } from "../../agent/lib/slack-member";

const authTransaction = new AsyncLocalStorage<{ tx: Database; adapter: DBAdapter }>();
const invalidInvitationStore = new AsyncLocalStorage<{ id: string | null }>();
const MAX_TEAMS_PER_USER = 3;

/** Return the active auth endpoint transaction when inside a transactionalOrganization wrapper, else top-level db. */
export function currentAuthTransaction(): Database {
  return authTransaction.getStore()?.tx ?? db;
}

export function activeAuthAdapter() {
  return authTransaction.getStore()?.adapter;
}

/** Record an invalid pending invitation inside beforeAcceptInvitation so it is cancelled after tx rollback. */
export function recordInvalidInvitationForCancellation(invitationId: string): boolean {
  const box = invalidInvitationStore.getStore();
  if (!box) return false;
  box.id = invitationId;
  return true;
}

/** Cancel pending invitations issued by `inviterUserId` and/or addressed to `email` within `organizationId`. */
export async function cancelPendingInvitations(
  database: Database,
  input: { organizationId: string; inviterUserId?: string; email?: string | null },
) {
  const emailLower = input.email?.trim().toLowerCase() || null;
  const targetConditions = [
    ...(input.inviterUserId ? [eq(tables.invitation.inviterId, input.inviterUserId)] : []),
    ...(emailLower ? [sql`lower(${tables.invitation.email}) = ${emailLower}`] : []),
  ];
  if (targetConditions.length === 0) return;
  await database
    .update(tables.invitation)
    .set({ status: "canceled" })
    .where(and(
      eq(tables.invitation.organizationId, input.organizationId),
      eq(tables.invitation.status, "pending"),
      targetConditions.length === 1 ? targetConditions[0] : or(...targetConditions),
    ));
}

/** Multi-team hosting requires a commercial license (LICENSE condition 1a). */
export async function canCreateTeam(userId?: string, database: Database = db): Promise<boolean> {
  if (process.env.WAKA_MULTI_TEAM !== "1") return (await database.$count(tables.organization)) === 0;
  if (!userId) return false;
  const managed = and(eq(tables.member.userId, userId), inArray(tables.member.role, ["admin", "owner"]));
  return (await database.$count(tables.member, managed)) < MAX_TEAMS_PER_USER;
}

// Coordinate with the deletion service's session lock. Deletion uses its own SQL, never these endpoints.
export async function lockOrganization(tx: Database, organizationId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`waka:delete-org:${organizationId}`}, 0))`);
}

type PendingTransactionHook = (() => Promise<void>) | { run: () => Promise<void> };

/**
 * Run a Better Auth organization endpoint and its hooks inside one PostgreSQL transaction.
 * Binding `isTransactionActive: true` on Better Auth's adapter ALS ensures internal `runWithTransaction` calls
 * (such as `deleteMember` and `acceptInvitation`'s `createMember`) join this outer transaction instead of
 * escaping onto the non-transactional top-level adapter, and defers queued after-commit hooks until commit.
 */
async function runInAuthTransaction<T>(
  options: BetterAuthOptions,
  work: (tx: Database) => Promise<T>,
  mutation?: "add" | "accept" | "role" | "remove" | "leave",
): Promise<T> {
  const als = await getCurrentDBAdapterAsyncLocalStorage();
  const pendingHooks: PendingTransactionHook[] = [];
  const result = await transaction(async (tx) => {
    const adapter = drizzleAdapter(tx, { provider: "pg", schema: tables })(options);
    if (mutation) {
      const { body } = getCurrentAuthEndpointContext();
      // Acceptance must use the stored invitation, never an organization supplied by the recipient.
      const organizationId = mutation === "accept"
        ? typeof body?.invitationId === "string" && (await tx.query.invitation.findFirst({
            where: { id: body.invitationId }, columns: { organizationId: true },
          }))?.organizationId
        : body?.organizationId;
      if (typeof organizationId === "string" && organizationId) {
        await lockOrganization(tx, organizationId);
        if (mutation !== "add" && mutation !== "accept") {
          // Only the last-admin checks list members on these endpoints. Better Auth otherwise
          // takes one page of members before filtering for admins, even with a dynamic seat limit.
          const findMany = adapter.findMany;
          adapter.findMany = async <R>(args: Parameters<typeof findMany>[0]): Promise<R[]> => {
            const filter = args.where?.[0];
            if (args.model === "member" && args.where?.length === 1 &&
                filter?.field === "organizationId" && filter.value === organizationId) {
              return await tx.query.member.findMany({ where: { organizationId, role: "admin" } }) as R[];
            }
            return findMany<R>(args);
          };
        }
      }
    }
    // Direct adapter calls and Better Auth's internal getCurrentAdapter must see the same transaction.
    return authTransaction.run({ tx, adapter }, () =>
      als.run({ adapter, pendingHooks, isTransactionActive: true }, () => work(tx)),
    );
  });
  for (const hook of pendingHooks) {
    await (typeof hook === "function" ? hook() : hook.run());
  }
  return result;
}

async function changedMember(result: unknown): Promise<{ organizationId: string; userId: string; role?: "admin" | "member" } | null> {
  let payload: unknown = result;
  if (payload && typeof payload === "object" && "response" in payload && !(payload instanceof Response)) {
    payload = (payload as { response?: unknown }).response;
  }
  if (payload instanceof Response) {
    if (!payload.ok) return null;
    payload = await payload.clone().json().catch(() => null);
  }
  if (!payload || typeof payload !== "object") return null;
  const record = "member" in payload ? payload.member : payload;
  if (!record || typeof record !== "object" || !("organizationId" in record) || !("userId" in record) ||
      typeof record.organizationId !== "string" || !record.organizationId ||
      typeof record.userId !== "string" || !record.userId) return null;
  const role = "role" in record ? record.role : null;
  return { organizationId: record.organizationId, userId: record.userId, role: role === "owner" || role === "admin" ? "admin" : role === "member" ? "member" : undefined };
}

function membershipEndpoint<E extends (...args: never[]) => Promise<unknown>>(
  endpoint: E,
  change: "remove" | "leave" | "join",
  options?: { trackInvalidInvitation?: boolean },
) {
  return Object.assign(async (...args: Parameters<E>) => {
    const authOptions = getCurrentAuthEndpointContext().context.options;
    const invalidBox = { id: null as string | null };
    let changed: { organizationId: string; userId: string; email: string; role?: "admin" | "member" } | null = null;
    const run = async () => {
      const result = await inTransaction();
      // After commit, outside the transaction: also (un)block the Slack account behind this email.
      if (changed) {
        if (change !== "join") {
          captureProductEvent("waka_membership_changed", { orgId: changed.organizationId, userId: changed.userId }, {
            action: change, prior_role: changed.role, account_kind: isPlaceholderEmail(changed.email) ? "placeholder" : "account",
          });
        }
        await setSlackAccountBlock(changed.organizationId, changed.email, change !== "join").catch(() => {
          console.error(JSON.stringify({ event: "waka.slack_block.failed", orgId: changed!.organizationId }));
        });
      }
      return result;
    };
    const inTransaction = () => runInAuthTransaction(authOptions, async (tx) => {
      const result = await endpoint(...args);
      const member = await changedMember(result);
      if (!member) return result;
      const { organizationId, userId } = member;
      const user = await tx.query.user.findFirst({ where: { id: userId }, columns: { email: true } }).then(requireRow);
      const email = user.email.toLowerCase();
      changed = { organizationId, userId, email, role: member.role };
      const block = tables.slackAutoJoinBlock;
      if (change !== "join") {
        await tx.insert(block).values({ organizationId, email }).onConflictDoUpdate({
          target: [block.organizationId, block.email], set: { revokedAt: sql`now()` },
        });
        await tx.update(tables.organization).set({ inviteToken: null })
          .where(and(eq(tables.organization.id, organizationId), isNotNull(tables.organization.inviteToken)));
        await cancelPendingInvitations(tx, { organizationId, inviterUserId: userId, email });
      } else {
        await tx.delete(block).where(and(eq(tables.slackAutoJoinBlock.organizationId, organizationId), eq(tables.slackAutoJoinBlock.email, email)));
      }
      return result;
    }, change === "join" ? options?.trackInvalidInvitation ? "accept" : "add" : change);
    if (!options?.trackInvalidInvitation) return run();
    try {
      return await invalidInvitationStore.run(invalidBox, run);
    } finally {
      if (invalidBox.id) {
        await db
          .update(tables.invitation)
          .set({ status: "canceled" })
          .where(and(eq(tables.invitation.id, invalidBox.id), eq(tables.invitation.status, "pending")));
      }
    }
  }, endpoint);
}

export function transactionalOrganization<const O extends OrganizationOptions>(options: O) {
  const plugin = organization(options);
  const endpoints = plugin.endpoints;
  const create = endpoints.createOrganization;
  // The plugin writes the organization and its creator membership in separate adapter calls.
  endpoints.createOrganization = Object.assign((...args: Parameters<typeof create>) => {
    const authOptions = getCurrentAuthEndpointContext().context.options;
    return runInAuthTransaction(authOptions, () => create(...args));
  }, create);
  endpoints.removeMember = membershipEndpoint(endpoints.removeMember, "remove");
  endpoints.leaveOrganization = membershipEndpoint(endpoints.leaveOrganization, "leave");
  endpoints.addMember = membershipEndpoint(endpoints.addMember, "join");
  endpoints.acceptInvitation = membershipEndpoint(endpoints.acceptInvitation, "join", { trackInvalidInvitation: true });
  const updateRole = endpoints.updateMemberRole;
  endpoints.updateMemberRole = Object.assign((...args: Parameters<typeof updateRole>) => {
    const authOptions = getCurrentAuthEndpointContext().context.options;
    return runInAuthTransaction(authOptions, () => updateRole(...args), "role");
  }, updateRole);
  return plugin;
}

export async function claimStarterCreditsForNewTeam(userId: string): Promise<boolean> {
  const tx = authTransaction.getStore()?.tx;
  if (!tx) throw new Error("Team creation requires a transaction");
  const multiTeam = process.env.WAKA_MULTI_TEAM === "1";
  // Lock the creator row for the duration of team creation so concurrent requests serialize cleanly.
  const [user] = await tx
    .select({
      id: tables.user.id,
      email: tables.user.email,
      emailVerified: tables.user.emailVerified,
      starterCreditsGrantedAt: tables.user.starterCreditsGrantedAt,
    })
    .from(tables.user)
    .where(eq(tables.user.id, userId))
    .for("no key update");
  if (!user) throw new APIError("UNAUTHORIZED");
  if (!multiTeam) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('waka:single-team', 0))`);
  }
  if (!(await canCreateTeam(userId, tx))) {
    throw new APIError("FORBIDDEN", multiTeam
      ? { code: "USER_TEAM_LIMIT_REACHED", message: "You have reached your team creation limit" }
      : { code: "TEAM_LIMIT_REACHED", message: "This deployment hosts one team" });
  }
  if (user.starterCreditsGrantedAt !== null) return false;

  const accounts = await tx
    .select({ providerId: tables.account.providerId, accountId: tables.account.accountId })
    .from(tables.account)
    .where(eq(tables.account.userId, userId));
  const { primaryHashes, lookupHashes } = starterClaimHashes({
    email: user.email,
    emailVerified: user.emailVerified,
    accounts,
  });

  if (primaryHashes.length === 0) {
    // Placeholder accounts never claim starter credits; when email verification is configured, require a verified identity.
    if (isPlaceholderEmail(user.email) || hasResendKey()) return false;
  } else {
    // Serialize concurrent claims across any shared verified email or OAuth subject in deterministic sorted lock order.
    for (const hash of [...lookupHashes].sort()) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`waka:starter-claim:${hash}`}, 0))`);
    }
    const existing = await tx
      .select({ identityHash: tables.starterCreditClaim.identityHash })
      .from(tables.starterCreditClaim)
      .where(inArray(tables.starterCreditClaim.identityHash, lookupHashes))
      .limit(1);
    await tx
      .insert(tables.starterCreditClaim)
      .values(primaryHashes.map((identityHash) => ({ identityHash })))
      .onConflictDoNothing();
    if (existing.length > 0) return false;
  }

  const claim = await tx.update(tables.user).set({ starterCreditsGrantedAt: sql`now()` })
    .where(and(eq(tables.user.id, userId), isNull(tables.user.starterCreditsGrantedAt)))
    .returning({ id: tables.user.id });
  return claim.length > 0;
}
