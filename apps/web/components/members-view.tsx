"use client";

import { isSlackPlaceholderEmail } from "@/lib/auth/placeholder-email";
import type { Locale } from "@/lib/locale";

import { useState } from "react";
import { Copy, Link2, Loader2, Mail, RefreshCw, Send, UserMinus, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { errorCopyKey } from "@/lib/error-copy";

import { PageHeader, PageLoadError, SearchInput } from "@/components/page-header";
import { ChannelLogo } from "@/components/brand-icons";
import { PersonAvatar } from "@/components/person-avatar";
import { DataTable, RowActionsMenu, type DataTableColumn } from "@/components/data-table";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useWorkbenchOrg } from "@/components/workbench-state";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { batchInviteOrgMembers, disableInviteLink, fetchInviteLink, resetInviteLink } from "@/lib/api/real-client";
import { authClient } from "@/lib/auth/client";
import { useLocale, type TranslationKey } from "@/lib/i18n";
import { INVITE_BATCH_MAX, parseInviteEmails } from "@/lib/invite-emails";
import type { MemberChatAppsRow } from "@/lib/member-chat-apps";
import type { InvitationRow, MemberRow } from "@/lib/members-data";
import { membersResource, useOrgResource } from "@/lib/org-data";
import { cn, visibleEmail } from "@/lib/utils";

type Role = "admin" | "member";
type AuthError = { code?: string; message?: string; status?: number } | null | undefined;
type MembersTab = "members" | "invites";
type InviteTab = "email" | "link";
/** Per-address result for a batch of email invitations. */
type InviteResult = { email: string; link: string | null; error: TranslationKey | null };

const ROLES: Role[] = ["member", "admin"];
type RoleFilter = "all" | Role;

/** Override the DataTable defaults with a 42px header, 13px header text and 16px horizontal row padding. */
const HEAD = "h-[42px] text-[13px]";
const CELL = "py-3";

function asRole(role: string | null): Role {
  return role === "admin" ? "admin" : "member";
}

function roleKey(role: string | null): TranslationKey {
  return asRole(role) === "admin" ? "orgsRoleAdmin" : "orgsRoleMember";
}

/** The invitation ID identifies the link. Invitees open it with the email address on the invitation. */
function inviteLink(origin: string, invitationId: string): string {
  return `${origin}/invite/${encodeURIComponent(invitationId)}`;
}

/** Anyone signed in can use this reusable team invite link to join as a member. */
function joinLink(origin: string, token: string): string {
  return `${origin}/join/${encodeURIComponent(token)}`;
}

/**
 * The Members page reads and writes via Better Auth's organization API. Only admins can invite, change roles or
 * remove members. The server prevents the last admin from leaving, being removed or being demoted.
 * Show actions by role. Members can leave from /account. Use toasts for action results and inline errors for reads
 * and form fields.
 */
export function MembersView({ emailInvites, emailSetupPending }: { emailInvites: boolean; emailSetupPending: boolean }) {
  const { locale, t } = useLocale();
  const workbench = useWorkbenchOrg();
  const { data: session } = authClient.useSession();
  const organizationId = workbench.orgId;
  const isAdmin = workbench.role === "admin";
  const myUserId = session?.user.id ?? null;

  const loaded = useOrgResource(organizationId ? membersResource(organizationId, isAdmin) : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<MemberRow | null>(null);
  const [tab, setTab] = useState<MembersTab>("members");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [query, setQuery] = useState("");
  const [now] = useState(() => Date.now());

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteTab, setInviteTab] = useState<InviteTab>("email");
  const [emailsText, setEmailsText] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<Role>("member");
  const [results, setResults] = useState<InviteResult[] | null>(null);
  /** Reusable invite token. Undefined means it has not loaded yet. Null means there is no link. */
  const [joinToken, setJoinToken] = useState<string | null | undefined>(undefined);
  /**
   * Why the last read of the link failed. A failed read is not "no link": the tab then offers a retry instead of
   * Create, which would replace a link people may already have.
   */
  const [joinTokenError, setJoinTokenError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const reload = () => void loaded.reload();

  async function run(
    key: string,
    action: () => Promise<{ error?: AuthError }>,
    messages: { error: string; success?: string },
  ): Promise<boolean> {
    if (busy) return false;
    setBusy(key);
    const result = await action().catch((error: unknown) => ({ error: { message: error instanceof Error ? error.message : undefined } }));
    setBusy(null);
    if (result.error) {
      toast.error(messages.error, { description: t(errorCopyKey(result.error)) });
      return false;
    }
    if (messages.success) toast.success(messages.success);
    reload();
    return true;
  }

  function openInvite() {
    setEmailsText("");
    setEmailError(null);
    setInviteRole("member");
    setResults(null);
    setInviteTab("email");
    setInviteOpen(true);
  }

  const parsedInvite = parseInviteEmails(emailsText);
  const parsedInviteCount = parsedInvite.emails.length;
  const overBatchLimit = parsedInviteCount > INVITE_BATCH_MAX;
  const liveEmailError = overBatchLimit ? t("membersInviteTooMany", { max: INVITE_BATCH_MAX }) : emailError;

  /**
   * Submit up to INVITE_BATCH_MAX email addresses in a single backend batch request so each batch consumes
   * one HTTP request while still enforcing permission, member-cap and per-team 24-hour email limits.
   * Show success or failure separately for each address.
   */
  async function onInvite(event: React.FormEvent) {
    event.preventDefault();
    if (!organizationId || busy) return;
    const { emails, invalid } = parsedInvite;
    if (emails.length > INVITE_BATCH_MAX) {
      setEmailError(t("membersInviteTooMany", { max: INVITE_BATCH_MAX }));
      return;
    }
    if (invalid.length > 0) {
      setEmailError(t("membersInviteEmailInvalid", { emails: invalid.slice(0, 3).join(", ") }));
      return;
    }
    if (emails.length === 0) {
      setEmailError(t("membersInviteEmailRequired"));
      return;
    }
    setBusy("invite");
    const response = await batchInviteOrgMembers(organizationId, { emails, role: inviteRole });
    setBusy(null);
    if (response.status === 400 && response.body.error === "invite_batch_limit") {
      setEmailError(t("membersInviteTooMany", { max: INVITE_BATCH_MAX }));
      return;
    }
    let done: InviteResult[];
    if (response.status === 200 && Array.isArray(response.body.results)) {
      done = response.body.results.map((row) => ({
        email: row.email,
        link: row.id ? inviteLink(window.location.origin, row.id) : null,
        error: row.error ? errorCopyKey(row.error) : null,
      }));
    } else {
      const code =
        typeof response.body.code === "string"
          ? response.body.code
          : typeof response.body.error === "string"
            ? response.body.error
            : undefined;
      const fallbackError = errorCopyKey({ code, status: response.status || undefined });
      done = emails.map((target) => ({ email: target, link: null, error: fallbackError }));
    }
    const sentCount = done.filter((row) => !row.error).length;
    if (sentCount === done.length) toast.success(t("membersInviteSentCount", { count: sentCount }));
    else if (sentCount === 0) toast.error(t("membersErrorInvite"));
    else toast.warning(t("membersInvitePartial", { sent: sentCount, total: done.length }));
    setResults(done);
    if (sentCount > 0) reload();
  }

  /** Resending extends an active invitation's expiry and sends another email. Replace an expired invitation before revoking the old one. */
  async function onResend(invitation: InvitationRow) {
    if (!organizationId) return;
    const expired = new Date(invitation.expiresAt).getTime() <= now;
    await run(
      `resend:${invitation.id}`,
      async () => {
        const resent = await authClient.organization.inviteMember({
          email: invitation.email,
          role: asRole(invitation.role),
          organizationId,
          resend: true,
        });
        const newId = (resent.data as { id?: string } | null)?.id;
        if (!resent.error && expired && newId && newId !== invitation.id) {
          await authClient.organization.cancelInvitation({ invitationId: invitation.id }).catch(() => undefined);
        }
        return resent;
      },
      { error: t("membersErrorResend"), success: t("membersInviteResent", { email: invitation.email }) },
    );
  }

  async function loadJoinToken() {
    if (!organizationId) return;
    setJoinTokenError(null);
    const result = await fetchInviteLink(organizationId).catch(() => null);
    const token = result?.status === 200 ? result.body?.token : undefined;
    if (typeof token === "string" || token === null) setJoinToken(token);
    else setJoinTokenError(result ? String(result.body?.error ?? `HTTP ${result.status}`) : "NETWORK_ERROR");
  }

  async function onResetLink() {
    if (!organizationId || busy) return;
    setBusy("link");
    const result = await resetInviteLink(organizationId).catch(() => null);
    setBusy(null);
    setConfirmReset(false);
    if (result?.status !== 200 || typeof result.body?.token !== "string") {
      toast.error(t("membersErrorLink"), { description: t(errorCopyKey(result ? String(result.body?.error ?? `HTTP ${result.status}`) : "NETWORK_ERROR")) });
      return;
    }
    const created = joinToken === null;
    setJoinToken(result.body.token);
    toast.success(created ? t("membersLinkCreated") : t("membersLinkReset"));
  }

  async function onDisableLink() {
    if (!organizationId || busy) return;
    setBusy("link");
    const result = await disableInviteLink(organizationId).catch(() => null);
    setBusy(null);
    if (result?.status !== 200) {
      toast.error(t("membersErrorLink"), { description: t(errorCopyKey(result ? String(result.body?.error ?? `HTTP ${result.status}`) : "NETWORK_ERROR")) });
      return;
    }
    setJoinToken(null);
    toast.success(t("membersLinkDisabled"));
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t("membersLinkCopied"));
    } catch {
      toast.error(t("membersCopyFailed"), { description: link });
    }
  }

  async function onConfirmRemove() {
    if (!organizationId || !confirmRemove) return;
    const member = confirmRemove;
    const ok = await run(
      `remove:${member.id}`,
      () => authClient.organization.removeMember({ memberIdOrEmail: member.id, organizationId }),
      { error: t("membersErrorRemove"), success: t("membersRemoved", { name: member.user.name }) },
    );
    if (ok) {
      setConfirmRemove(null);
      setJoinToken(null);
    }
  }

  if (!organizationId) return null;

  const members = loaded.error ? null : (loaded.data?.members ?? null);
  const invitations = loaded.error ? null : (loaded.data?.invitations ?? null);
  const chatApps = loaded.error ? null : (loaded.data?.chatApps ?? null);
  const needle = query.trim().toLowerCase();
  const visibleMembers = (members ?? []).filter((member) => {
    if (roleFilter !== "all" && asRole(member.role) !== roleFilter) return false;
    if (!needle) return true;
    return member.user.name.toLowerCase().includes(needle) || visibleEmail(member.user.email).toLowerCase().includes(needle);
  });
  const visibleInvitations = (invitations ?? []).filter((invitation) => !needle || invitation.email.toLowerCase().includes(needle));
  const inviterName = (inviterId: string | null | undefined) => {
    const inviter = members?.find((member) => member.userId === inviterId);
    return inviter ? inviter.user.name || visibleEmail(inviter.user.email) : "—";
  };
  const showInvites = isAdmin && tab === "invites";

  const renderIdentity = (member: MemberRow) => (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <PersonAvatar id={member.userId} label={member.user.name || visibleEmail(member.user.email)} className="size-[34px] text-sm" />
      <div className="min-w-0">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
          <span className="truncate">{member.user.name}</span>
          {member.userId === myUserId ? (
            <Badge variant="secondary" className="h-auto px-[7px] py-px">
              {t("membersYou")}
            </Badge>
          ) : null}
        </p>
        <p className="truncate text-[13px] text-muted-foreground">{isSlackPlaceholderEmail(member.user.email) ? "Slack" : visibleEmail(member.user.email)}</p>
      </div>
    </div>
  );

  const renderRole = (member: MemberRow) => {
    const role = asRole(member.role);
    if (!isAdmin || member.userId === myUserId || isSlackPlaceholderEmail(member.user.email)) {
      return <span className="text-[13px] font-medium text-foreground">{t(roleKey(member.role))}</span>;
    }
    return (
      <Select
        value={role}
        disabled={busy !== null}
        onValueChange={(next) => {
          if (next !== "admin" && next !== "member") return;
          if (next === role) return;
          void run(
            `role:${member.id}`,
            () => authClient.organization.updateMemberRole({ memberId: member.id, role: next, organizationId: organizationId ?? "" }),
            {
              error: t("membersErrorRole"),
              success: t("membersRoleChanged", { name: member.user.name, role: t(roleKey(next)) }),
            },
          );
        }}
      >
        <SelectTrigger size="sm" className="w-28 text-[13px] font-medium" aria-label={t("membersRoleLabel")}>
          {busy === `role:${member.id}` ? <Loader2 className="animate-spin text-muted-foreground" /> : null}
          <SelectValue>{(value) => t(roleKey(value as string))}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start">
          {ROLES.map((item) => (
            <SelectItem key={item} value={item}>
              {t(roleKey(item))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  };

  const renderActions = (member: MemberRow) => {
    if (member.userId === myUserId) return <span className="inline-block size-8" aria-hidden />;
    return (
      <RowActionsMenu label={t("rowActions")} disabled={busy !== null}>
        <DropdownMenuItem variant="destructive" onClick={() => setConfirmRemove(member)}>
          <UserMinus />
          {t("membersRemove")}
        </DropdownMenuItem>
      </RowActionsMenu>
    );
  };

  const columns: DataTableColumn<MemberRow>[] = [
    {
      id: "name",
      header: t("membersColMember"),
      sortValue: (member) => member.user.name || visibleEmail(member.user.email),
      headClassName: `${HEAD} pl-4`,
      cellClassName: `${CELL} pl-4`,
      cell: (member) => <div className="min-w-56">{renderIdentity(member)}</div>,
    },
    {
      id: "role",
      header: t("membersRoleLabel"),
      sortValue: (member) => (asRole(member.role) === "admin" ? 0 : 1),
      headClassName: `${HEAD} w-[150px]`,
      cellClassName: CELL,
      cell: renderRole,
    },
    {
      id: "chatApps",
      header: t("membersColChatApps"),
      sortValue: (member) => {
        const row = chatApps?.get(member.userId);
        return -(Number(row?.whatsapp ?? false) + Number(row?.telegram ?? false) + Number(row?.imessage ?? false));
      },
      headClassName: `${HEAD} w-[130px]`,
      cellClassName: CELL,
      cell: (member) => <ChatAppsCell row={chatApps?.get(member.userId) ?? null} known={chatApps !== null} />,
    },
    {
      id: "joined",
      header: t("membersColJoined"),
      sortValue: (member) => new Date(member.createdAt).getTime() || null,
      firstDirection: "desc",
      headClassName: `${HEAD} w-[140px]`,
      cellClassName: CELL,
      cell: (member) => <span className="text-[13px] text-foreground/80 tabular-nums">{formatDate(member.createdAt, locale)}</span>,
    },
    ...(isAdmin
      ? [
          {
            id: "actions",
            header: <span className="sr-only">{t("membersColActions")}</span>,
            headClassName: `${HEAD} w-14`,
            cellClassName: `${CELL} pr-3 text-right`,
            cell: renderActions,
          } satisfies DataTableColumn<MemberRow>,
        ]
      : []),
  ];

  const removeBusy = confirmRemove ? busy === `remove:${confirmRemove.id}` : false;

  const roleSelect = (
    <Select value={roleFilter} onValueChange={(next) => setRoleFilter((next as RoleFilter | null) ?? "all")}>
      <SelectTrigger className="h-[38px] w-full sm:w-36" aria-label={t("membersFilterRoleLabel")}>
        <SelectValue>{(value) => (value === "all" ? t("membersFilterAll") : t(roleKey(value as string)))}</SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end">
        {(["all", "admin", "member"] as RoleFilter[]).map((value) => (
          <SelectItem key={value} value={value}>
            {value === "all" ? t("membersFilterAll") : t(roleKey(value))}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const membersTable = (
    <DataTable
      label={t("membersTitle")}
      rows={visibleMembers}
      columns={columns}
      getRowId={(member) => member.id}
      rowClassName={() => "hover:bg-row-hover"}
      defaultSort={{ id: "joined", direction: "asc" }}
      resetKey={`${roleFilter}|${query}`}
      loading={members === null}
      renderMobileRow={(member) => (
        <div className="flex items-center gap-3">
          {renderIdentity(member)}
          <div className="flex shrink-0 items-center gap-1">
            {renderRole(member)}
            {isAdmin ? renderActions(member) : null}
          </div>
        </div>
      )}
      empty={
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-8 text-center">
          <p className="text-sm text-muted-foreground">{t("membersSearchEmpty")}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setRoleFilter("all");
              setQuery("");
            }}
          >
            {t("membersClearFilters")}
          </Button>
        </div>
      }
    />
  );

  const invitesPanel = (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {invitations === null ? (
        <div aria-busy="true" className="divide-y divide-border">
          {[0, 1].map((index) => (
            <div key={index} aria-hidden className="flex h-[62px] items-center gap-3 px-4">
              <Skeleton className="size-[34px] rounded-full" />
              <Skeleton className="h-3.5 w-48" />
            </div>
          ))}
        </div>
      ) : visibleInvitations.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {invitations.length === 0 ? t("membersInvitesEmpty") : t("membersSearchEmpty")}
        </p>
      ) : (
        <>
          <div
            aria-hidden
            className="hidden h-[42px] grid-cols-[minmax(0,1fr)_90px_120px_130px_240px] items-center gap-3 border-b border-border bg-muted/30 pr-3 pl-4 text-[13px] font-medium text-muted-foreground md:grid"
          >
            <span>{t("membersInviteEmail")}</span>
            <span>{t("membersRoleLabel")}</span>
            <span>{t("membersColInvitedBy")}</span>
            <span>{t("membersColStatus")}</span>
            <span />
          </div>
          <ul aria-label={t("membersTabInvites")} className="divide-y divide-border">
            {visibleInvitations.map((invitation) => {
              const expired = new Date(invitation.expiresAt).getTime() <= now;
              return (
                <li
                  key={invitation.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 hover:bg-row-hover md:grid md:min-h-[62px] md:grid-cols-[minmax(0,1fr)_90px_120px_130px_240px] md:pr-3"
                >
                  <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
                    <span className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <Mail className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 truncate text-sm font-medium text-foreground">{invitation.email}</span>
                  </div>
                  <span className="text-[13px] font-medium text-foreground">{t(roleKey(invitation.role))}</span>
                  <span className="truncate text-[13px] text-foreground/80">{inviterName(invitation.inviterId)}</span>
                  <span className="text-[13px]">
                    {expired ? (
                      <Badge variant="warning">{t("membersInviteExpired")}</Badge>
                    ) : (
                      <span className="text-muted-foreground">
                        {t("membersInviteExpires", { date: formatDate(invitation.expiresAt, locale) })}
                      </span>
                    )}
                  </span>
                  <div className="ml-auto flex items-center justify-end gap-1.5">
                    {emailInvites ? <Button
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => void onResend(invitation)}
                    >
                      {busy === `resend:${invitation.id}` ? <Loader2 className="animate-spin" /> : <Send />}
                      {t("membersResendInvite")}
                    </Button> : null}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant="outline"
                            size="icon-sm"
                            aria-label={t("membersCopyLink")}
                            onClick={() => void copyLink(inviteLink(window.location.origin, invitation.id))}
                          />
                        }
                      >
                        <Link2 />
                      </TooltipTrigger>
                      <TooltipContent>{t("membersCopyLink")}</TooltipContent>
                    </Tooltip>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/5 hover:text-destructive"
                      disabled={busy !== null}
                      onClick={() =>
                        void run(
                          `cancel:${invitation.id}`,
                          () => authClient.organization.cancelInvitation({ invitationId: invitation.id }),
                          {
                            error: t("membersErrorCancel"),
                            success: t("membersInviteCancelled", { email: invitation.email }),
                          },
                        )
                      }
                    >
                      {busy === `cancel:${invitation.id}` ? <Loader2 className="animate-spin" /> : <X />}
                      {t("membersCancelInvite")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );

  const tabCount = (count: number | undefined) =>
    count === undefined ? null : (
      <span className="rounded-full bg-black/[0.06] px-[7px] py-px text-xs font-medium text-foreground/80 tabular-nums dark:bg-white/10">
        {count}
      </span>
    );

  return (
    <div className="mx-auto w-full max-w-[896px] space-y-6">
      <PageHeader
        title={t("membersTitle")}
        actions={
          isAdmin ? (
            <Button size="lg" onClick={openInvite}>
              <UserPlus />
              {t("membersInviteBtn")}
            </Button>
          ) : null
        }
      />

      {isAdmin && emailSetupPending ? (
        <p role="status" className="rounded-xl border border-border bg-muted px-4 py-3 text-sm">
          {t("membersEmailNotReady")}
        </p>
      ) : null}

      {loaded.error ? (
        <PageLoadError message={t("membersLoadError")} onRetry={reload} />
      ) : (
        <Tabs value={showInvites ? "invites" : "members"} onValueChange={(next) => setTab(next as MembersTab)} className="gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {isAdmin ? (
              <TabsList className="h-10 self-start">
                <TabsTrigger value="members" className="px-3">
                  {t("membersTitle")}
                  {tabCount(members?.length)}
                </TabsTrigger>
                <TabsTrigger value="invites" className="px-3">
                  {t("membersTabInvites")}
                  {tabCount(invitations?.length)}
                </TabsTrigger>
              </TabsList>
            ) : null}
            <div className="flex flex-col gap-3 sm:ml-auto sm:flex-row sm:items-center">
              {showInvites ? null : roleSelect}
              <SearchInput
                wrapperClassName="sm:w-[280px]"
                placeholder={t("membersSearchPlaceholder")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          </div>
          <TabsContent value="members">{membersTable}</TabsContent>
          {isAdmin ? <TabsContent value="invites">{invitesPanel}</TabsContent> : null}
        </Tabs>
      )}

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="sm:max-w-[520px]">
          {results ? (
            <>
              <DialogHeader>
                <DialogTitle>{t("membersInviteResultTitle")}</DialogTitle>
                {results.some((row) => !row.error) ? <DialogDescription>{t(emailInvites ? "membersInviteResultDesc" : "membersInviteShareLink")}</DialogDescription> : null}
              </DialogHeader>
              <ul className="max-h-72 divide-y divide-border overflow-y-auto border border-border" aria-label={t("membersInviteResultTitle")}>
                {results.map((row) => (
                  <li key={row.email} className="flex min-h-12 items-center gap-3 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{row.email}</span>
                      {row.error ? <span className="block text-[13px] text-destructive">{t(row.error)}</span> : null}
                    </span>
                    {row.link ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => void copyLink(row.link ?? "")}>
                        <Copy />
                        {t("membersCopyLink")}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={openInvite}>
                  {t("membersInviteAnother")}
                </Button>
                <Button type="button" onClick={() => setInviteOpen(false)}>
                  {t("membersInviteDone")}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <Tabs
              value={inviteTab}
              onValueChange={(next) => {
                const value = next === "link" ? "link" : "email";
                setInviteTab(value);
                if (value === "link" && joinToken === undefined) void loadJoinToken();
              }}
              className="gap-5"
            >
              <DialogHeader>
                <DialogTitle>{t("membersInviteTitle")}</DialogTitle>
              </DialogHeader>
              <TabsList className="h-10 self-start">
                <TabsTrigger value="email" className="px-3">
                  {t("membersInviteTabEmail")}
                </TabsTrigger>
                <TabsTrigger value="link" className="px-3">
                  {t("membersInviteTabLink")}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="email">
                <form className="grid gap-5" noValidate onSubmit={(event) => void onInvite(event)}>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="invite-email" className="text-sm font-medium text-foreground">
                        {t("membersInviteEmails")}
                      </label>
                      <span
                        id="invite-email-count"
                        aria-live="polite"
                        className={cn(
                          "text-xs tabular-nums",
                          overBatchLimit ? "font-medium text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {parsedInviteCount} / {INVITE_BATCH_MAX}
                      </span>
                    </div>
                    <Textarea
                      id="invite-email"
                      autoComplete="off"
                      autoFocus
                      rows={3}
                      className="max-h-48"
                      placeholder={t("membersInviteEmailsPlaceholder")}
                      value={emailsText}
                      aria-invalid={liveEmailError ? true : undefined}
                      aria-describedby={liveEmailError ? "invite-email-count invite-email-error" : "invite-email-count invite-email-hint"}
                      onChange={(event) => {
                        setEmailsText(event.target.value);
                        if (emailError) setEmailError(null);
                      }}
                    />
                    {liveEmailError ? (
                      <p id="invite-email-error" role="alert" className="text-[13px] text-destructive">
                        {liveEmailError}
                      </p>
                    ) : (
                      <p id="invite-email-hint" className="text-[13px] text-muted-foreground">
                        {t(emailInvites ? "membersInviteDesc" : "membersInviteLinkHint")}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <span id="invite-role-label" className="block text-sm font-medium text-foreground">
                      {t("membersRoleLabel")}
                    </span>
                    <Select value={inviteRole} onValueChange={(next) => setInviteRole(asRole(next as string))}>
                      <SelectTrigger className="w-40" aria-labelledby="invite-role-label">
                        <SelectValue>{(value) => t(roleKey(value as string))}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {ROLES.map((item) => (
                          <SelectItem key={item} value={item}>
                            {t(roleKey(item))}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                      {t("cancel")}
                    </Button>
                    <Button type="submit" disabled={busy === "invite" || overBatchLimit}>
                      {busy === "invite" ? <Loader2 className="animate-spin" /> : null}
                      {t(emailInvites ? "membersInviteSubmit" : "membersInviteCreate")}
                    </Button>
                  </DialogFooter>
                </form>
              </TabsContent>
              <TabsContent value="link" className="grid gap-4">
                <p className="text-sm text-muted-foreground">{t("membersLinkDesc")}</p>
                {joinTokenError ? (
                  <PageLoadError
                    message={t("syncError", { error: t(errorCopyKey(joinTokenError)) })}
                    onRetry={() => void loadJoinToken()}
                  />
                ) : joinToken === undefined ? (
                  <Skeleton className="h-9 w-full" />
                ) : joinToken ? (
                  <>
                    <div className="flex min-w-0 items-center gap-2">
                      <Input
                        readOnly
                        value={joinLink(window.location.origin, joinToken)}
                        aria-label={t("membersInviteTabLink")}
                        className="min-w-0 flex-1 bg-muted/50 text-[13px]"
                        onFocus={(event) => event.currentTarget.select()}
                      />
                      <Button type="button" variant="outline" onClick={() => void copyLink(joinLink(window.location.origin, joinToken))}>
                        <Copy />
                        {t("membersCopyLink")}
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => setConfirmReset(true)}>
                        <RefreshCw />
                        {t("membersLinkResetBtn")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/5 hover:text-destructive"
                        disabled={busy !== null}
                        onClick={() => void onDisableLink()}
                      >
                        <X />
                        {t("membersLinkDisableBtn")}
                      </Button>
                    </div>
                  </>
                ) : (
                  <Button type="button" className="self-start" disabled={busy !== null} onClick={() => void onResetLink()}>
                    {busy === "link" ? <Loader2 className="animate-spin" /> : <Link2 />}
                    {t("membersLinkCreateBtn")}
                  </Button>
                )}
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmReset} onOpenChange={(open) => (busy === "link" ? undefined : setConfirmReset(open))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("membersLinkResetTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("membersLinkResetBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === "link"}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={busy === "link"} onClick={() => void onResetLink()}>
              {busy === "link" ? <Loader2 className="animate-spin" /> : null}
              {t("membersLinkResetBtn")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmRemove !== null}
        onOpenChange={(open) => {
          if (!open && !removeBusy) setConfirmRemove(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmRemove ? t("membersRemoveConfirmTitle", { name: confirmRemove.user.name }) : ""}</AlertDialogTitle>
            <AlertDialogDescription>{t("membersRemoveConfirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeBusy}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground [background-image:none] hover:bg-destructive/90"
              disabled={removeBusy}
              onClick={() => void onConfirmRemove()}
            >
              {removeBusy ? <Loader2 className="animate-spin" /> : null}
              {t("membersRemove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The chat apps the member linked (WhatsApp, Telegram, iMessage) as their logos, or "—" for none (or when the list could not be read). */
function ChatAppsCell({ row, known }: { row: MemberChatAppsRow | null; known: boolean }) {
  const { t } = useLocale();
  const linked = known && row ? ([
    row.whatsapp ? (["whatsapp", t("membersChatAppWhatsapp")] as const) : null,
    row.telegram ? (["telegram", t("membersChatAppTelegram")] as const) : null,
    row.imessage ? (["imessage", t("membersChatAppImessage")] as const) : null,
  ].filter((app) => app !== null)) : [];
  if (linked.length === 0) return <span className="text-[13px] text-subtle-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      {linked.map(([id, label]) => (
        <Tooltip key={id}>
          <TooltipTrigger render={<span className="inline-flex size-6 items-center justify-center" />}>
            <ChannelLogo id={id} className="size-[18px]" />
            <span className="sr-only">{label}</span>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ))}
    </span>
  );
}

function formatDate(value: string | Date, locale: Locale): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "pt-BR" ? "pt-BR" : locale === "de" ? "de-DE" : "en", { year: "numeric", month: "short", day: "numeric" }).format(date);
}
