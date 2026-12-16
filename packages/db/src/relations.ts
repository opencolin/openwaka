import { defineRelations } from "drizzle-orm";
import * as tables from "./schema";

export const relations = defineRelations(tables, (r) => ({
  user: {
    sessions: r.many.session({ from: r.user.id, to: r.session.userId }),
    accounts: r.many.account({ from: r.user.id, to: r.account.userId }),
    members: r.many.member({ from: r.user.id, to: r.member.userId }),
    invitations: r.many.invitation({ from: r.user.id, to: r.invitation.inviterId }),
    createdDocs: r.many.doc({ from: r.user.id, to: r.doc.createdByUserId }),
    publishedDocVersions: r.many.docVersion({ from: r.user.id, to: r.docVersion.createdByUserId }),
    createdMessages: r.many.message({ from: r.user.id, to: r.message.createdByUserId }),
    createdReminders: r.many.reminder({ from: r.user.id, to: r.reminder.createdByUserId }),
    triggeredOccurrences: r.many.reminderOccurrence({ from: r.user.id, to: r.reminderOccurrence.triggeredByUserId }),
    connectedConnections: r.many.connection({ from: r.user.id, to: r.connection.connectedByUserId }),
    createdMcpServers: r.many.mcpServer({ from: r.user.id, to: r.mcpServer.createdByUserId }),
    updatedSlackPolicies: r.many.slackChannelPolicy({ from: r.user.id, to: r.slackChannelPolicy.updatedByUserId }),
    slackConnections: r.many.slackConnection({ from: r.user.id, to: r.slackConnection.createdById }),
  },
  session: {
    user: r.one.user({ from: r.session.userId, to: r.user.id, optional: false }),
  },
  account: {
    user: r.one.user({ from: r.account.userId, to: r.user.id, optional: false }),
  },
  organization: {
    docs: r.many.doc({ from: r.organization.id, to: r.doc.organizationId }),
    members: r.many.member({ from: r.organization.id, to: r.member.organizationId }),
    invitations: r.many.invitation({ from: r.organization.id, to: r.invitation.organizationId }),
    chats: r.many.chat({ from: r.organization.id, to: r.chat.organizationId }),
    messages: r.many.message({ from: r.organization.id, to: r.message.organizationId }),
    reminders: r.many.reminder({ from: r.organization.id, to: r.reminder.organizationId }),
    connections: r.many.connection({ from: r.organization.id, to: r.connection.organizationId }),
    mcpServers: r.many.mcpServer({ from: r.organization.id, to: r.mcpServer.organizationId }),
    slackChannelPolicies: r.many.slackChannelPolicy({ from: r.organization.id, to: r.slackChannelPolicy.organizationId }),
    slackConnection: r.one.slackConnection({ from: r.organization.id, to: r.slackConnection.organizationId }),
    creditGrants: r.many.creditGrant({ from: r.organization.id, to: r.creditGrant.organizationId }),
    subscriptions: r.many.subscription({ from: r.organization.id, to: r.subscription.referenceId }),
  },
  creditGrant: {
    organization: r.one.organization({ from: r.creditGrant.organizationId, to: r.organization.id, optional: false }),
  },
  subscription: {
    organization: r.one.organization({ from: r.subscription.referenceId, to: r.organization.id, optional: false }),
  },
  member: {
    organization: r.one.organization({ from: r.member.organizationId, to: r.organization.id, optional: false }),
    user: r.one.user({ from: r.member.userId, to: r.user.id, optional: false }),
    connections: r.many.connection({ from: r.member.id, to: r.connection.ownerMemberId }),
    whatsappBinding: r.one.whatsappBinding({ from: r.member.id, to: r.whatsappBinding.memberId }),
    telegramBinding: r.one.telegramBinding({ from: r.member.id, to: r.telegramBinding.memberId }),
    imessageBinding: r.one.imessageBinding({ from: r.member.id, to: r.imessageBinding.memberId }),
  },
  invitation: {
    organization: r.one.organization({ from: r.invitation.organizationId, to: r.organization.id, optional: false }),
    user: r.one.user({ from: r.invitation.inviterId, to: r.user.id, optional: false }),
  },
  whatsappBinding: {
    member: r.one.member({ from: r.whatsappBinding.memberId, to: r.member.id, optional: false }),
  },
  telegramBinding: {
    member: r.one.member({ from: r.telegramBinding.memberId, to: r.member.id, optional: false }),
  },
  slackChannelPolicy: {
    organization: r.one.organization({ from: r.slackChannelPolicy.organizationId, to: r.organization.id, optional: false }),
    updatedBy: r.one.user({ from: r.slackChannelPolicy.updatedByUserId, to: r.user.id }),
  },
  imessageBinding: {
    member: r.one.member({ from: r.imessageBinding.memberId, to: r.member.id, optional: false }),
  },
  slackConnection: {
    organization: r.one.organization({ from: r.slackConnection.organizationId, to: r.organization.id, optional: false }),
    createdBy: r.one.user({ from: r.slackConnection.createdById, to: r.user.id }),
  },
  reminder: {
    organization: r.one.organization({ from: r.reminder.organizationId, to: r.organization.id, optional: false }),
    createdBy: r.one.user({ from: r.reminder.createdByUserId, to: r.user.id }),
    chat: r.one.chat({ from: [r.reminder.chatId, r.reminder.organizationId], to: [r.chat.id, r.chat.organizationId] }),
    occurrences: r.many.reminderOccurrence({ from: r.reminder.id, to: r.reminderOccurrence.reminderId }),
  },
  reminderOccurrence: {
    reminder: r.one.reminder({ from: r.reminderOccurrence.reminderId, to: r.reminder.id, optional: false }),
    message: r.one.message({ from: r.reminderOccurrence.messageId, to: r.message.id }),
    triggeredBy: r.one.user({ from: r.reminderOccurrence.triggeredByUserId, to: r.user.id }),
  },
  connection: {
    organization: r.one.organization({ from: r.connection.organizationId, to: r.organization.id, optional: false }),
    owner: r.one.member({ from: r.connection.ownerMemberId, to: r.member.id }),
    connectedBy: r.one.user({ from: r.connection.connectedByUserId, to: r.user.id }),
  },
  mcpServer: {
    organization: r.one.organization({ from: r.mcpServer.organizationId, to: r.organization.id, optional: false }),
    createdBy: r.one.user({ from: r.mcpServer.createdByUserId, to: r.user.id }),
  },
  chat: {
    organization: r.one.organization({ from: r.chat.organizationId, to: r.organization.id, optional: false }),
    messages: r.many.message({ from: [r.chat.id, r.chat.organizationId], to: [r.message.chatId, r.message.organizationId] }),
    reminders: r.many.reminder({ from: [r.chat.id, r.chat.organizationId], to: [r.reminder.chatId, r.reminder.organizationId] }),
  },
  message: {
    organization: r.one.organization({ from: r.message.organizationId, to: r.organization.id, optional: false }),
    chat: r.one.chat({ from: [r.message.chatId, r.message.organizationId], to: [r.chat.id, r.chat.organizationId], optional: false }),
    turn: r.one.message({ from: [r.message.turnId, r.message.chatId], to: [r.message.id, r.message.chatId], optional: false }),
    turnRows: r.many.message({ from: [r.message.id, r.message.chatId], to: [r.message.turnId, r.message.chatId] }),
    createdBy: r.one.user({ from: r.message.createdByUserId, to: r.user.id }),
    occurrence: r.one.reminderOccurrence({ from: r.message.id, to: r.reminderOccurrence.messageId }),
  },
  doc: {
    organization: r.one.organization({ from: r.doc.organizationId, to: r.organization.id, optional: false }),
    creator: r.one.user({ from: r.doc.createdByUserId, to: r.user.id }),
    versions: r.many.docVersion({ from: r.doc.id, to: r.docVersion.docId }),
  },
  docVersion: {
    doc: r.one.doc({ from: r.docVersion.docId, to: r.doc.id, optional: false }),
    publisher: r.one.user({ from: r.docVersion.createdByUserId, to: r.user.id }),
  },
}));
