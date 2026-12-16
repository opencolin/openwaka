"use client";

import type { Locale } from "@/lib/locale";

import * as React from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "cn";
import { errorCopyKey } from "@/lib/error-copy";

import { ChannelCard, ChannelConnected, ChannelOpenLink, UnconfiguredChannelCard } from "@/components/channel-card";
import { ChannelLogo } from "@/components/brand-icons";
import { ChannelCardSkeleton } from "@/components/workbench-loading";
import { TelegramLinkRow } from "@/components/telegram-link-row";
import { ImessageLinkRow } from "@/components/imessage-link-row";
import { WhatsappLinkDialog, WhatsappRegionHelp } from "@/components/whatsapp-link-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { ChannelsStaleBanner } from "@/components/channels-stale-banner";
import { PageHeader, PageLoadError } from "@/components/page-header";
import {
  actionLabelKey,
  channelAction,
  phaseLabelKey,
  type ChannelView,
} from "@/lib/channel-view";
import { readSlackConnection, unbindOrgChannel } from "@/lib/api/real-client";
import { useLocale, type TranslationKey } from "@/lib/i18n";
import { parseSlackConnection, slackResultNotice, type SlackConnection, type SlackResultNotice } from "@/lib/slack-connection-view";
import { useDemo } from "@/lib/state";

function formatSince(iso: string | null, locale: Locale) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "pt-BR" ? "pt-BR" : locale === "de" ? "de-DE" : "en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function BotsView({ showWhatsappRegions, aiReadiness, whatsappConfigured, telegramConfigured, imessageConfigured }: {
  whatsappConfigured: boolean;
  telegramConfigured: boolean;
  imessageConfigured: boolean;
  showWhatsappRegions: boolean;
  aiReadiness: { model: string; error: "payment_required" | "model_unavailable" | null };
}) {
  const { canManageOrg, channelViews, channelsReady, organizationId, syncError, reloadWorkbench } = useDemo();
  const { locale, t } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const connect = searchParams.get("connect");
  // "?slack=<result>" is where Slack's "Add to Slack" flow comes back to: shown once, then dropped from the address.
  const slackResult = searchParams.get("slack");
  const [slackNotice, setSlackNotice] = React.useState(() => slackResultNotice(slackResult));
  React.useEffect(() => {
    if (slackResult !== null) router.replace("/channels", { scroll: false });
  }, [slackResult, router]);
  const slack = useSlackConnection(organizationId);
  // A deployment without a Slack app lists Slack under "Not set up", like an unconfigured WhatsApp or Telegram.
  const slackNotSetUp = slack.connection?.configured === false;
  const [dialogOpen, setDialogOpen] = React.useState(false);
  // "?connect=whatsapp" opens the dialog once, then the parameter is dropped from the address.
  const [connectHandled, setConnectHandled] = React.useState(false);
  const connectRequested = connect === "whatsapp" && (!whatsappConfigured || channelsReady) && Boolean(organizationId);
  if (connectRequested && !connectHandled) {
    setConnectHandled(true);
    setDialogOpen(true);
  }
  React.useEffect(() => {
    if (connectRequested) router.replace("/channels", { scroll: false });
  }, [connectRequested, router]);

  const whatsapp = channelViews.find((view) => view.platform === "whatsapp") ?? null;

  return (
    <div className="mx-auto w-full max-w-[896px] space-y-9">
      <PageHeader title={t("botsTitle")} />
      <ChannelsStaleBanner />
      {aiReadiness.error ? (
        <div role="status" className="space-y-1 rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <p className="font-medium">{t("aiNotReady")}</p>
          <p className="text-muted-foreground">{t(aiReadiness.error === "payment_required" ? "aiAddPaymentMethod" : "aiPickModel", { model: aiReadiness.model })}</p>
        </div>
      ) : null}
      {slackNotice ? <SlackNotice notice={slackNotice} onDismiss={() => setSlackNotice(null)} /> : null}
      {whatsappConfigured && !channelsReady && syncError ? (
        <PageLoadError message={t("syncError", { error: t(errorCopyKey(syncError)) })} onRetry={reloadWorkbench} />
      ) : null}

      <ChatAppGroup title={t("chatAppsPersonal")} hint={t("chatAppsPersonalHint")}>
        {whatsappConfigured ? (
          !channelsReady || !whatsapp ? (
            <ChannelCardSkeleton />
          ) : (
            <WhatsappCard view={whatsapp} locale={locale} showWhatsappRegions={showWhatsappRegions} onOpen={() => setDialogOpen(true)} />
          )
        ) : null}
        {telegramConfigured ? (
          organizationId ? <TelegramLinkRow key={`telegram:${organizationId}`} orgId={organizationId} /> : <ChannelCardSkeleton />
        ) : null}
        {imessageConfigured ? (
          organizationId ? <ImessageLinkRow key={`imessage:${organizationId}`} orgId={organizationId} /> : <ChannelCardSkeleton />
        ) : null}
      </ChatAppGroup>
      <ChatAppGroup title={t("chatAppsTeam")} hint={t("chatAppsTeamHint")}>
        {!organizationId || (!slack.connection && !slack.loadError) ? (
          <ChannelCardSkeleton />
        ) : slackNotSetUp ? null : (
          <SlackCard key={organizationId} orgId={organizationId} locale={locale} {...slack} />
        )}
      </ChatAppGroup>
      <ChatAppGroup title={t("chatAppsNotSetUp")}>
        {!whatsappConfigured ? <UnconfiguredChannelCard id="whatsapp" admin={canManageOrg} setupHint={t("whatsappSetupAdmin")} /> : null}
        {!telegramConfigured ? <UnconfiguredChannelCard id="telegram" admin={canManageOrg} setupHint={t("telegramSetupAdmin")} /> : null}
        {!imessageConfigured ? <UnconfiguredChannelCard id="imessage" admin={canManageOrg} setupHint={t("imessageSetupAdmin")} /> : null}
        {slackNotSetUp ? <UnconfiguredChannelCard id="slack" admin={canManageOrg} setupHint={t("slackSetupAdmin")} /> : null}
      </ChatAppGroup>

      {dialogOpen && organizationId ? (
        <WhatsappLinkDialog configured={whatsappConfigured} showRegions={showWhatsappRegions} key={organizationId} orgId={organizationId} onClose={() => setDialogOpen(false)} />
      ) : null}
    </div>
  );
}

/** One group of chat apps: a heading, an optional line under it, and the apps in one panel. Hidden when it has no apps. */
function ChatAppGroup({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const id = React.useId();
  if (!React.Children.toArray(children).length) return null;
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="space-y-1">
        <h2 id={id} className="text-base font-semibold text-foreground">
          {title}
        </h2>
        {hint ? <p className="text-[13px] text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">{children}</div>
    </section>
  );
}

function WhatsappCard({
  view,
  locale,
  showWhatsappRegions,
  onOpen,
}: {
  view: ChannelView;
  locale: Locale;
  showWhatsappRegions: boolean;
  onOpen: () => void;
}) {
  const { t } = useLocale();
  const connected = view.phase === "connected";
  const since = formatSince(view.since, locale);

  return (
    <ChannelCard
      id={view.platform}
      status={
        connected ? (
          <ChannelConnected label={t(phaseLabelKey(view.phase))} detail={since || undefined} />
        ) : (
          <p>{t(phaseLabelKey(view.phase))}</p>
        )
      }
      action={
        <>
          {connected && view.openUrl ? <ChannelOpenLink href={view.openUrl} /> : null}
          <Button type="button" variant="outline" size="sm" disabled={!view.canManage} onClick={onOpen}>
            {t(actionLabelKey(channelAction(view.phase)))}
          </Button>
        </>
      }
      footer={showWhatsappRegions ? <WhatsappRegionHelp /> : null}
    />
  );
}

/** The team's Slack connection, read once per team; `update` takes the state a disconnect returns. */
function useSlackConnection(orgId: string | null) {
  const [loaded, setLoaded] = React.useState<{ orgId: string; connection?: SlackConnection; error?: TranslationKey }>();
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    void readSlackConnection(orgId).then((result) => {
      if (cancelled) return;
      const connection = result.status === 200 ? parseSlackConnection(result.body) : null;
      setLoaded(connection
        ? { orgId, connection }
        : { orgId, error: errorCopyKey(result.status === 200 ? "invalid_response" : result.body.error ?? { status: result.status }) });
    });
    return () => { cancelled = true; };
  }, [orgId, attempt]);

  // State read for another team (after a team switch) is not shown.
  const current = orgId && loaded?.orgId === orgId ? loaded : undefined;
  return {
    connection: current?.connection,
    loadError: current?.error,
    retry: () => {
      setLoaded(undefined);
      setAttempt((value) => value + 1);
    },
    update: (connection: SlackConnection) => {
      if (orgId) setLoaded({ orgId, connection });
    },
  };
}

/** The result of coming back from Slack: one line, green for connected and red for anything else, until dismissed. */
function SlackNotice({ notice, onDismiss }: { notice: SlackResultNotice; onDismiss: () => void }) {
  const { t } = useLocale();
  return (
    <div
      role={notice.ok ? "status" : "alert"}
      className="flex items-center gap-3 rounded-xl border border-border bg-card py-1.5 pr-1.5 pl-4 text-sm"
    >
      <ChannelLogo id="slack" className="size-4 shrink-0" />
      <p className={cn("min-w-0 flex-1 py-1.5", notice.ok ? "font-medium text-success" : "text-destructive")}>{t(notice.key)}</p>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("close")} onClick={onDismiss}>
        <X aria-hidden />
      </Button>
    </div>
  );
}

/**
 * Slack on a deployment that has a Slack app: connected (workspace, since, how members reach Waka, and Disconnect for
 * admins), or not connected (admins get "Add to Slack", which leaves for Slack and comes back with `?slack=<result>`;
 * members are told to ask an admin).
 */
function SlackCard({
  orgId,
  locale,
  connection: slack,
  loadError,
  retry,
  update,
}: {
  orgId: string;
  locale: Locale;
  connection?: SlackConnection;
  loadError?: TranslationKey;
  retry: () => void;
  update: (connection: SlackConnection) => void;
}) {
  const { t } = useLocale();
  const [actionError, setActionError] = React.useState<TranslationKey>();
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  async function disconnect() {
    if (busy) return;
    setBusy(true);
    setActionError(undefined);
    const result = await unbindOrgChannel(orgId, "slack");
    setBusy(false);
    setConfirming(false);
    const next = result.status === 200 ? parseSlackConnection(result.body) : null;
    if (next) update(next);
    else setActionError(errorCopyKey(result.body.error ?? { status: result.status }));
  }

  const since = formatSince(slack?.connectedAt ?? null, locale);

  return (
    <>
      <ChannelCard
        id="slack"
        status={
          !slack ? (
            <p role="alert">{t(loadError ?? "errorGeneric")}</p>
          ) : slack.connected ? (
            <>
              <ChannelConnected
                label={slack.workspaceName ? t("slackConnectedTo", { workspace: slack.workspaceName }) : t("slackConnected")}
                detail={since || undefined}
              />
              <p>{t("slackHowToChat")}</p>
              {actionError ? <p role="alert" className="text-destructive">{t(actionError)}</p> : null}
            </>
          ) : slack.installUrl ? (
            <>
              <p>{t("botsPhaseNotBound")}</p>
              <p>{t("slackAddHint")}</p>
            </>
          ) : (
            <p>{t("slackAskAdmin")}</p>
          )
        }
        action={
          !slack ? (
            <Button type="button" variant="outline" size="sm" onClick={retry}>{t("retry")}</Button>
          ) : slack.connected ? (
            slack.openUrl || slack.canManage ? (
              <>
                {slack.openUrl ? <ChannelOpenLink href={slack.openUrl} /> : null}
                {slack.canManage && slack.externalPermissionsEnabled ? (
                  <Link href="/channels/slack" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                    {t("slackManageChannels")}
                  </Link>
                ) : null}
                {slack.canManage ? (
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirming(true)}>
                    {t("botsConfigureRemoveBtn")}
                  </Button>
                ) : null}
              </>
            ) : null
          ) : slack.installUrl ? (
            // A full-page navigation: the install route redirects to Slack's approval page, which redirects back here.
            <a href={slack.installUrl} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              <ChannelLogo id="slack" className="size-4" />
              {t("slackAddToSlack")}
            </a>
          ) : null
        }
      />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("slackDisconnectTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("slackDisconnectHint")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void disconnect()}>
              {t("botsConfigureRemoveBtn")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
