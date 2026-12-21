import { randomUUID } from "node:crypto";
import cuid from "cuid";
import { pgTable, text, timestamp, integer, bigserial, boolean, bigint, jsonb, uniqueIndex, index, foreignKey, primaryKey, check } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { STARTER_SOURCES, STARTER_STAGES } from "./credits";

export const account = pgTable("account", {
  id: text().primaryKey(),
  accountId: text().notNull(),
  providerId: text().notNull(),
  userId: text().notNull(),
  accessToken: text(),
  refreshToken: text(),
  idToken: text(),
  accessTokenExpiresAt: timestamp({ precision: 3 }),
  refreshTokenExpiresAt: timestamp({ precision: 3 }),
  scope: text(),
  password: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
}, (table) => [
  foreignKey({
    columns: [table.userId],
    foreignColumns: [user.id],
    name: "account_userId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("account_providerId_accountId_key").on(table.providerId, table.accountId),
  index("account_userId_idx").on(table.userId),
]);

export const chat = pgTable("chat", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text().notNull(),
  platform: text().notNull(),
  channelId: text().notNull(),
  chatType: text().notNull(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  threadRootId: text().default("").notNull(),
}, (table) => [
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "chat_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("chat_id_organizationId_key").on(table.id, table.organizationId),
  uniqueIndex("chat_organizationId_platform_channelId_threadRootId_key").on(table.organizationId, table.platform, table.channelId, table.threadRootId),
]);

export const chatStateCache = pgTable("chat_state_cache", {
  keyPrefix: text("key_prefix").notNull(),
  cacheKey: text("cache_key").notNull(),
  value: text().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.keyPrefix, table.cacheKey], name: "chat_state_cache_pkey"}),
  index("chat_state_cache_expires_idx").on(table.expiresAt),
]);

export const chatStateLists = pgTable("chat_state_lists", {
  keyPrefix: text("key_prefix").notNull(),
  listKey: text("list_key").notNull(),
  seq: bigserial({ mode: "bigint" }).notNull(),
  value: text().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.keyPrefix, table.listKey, table.seq], name: "chat_state_lists_pkey"}),
  index("chat_state_lists_expires_idx").on(table.expiresAt),
]);

export const chatStateLocks = pgTable("chat_state_locks", {
  keyPrefix: text("key_prefix").notNull(),
  threadId: text("thread_id").notNull(),
  token: text().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.keyPrefix, table.threadId], name: "chat_state_locks_pkey"}),
  index("chat_state_locks_expires_idx").on(table.expiresAt),
]);

export const chatStateQueues = pgTable("chat_state_queues", {
  keyPrefix: text("key_prefix").notNull(),
  threadId: text("thread_id").notNull(),
  seq: bigserial({ mode: "bigint" }).notNull(),
  value: text().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.keyPrefix, table.threadId, table.seq], name: "chat_state_queues_pkey"}),
  index("chat_state_queues_expires_idx").on(table.expiresAt),
]);

export const chatStateSubscriptions = pgTable("chat_state_subscriptions", {
  keyPrefix: text("key_prefix").notNull(),
  threadId: text("thread_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.keyPrefix, table.threadId], name: "chat_state_subscriptions_pkey"}),
]);

export const connection = pgTable("connection", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text().notNull(),
  provider: text().notNull(),
  accountLabel: text(),
  status: text().default("pending").notNull(),
  connectedByUserId: text(),
  connectedAccountId: text(),
  connectionRequestId: text(),
  remoteProjectId: text(),
  providerConfigId: text(),
  startAttemptId: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
  ownerMemberId: text(),
  remoteUserId: text().notNull(),
  allowExternalChannels: boolean().default(false).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.connectedByUserId],
    foreignColumns: [user.id],
    name: "connection_connectedByUserId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "connection_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  foreignKey({
    columns: [table.ownerMemberId],
    foreignColumns: [member.id],
    name: "connection_ownerMemberId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("connection_organizationId_provider_accountLabel_key").on(table.organizationId, table.provider, table.accountLabel),
  check("connection_external_team_only_check", sql`(("ownerMemberId" IS NULL) OR (NOT "allowExternalChannels"))`),
]);

export const connectorRevocation = pgTable("connector_revocation", {
  id: text().primaryKey().$defaultFn(randomUUID),
  remoteProjectId: text().notNull(),
  providerConfigId: text().notNull(),
  userId: text().notNull(),
  connectedAccountId: text(),
  connectionRequestId: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  nextAttemptAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  index("connector_revocation_remoteProjectId_nextAttemptAt_idx").on(table.remoteProjectId, table.nextAttemptAt),
]);

// `ARRAY['a'::text, …]` over fixed names (code constants, never input), for checks and partial indexes.
const textArray = (values: readonly string[]) => sql.raw(`ARRAY[${values.map((value) => `'${value}'::text`).join(", ")}]`);
// Grant sources of the starter stages, from STARTER_STAGE_CONFIG in credits.ts. Adding a stage there changes the
// check and index below, so `pnpm db:generate` writes the migration.
const STARTER_GRANT_SOURCES = STARTER_STAGES.map((stage) => STARTER_SOURCES[stage]);
const STARTER_LATER_SOURCES = STARTER_GRANT_SOURCES.filter((source) => source !== STARTER_SOURCES.signup);

export const creditGrant = pgTable("credit_grant", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text().notNull(),
  source: text().notNull(),
  amountMicros: bigint({ mode: "bigint" }).notNull(),
  remainingMicros: bigint({ mode: "bigint" }).notNull(),
  expiresAt: timestamp({ withTimezone: true }),
  createdAt: timestamp({ withTimezone: true }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  stripeInvoiceId: text(),
  // True only while an unpaid renewal invoice holds a bounded grace grant awaiting invoice.paid top-up.
  unpaidGrace: boolean("unpaid_grace").default(false).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "credit_grant_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("credit_grant_one_starter_per_org").on(table.organizationId).where(sql`(source = 'starter'::text)`),
  // The later starter stages are each granted at most once per team.
  uniqueIndex("credit_grant_one_starter_stage_per_org").on(table.organizationId, table.source).where(sql`(source = ANY (${textArray(STARTER_LATER_SOURCES)}))`),
  index("credit_grant_organizationId_idx").on(table.organizationId),
  uniqueIndex("credit_grant_stripeInvoiceId_key").on(table.stripeInvoiceId),
  check("credit_grant_amount_check", sql`("amountMicros" > 0)`),
  check("credit_grant_remaining_check", sql`(("remainingMicros" >= 0) AND ("remainingMicros" <= "amountMicros"))`),
  check("credit_grant_source_check", sql`(source = ANY (${textArray([...STARTER_GRANT_SOURCES, "manual", "subscription", "top_up", "auto_top_up"])}))`),
  check("credit_grant_subscription_check", sql`((source <> 'subscription'::text) OR (("stripeInvoiceId" IS NOT NULL) AND ("expiresAt" IS NOT NULL)))`),
  check("credit_grant_top_up_check", sql`((source <> ALL (ARRAY['top_up'::text, 'auto_top_up'::text])) OR (("stripeInvoiceId" IS NOT NULL) AND ("expiresAt" IS NULL OR "remainingMicros" = 0)))`),
]);

export const doc = pgTable("doc", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text().notNull(),
  createdByUserId: text(),
  title: text().notNull(),
  visibility: text().default("team").notNull(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.createdByUserId],
    foreignColumns: [user.id],
    name: "doc_createdByUserId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "doc_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  index("doc_createdByUserId_idx").on(table.createdByUserId),
  index("doc_organizationId_createdAt_id_idx").on(table.organizationId, table.createdAt, table.id),
  check("doc_visibility_check", sql`(visibility = ANY (ARRAY['team'::text, 'public'::text]))`),
]);

export const docVersion = pgTable("doc_version", {
  id: text().primaryKey().$defaultFn(cuid),
  docId: text().notNull(),
  number: integer().notNull(),
  size: integer().notNull(),
  sha256: text().notNull(),
  createdByUserId: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  sourceSha256: text().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.createdByUserId],
    foreignColumns: [user.id],
    name: "doc_version_createdByUserId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.docId],
    foreignColumns: [doc.id],
    name: "doc_version_docId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  index("doc_version_createdByUserId_idx").on(table.createdByUserId),
  uniqueIndex("doc_version_docId_number_key").on(table.docId, table.number),
  check("doc_version_number_check", sql`(number > 0)`),
  check("doc_version_size_check", sql`((size > 0) AND (size <= 20971520))`),
]);

export const invitation = pgTable("invitation", {
  id: text().primaryKey(),
  organizationId: text().notNull(),
  email: text().notNull(),
  role: text(),
  status: text().default("pending").notNull(),
  expiresAt: timestamp({ precision: 3 }).notNull(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  inviterId: text().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.inviterId],
    foreignColumns: [user.id],
    name: "invitation_inviterId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "invitation_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  index("invitation_email_idx").on(table.email),
  index("invitation_organizationId_idx").on(table.organizationId),
]);

export const mcpServer = pgTable("mcp_server", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text().notNull(),
  name: text().notNull(),
  url: text().notNull(),
  headersCiphertext: text(),
  enabled: boolean().default(true).notNull(),
  allowExternalChannels: boolean().default(false).notNull(),
  createdByUserId: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
  oauthCiphertext: text(),
}, (table) => [
  foreignKey({
    columns: [table.createdByUserId],
    foreignColumns: [user.id],
    name: "mcp_server_createdByUserId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "mcp_server_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("mcp_server_organizationId_name_key").on(table.organizationId, table.name),
  check("mcp_server_one_auth_check", sql`(("headersCiphertext" IS NULL) OR ("oauthCiphertext" IS NULL))`),
]);

export const member = pgTable("member", {
  id: text().primaryKey(),
  organizationId: text().notNull(),
  userId: text().notNull(),
  role: text().default("member").notNull(),
  defaultModel: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "member_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  foreignKey({
    columns: [table.userId],
    foreignColumns: [user.id],
    name: "member_userId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  index("member_organizationId_idx").on(table.organizationId),
  uniqueIndex("member_organizationId_userId_key").on(table.organizationId, table.userId),
  index("member_userId_idx").on(table.userId),
]);

export const message = pgTable("message", {
  id: text().primaryKey(),
  organizationId: text().notNull(),
  chatId: text().notNull(),
  seq: bigserial({ mode: "bigint" }).notNull(),
  role: text().notNull(),
  parts: jsonb().notNull(),
  status: text(),
  error: text(),
  turnId: text().notNull(),
  createdByUserId: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  finishedAt: timestamp({ precision: 3 }),
  model: text(),
  inputTokens: integer(),
  cachedInputTokens: integer(),
  outputTokens: integer(),
  costMicrosUsd: integer(),
}, (table) => [
  foreignKey({
    columns: [table.chatId, table.organizationId],
    foreignColumns: [chat.id, chat.organizationId],
    name: "message_chatId_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  foreignKey({
    columns: [table.createdByUserId],
    foreignColumns: [user.id],
    name: "message_createdByUserId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "message_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  foreignKey({
    columns: [table.turnId, table.chatId],
    foreignColumns: [table.id, table.chatId],
    name: "message_turnId_chatId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  index("message_chatId_seq_idx").on(table.chatId, table.seq),
  uniqueIndex("message_id_chatId_key").on(table.id, table.chatId),
  uniqueIndex("message_one_running_segment_per_chat").on(table.chatId).where(sql`(status = 'running'::text)`),
  index("message_organizationId_createdAt_idx").on(table.organizationId, table.createdAt),
  index("message_turnId_seq_idx").on(table.turnId, table.seq),
  check("message_cost_check", sql`(("costMicrosUsd" IS NULL) OR ((role = 'assistant'::text) AND ("costMicrosUsd" >= 0)))`),
  check("message_finished_check", sql`(("finishedAt" IS NULL) OR ((role = 'assistant'::text) AND (status = ANY (ARRAY['done'::text, 'failed'::text]))))`),
  check("message_role_check", sql`(role = ANY (ARRAY['user'::text, 'assistant'::text]))`),
  check("message_shape_check", sql`(((role = 'user'::text) AND (status IS NULL) AND (error IS NULL)) OR ((role = 'assistant'::text) AND (status IS NOT NULL) AND (id <> "turnId")))`),
  check("message_status_check", sql`((status IS NULL) OR (status = ANY (ARRAY['running'::text, 'done'::text, 'failed'::text, 'unknown'::text])))`),
  check("message_usage_check", sql`(((model IS NULL) AND ("inputTokens" IS NULL) AND ("cachedInputTokens" IS NULL) AND ("outputTokens" IS NULL)) OR ((role = 'assistant'::text) AND (model IS NOT NULL) AND ("inputTokens" >= 0) AND ("cachedInputTokens" >= 0) AND ("outputTokens" >= 0)))`),
]);

export const organization = pgTable("organization", {
  id: text().primaryKey(),
  name: text().notNull(),
  slug: text().notNull(),
  logo: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  metadata: text(),
  inviteToken: text(),
  // Fixed at creation, so billing can issue the grant after the creator leaves.
  starterCreditsEligible: boolean().default(true).notNull(),
  replyLanguage: text(),
  // Null means standard tone and no standing instructions.
  personality: text(),
  workspaceInstructions: text(),
  wakaName: text(),
  // Null inherits deployment settings. The two command fields also accept "default" to disable the override.
  defaultModel: text(),
  fastModel: text(),
  deepModel: text(),
  stripeCustomerId: text(),
  // Null on legacy settings: no recorded consent to charge a card.
  autoTopUpMode: text({ enum: ["card", "reminder"] }),
  autoTopUpAmountMicros: bigint({ mode: "bigint" }),
  autoTopUpThresholdMicros: bigint({ mode: "bigint" }),
  autoTopUpMonthlyLimitMicros: bigint({ mode: "bigint" }),
  timeZone: text(),
}, (table) => [
  uniqueIndex("organization_inviteToken_key").on(table.inviteToken),
  uniqueIndex("organization_slug_key").on(table.slug),
  uniqueIndex("organization_stripeCustomerId_key").on(table.stripeCustomerId),
  check("organization_auto_top_up_mode_check", sql`"autoTopUpMode" IN ('card', 'reminder')`),
  check("organization_auto_top_up_check", sql`((("autoTopUpAmountMicros" IS NULL) AND ("autoTopUpThresholdMicros" IS NULL) AND ("autoTopUpMonthlyLimitMicros" IS NULL)) OR (("autoTopUpAmountMicros" IS NOT NULL) AND ("autoTopUpThresholdMicros" IS NOT NULL) AND ("autoTopUpMonthlyLimitMicros" IS NOT NULL) AND ("autoTopUpAmountMicros" > 0) AND ("autoTopUpThresholdMicros" >= 0) AND ("autoTopUpMonthlyLimitMicros" > 0)))`),
]);

export const reminder = pgTable("reminder", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text().notNull(),
  createdByUserId: text(),
  title: text().notNull(),
  status: text().default("active").notNull(),
  nextRunAt: timestamp({ precision: 3 }),
  scheduleVersion: integer().default(0).notNull(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
  chatId: text(),
  dayOfMonth: integer(),
  everyMinutes: integer(),
  instruction: text().notNull(),
  kind: text().notNull(),
  localStart: timestamp({ precision: 0 }),
  minuteOfDay: integer(),
  timeZone: text().notNull(),
  weekdays: integer().array().default(sql`ARRAY[]::integer[]`),
  visibility: text().notNull(),
  executionMode: text().default("turn").notNull(),
  /**
   * How a run of this task gets its context. conversation: the run continues the destination chat's Eve session.
   * task: each run starts a fresh Eve session with this task's own memory and its recent run outcomes. NULL is a task
   * created before the choice existed: personal tasks continue the conversation and team tasks run as task, which is
   * also the only mode a team task can have.
   */
  contextMode: text(),
  /**
   * Optional human-authorized per-run AIsa data spend cap in micro-USD (>= 0). NULL keeps the default
   * automatic limits ($0.05/call, $0.20/turn). 0 blocks paid or uncapped AIsa calls on this task.
   */
  aisaBudgetMicros: bigint({ mode: "number" }),
}, (table) => [
  foreignKey({
    columns: [table.chatId, table.organizationId],
    foreignColumns: [chat.id, chat.organizationId],
    name: "reminder_chatId_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  foreignKey({
    columns: [table.createdByUserId],
    foreignColumns: [user.id],
    name: "reminder_createdByUserId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "reminder_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  index("reminder_chatId_idx").on(table.chatId),
  uniqueIndex("reminder_memory_chat_key").on(table.chatId).where(sql`("executionMode" = 'memory'::text)`),
  index("reminder_organizationId_status_idx").on(table.organizationId, table.status),
  index("reminder_status_nextRunAt_idx").on(table.status, table.nextRunAt),
  check("reminder_execution_mode_check", sql`(("executionMode" = ANY (ARRAY['turn'::text, 'memory'::text])) AND (("executionMode" <> 'memory'::text) OR (("chatId" IS NOT NULL) AND (visibility = 'org'::text) AND ("createdByUserId" IS NULL))))`),
  check("reminder_schedule_check", sql`((weekdays IS NOT NULL) AND (((kind = 'once'::text) AND ("localStart" IS NOT NULL) AND ("minuteOfDay" IS NULL) AND (cardinality(weekdays) = 0) AND ("dayOfMonth" IS NULL) AND ("everyMinutes" IS NULL)) OR ((kind = 'weekly'::text) AND ("localStart" IS NULL) AND (("minuteOfDay" >= 0) AND ("minuteOfDay" <= 1439)) AND ((cardinality(weekdays) >= 1) AND (cardinality(weekdays) <= 7)) AND (weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]) AND ("dayOfMonth" IS NULL) AND ("everyMinutes" IS NULL)) OR ((kind = 'monthly'::text) AND ("localStart" IS NULL) AND (("minuteOfDay" >= 0) AND ("minuteOfDay" <= 1439)) AND (cardinality(weekdays) = 0) AND (("dayOfMonth" >= 1) AND ("dayOfMonth" <= 31)) AND ("everyMinutes" IS NULL)) OR ((kind = 'interval'::text) AND ("localStart" IS NOT NULL) AND ("minuteOfDay" IS NULL) AND (cardinality(weekdays) = 0) AND ("dayOfMonth" IS NULL) AND ("everyMinutes" >= 10))))`),
  check("reminder_status_check", sql`(status = ANY (ARRAY['active'::text, 'paused'::text, 'cancelled'::text, 'completed'::text]))`),
  check("reminder_visibility_check", sql`(visibility = ANY (ARRAY['org'::text, 'personal'::text]))`),
  check("reminder_context_mode_check", sql`(("contextMode" IS NULL) OR ("contextMode" = 'task'::text) OR (("contextMode" = 'conversation'::text) AND (visibility = 'personal'::text)))`),
  check("reminder_aisa_budget_check", sql`(("aisaBudgetMicros" IS NULL) OR (("executionMode" = 'turn'::text) AND ("aisaBudgetMicros" >= 0)))`),
]);

export const reminderOccurrence = pgTable("reminder_occurrence", {
  id: text().primaryKey().$defaultFn(cuid),
  reminderId: text().notNull(),
  scheduledAt: timestamp({ precision: 3 }).notNull(),
  status: text().default("pending").notNull(),
  messageId: text(),
  error: text(),
  claimGeneration: integer().default(0).notNull(),
  executedAt: timestamp({ precision: 3 }),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  trigger: text().default("schedule").notNull(),
  triggeredByUserId: text(),
}, (table) => [
  foreignKey({
    columns: [table.messageId],
    foreignColumns: [message.id],
    name: "reminder_occurrence_messageId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.reminderId],
    foreignColumns: [reminder.id],
    name: "reminder_occurrence_reminderId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  foreignKey({
    columns: [table.triggeredByUserId],
    foreignColumns: [user.id],
    name: "reminder_occurrence_triggeredByUserId_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  uniqueIndex("reminder_occurrence_messageId_key").on(table.messageId),
  uniqueIndex("reminder_occurrence_reminderId_scheduledAt_key").on(table.reminderId, table.scheduledAt),
  index("reminder_occurrence_status_scheduledAt_idx").on(table.status, table.scheduledAt),
  check("reminder_occurrence_trigger_check", sql`((trigger = ANY (ARRAY['schedule'::text, 'manual'::text])) AND ((trigger = 'manual'::text) OR ("triggeredByUserId" IS NULL)))`),
]);

export const session = pgTable("session", {
  id: text().primaryKey(),
  expiresAt: timestamp({ precision: 3 }).notNull(),
  token: text().notNull(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
  ipAddress: text(),
  userAgent: text(),
  userId: text().notNull(),
  activeOrganizationId: text(),
}, (table) => [
  foreignKey({
    columns: [table.userId],
    foreignColumns: [user.id],
    name: "session_userId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("session_token_key").on(table.token),
  index("session_userId_idx").on(table.userId),
]);

// A removal outlives the member and user rows until explicit readmission or organization deletion.
export const slackAutoJoinBlock = pgTable("slack_auto_join_block", {
  organizationId: text("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  email: text().notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.email] }),
  check("slack_auto_join_block_email_lower", sql`${table.email} = lower(${table.email})`),
]);

export const slackConnection = pgTable("slack_connection", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text().notNull(),
  slackTeamId: text().notNull(),
  slackTeamName: text().notNull(),
  // Channel connector scope is independent of who may ask questions in Slack Connect.
  allowTeamAccountsInChannels: boolean("allow_team_accounts_in_channels").notNull().default(true),
  allowExternalChannels: boolean("allow_external_channels").notNull().default(true),
  appId: text().notNull(),
  botUserId: text().notNull(),
  botTokenSealed: text().notNull(),
  createdById: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
}, (table) => [
  foreignKey({
    columns: [table.createdById],
    foreignColumns: [user.id],
    name: "slack_connection_createdById_fkey"
  }).onUpdate("cascade").onDelete("set null"),
  foreignKey({
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    name: "slack_connection_organizationId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("slack_connection_organizationId_key").on(table.organizationId),
  uniqueIndex("slack_connection_slackTeamId_key").on(table.slackTeamId),
]);

// Scope policy lookups to both the tenant and its current Slack workspace. Disconnect clears these rows.
export const slackChannelPolicy = pgTable("slack_channel_policy", {
  id: text().primaryKey().$defaultFn(cuid),
  organizationId: text("organization_id").notNull().references(() => organization.id, { onUpdate: "cascade", onDelete: "cascade" }),
  slackTeamId: text("slack_team_id").notNull(),
  slackChannelId: text("slack_channel_id").notNull(),
  defaultModel: text("default_model"),
  allowExternalPrompt: boolean("allow_external_prompt").notNull().default(false),
  threadReplyMode: text("thread_reply_mode").notNull().default("preview"),
  newPostsMode: text("new_posts_mode").notNull().default("preview"),
  updatedByUserId: text("updated_by_user_id").references(() => user.id, { onUpdate: "cascade", onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("slack_channel_policy_org_channel_key").on(table.organizationId, table.slackChannelId),
  check("slack_channel_policy_reply_mode", sql`${table.threadReplyMode} IN ('preview', 'auto')`),
  check("slack_channel_policy_posts_mode", sql`${table.newPostsMode} IN ('preview', 'auto')`),
  check("slack_channel_policy_external_auto", sql`NOT ${table.allowExternalPrompt} OR ${table.threadReplyMode} = 'auto'`),
]);

// Retains keyed HMAC-SHA256 digests of verified real identities (email / OAuth) that have claimed the
// one-time starter credit grant across user and organization deletion, without storing plaintext identifiers.
export const starterCreditClaim = pgTable("starter_credit_claim", {
  identityHash: text("identity_hash").primaryKey(),
});

export const subscription = pgTable("subscription", {
  id: text().primaryKey(),
  plan: text().notNull(),
  referenceId: text().notNull(),
  stripeCustomerId: text(),
  stripeSubscriptionId: text(),
  status: text().default("incomplete").notNull(),
  periodStart: timestamp({ precision: 3 }),
  periodEnd: timestamp({ precision: 3 }),
  trialStart: timestamp({ precision: 3 }),
  trialEnd: timestamp({ precision: 3 }),
  cancelAtPeriodEnd: boolean().default(false),
  cancelAt: timestamp({ precision: 3 }),
  canceledAt: timestamp({ precision: 3 }),
  endedAt: timestamp({ precision: 3 }),
  seats: integer(),
  billingInterval: text(),
  stripeScheduleId: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
}, (table) => [
  foreignKey({
    columns: [table.referenceId],
    foreignColumns: [organization.id],
    name: "subscription_referenceId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  index("subscription_referenceId_idx").on(table.referenceId),
  index("subscription_stripeSubscriptionId_idx").on(table.stripeSubscriptionId),
]);

export const telegramBinding = pgTable("telegram_binding", {
  memberId: text().primaryKey(),
  telegramUserId: text(),
  codeHash: text(),
  codeExpiresAt: timestamp({ precision: 3 }),
  boundAt: timestamp({ precision: 3 }),
}, (table) => [
  foreignKey({
    columns: [table.memberId],
    foreignColumns: [member.id],
    name: "telegram_binding_memberId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("telegram_binding_codeHash_key").on(table.codeHash),
  uniqueIndex("telegram_binding_telegramUserId_key").on(table.telegramUserId),
  check("telegram_binding_code_check", sql`(("codeHash" IS NULL) = ("codeExpiresAt" IS NULL))`),
  check("telegram_binding_linked_check", sql`(("telegramUserId" IS NULL) = ("boundAt" IS NULL))`),
  check("telegram_binding_state_check", sql`(("telegramUserId" IS NOT NULL) OR ("codeHash" IS NOT NULL))`),
]);

export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull(),
  emailVerified: boolean().default(false).notNull(),
  image: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
  timeZone: text(),
  locale: text(),
  // First team creation reserves the grant even if that team is later deleted.
  starterCreditsGrantedAt: timestamp({ withTimezone: true }),
  stripeCustomerId: text(),
}, (table) => [
  uniqueIndex("user_email_key").on(table.email),
  uniqueIndex("user_stripeCustomerId_key").on(table.stripeCustomerId),
]);

export const verification = pgTable("verification", {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp({ precision: 3 }).notNull(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp({ precision: 3 }).notNull().$onUpdate(() => new Date()),
}, (table) => [
  index("verification_identifier_idx").on(table.identifier),
]);

// A member's iMessage link (Linq or Photon). `handle` is the sender's phone number or Apple ID email. `threadId` is
// the provider's chat ID, which names a chat, not a sender: it keeps the member's chat for scheduled deliveries and
// for the history purge trigger. `line` is what the link was made through: the deployment's number in E.164, or the
// Photon project ID on Photon's shared pool, which has no number of its own.
export const imessageBinding = pgTable("imessage_binding", {
  memberId: text().primaryKey(),
  handle: text(),
  threadId: text(),
  codeHash: text(),
  codeExpiresAt: timestamp({ precision: 3 }),
  boundAt: timestamp({ precision: 3 }),
  line: text(),
}, (table) => [
  foreignKey({
    columns: [table.memberId],
    foreignColumns: [member.id],
    name: "imessage_binding_memberId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("imessage_binding_codeHash_key").on(table.codeHash),
  uniqueIndex("imessage_binding_handle_key").on(table.handle),
  check("imessage_binding_code_check", sql`(("codeHash" IS NULL) = ("codeExpiresAt" IS NULL))`),
  check("imessage_binding_linked_check", sql`(("handle" IS NULL) = ("boundAt" IS NULL)) AND (("handle" IS NULL) = ("threadId" IS NULL)) AND (("handle" IS NULL) = ("line" IS NULL))`),
  check("imessage_binding_state_check", sql`(("handle" IS NOT NULL) OR ("codeHash" IS NOT NULL))`),
]);

export const whatsappBinding = pgTable("whatsapp_binding", {
  memberId: text().primaryKey(),
  waUserId: text(),
  codeHash: text(),
  codeExpiresAt: timestamp({ precision: 3 }),
  boundAt: timestamp({ precision: 3 }),
  teamNumber: text(),
}, (table) => [
  foreignKey({
    columns: [table.memberId],
    foreignColumns: [member.id],
    name: "whatsapp_binding_memberId_fkey"
  }).onUpdate("cascade").onDelete("cascade"),
  uniqueIndex("whatsapp_binding_codeHash_key").on(table.codeHash),
  uniqueIndex("whatsapp_binding_waUserId_key").on(table.waUserId),
  check("whatsapp_binding_code_check", sql`(("codeHash" IS NULL) = ("codeExpiresAt" IS NULL))`),
  check("whatsapp_binding_linked_check", sql`(("waUserId" IS NULL) = ("boundAt" IS NULL))`),
  check("whatsapp_binding_state_check", sql`(("waUserId" IS NOT NULL) OR ("codeHash" IS NOT NULL))`),
]);

export const whatsappLogin = pgTable("whatsapp_login", {
  tokenHash: text().primaryKey(),
  codeHash: text().notNull(),
  expiresAt: timestamp({ precision: 3 }).notNull(),
  waUserId: text(),
  profileName: text(),
  createdAt: timestamp({ precision: 3 }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("whatsapp_login_codeHash_key").on(table.codeHash),
  index("whatsapp_login_expiresAt_idx").on(table.expiresAt),
]);
