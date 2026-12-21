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
import { Switch } from "@/components/ui/switch";
import { readSlackConnection, unbindOrgChannel, updateSlackTeamAccounts } from "@/lib/api/real-client";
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
  aiReadiness: { model: string; endpoint: boolean; error: "payment_required" | "model_unavailable" | null };
}) {
  const { canManageOrg, channelViews, channelsReady, organizationId, syncError, reloadWorkbench } = useDemo();
  const { locale, t } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const connect = searchParams.get("connect");
  const installSlack = searchParams.get("install") === "slack";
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
  // "?connect=telegram" and "?connect=imessage" open that app's link dialog once its card loads.
  const [connectApp] = React.useState(() => (connect === "telegram" || connect === "imessage" ? connect : null));
  React.useEffect(() => {
    if (connect === "telegram" || connect === "imessage") router.replace("/channels", { scroll: false });
  }, [connect, router]);

  const whatsapp = channelViews.find((view) => view.platform === "whatsapp") ?? null;
  const unconfiguredSlack = slackNotSetUp ? <UnconfiguredChannelCard id="slack" admin={canManageOrg} setupHint={t("slackSetupAdmin")} /> : null;
  const teamApps = (
    <ChatAppGroup title={t("chatAppsTeam")} hint={t("chatAppsTeamHint")}>
      {!organizationId || (!slack.connection && !slack.loadError) ? (
        <ChannelCardSkeleton />
      ) : slackNotSetUp ? (installSlack ? unconfiguredSlack : null) : (
        <SlackCard key={organizationId} orgId={organizationId} locale={locale} install={installSlack} {...slack} />
      )}
    </ChatAppGroup>
  );

  return (
    <div className="mx-auto w-full max-w-[896px] space-y-9">
      <PageHeader title={t("botsTitle")} />
      <ChannelsStaleBanner />
      {aiReadiness.error ? (
        <div role="status" className="space-y-1 rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <p className="font-medium">{t("aiNotReady")}</p>
          <p className="text-muted-foreground">{t(aiReadiness.error === "payment_required" ? "aiAddPaymentMethod" : aiReadiness.endpoint ? "aiPickModelEndpoint" : "aiPickModel", { model: aiReadiness.model })}</p>
        </div>
      ) : null}
      {slackNotice ? <SlackNotice notice={slackNotice} onDismiss={() => setSlackNotice(null)} /> : null}
      {installSlack ? teamApps : null}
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
          organizationId ? <TelegramLinkRow key={`telegram:${organizationId}`} orgId={organizationId} openOnLoad={connectApp === "telegram"} /> : <ChannelCardSkeleton />
        ) : null}
        {imessageConfigured ? (
          organizationId ? <ImessageLinkRow key={`imessage:${organizationId}`} orgId={organizationId} openOnLoad={connectApp === "imessage"} /> : <ChannelCardSkeleton />
        ) : null}
      </ChatAppGroup>
      {installSlack ? null : teamApps}
      <ChatAppGroup title={t("chatAppsNotSetUp")}>
        {!whatsappConfigured ? <UnconfiguredChannelCard id="whatsapp" admin={canManageOrg} setupHint={t("whatsappSetupAdmin")} /> : null}
        {!telegramConfigured ? <UnconfiguredChannelCard id="telegram" admin={canManageOrg} setupHint={t("telegramSetupAdmin")} /> : null}
        {!imessageConfigured ? <UnconfiguredChannelCard id="imessage" admin={canManageOrg} setupHint={t("imessageSetupAdmin")} /> : null}
        {installSlack ? null : unconfiguredSlack}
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

/** Only a successful install gets the next steps. Keep OAuth failures actionable and dismissible. */
export function SlackNotice({ notice, onDismiss }: { notice: SlackResultNotice; onDismiss: () => void }) {
  const { t } = useLocale();
  return (
    <div
      role={notice.ok ? "status" : "alert"}
      className="flex items-start gap-3 rounded-xl border border-border bg-card py-1.5 pr-1.5 pl-4 text-sm"
    >
      <ChannelLogo id="slack" className="mt-2 size-4 shrink-0" />
      <div className="min-w-0 flex-1 py-1.5">
        {notice.ok ? (
          <>
            <h2 className="font-medium"><span className="text-success">{t(notice.key)}</span> {t("slackNextSteps")}</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-muted-foreground">
              <li>{t("slackNextDm")}</li>
              <li>{t("slackNextChannel")}</li>
              <li><Link href="/connector" className="text-foreground underline underline-offset-2">{t("slackNextTools")}</Link></li>
              <li>{t("slackNextHelp")}</li>
            </ol>
          </>
        ) : (
          <p className="text-destructive">{t(notice.key)}</p>
        )}
      </div>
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
  install,
  connection: slack,
  loadError,
  retry,
  update,
}: {
  orgId: string;
  locale: Locale;
  install: boolean;
  connection?: SlackConnection;
  loadError?: TranslationKey;
  retry: () => void;
  update: (connection: SlackConnection) => void;
}) {
  const { t } = useLocale();
  const [actionError, setActionError] = React.useState<TranslationKey>();
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  async function saveTeamAccounts(enabled: boolean) {
    if (busy || !slack?.canManage) return;
    setBusy(true);
    setActionError(undefined);
    const result = await updateSlackTeamAccounts(orgId, enabled);
    setBusy(false);
    const next = result.status === 200 ? parseSlackConnection(result.body) : null;
    if (next) update(next);
    else setActionError(errorCopyKey(result.body.error ?? { status: result.status }));
  }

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
              <p>{t(install ? (slack.canManage ? "slackAddHint" : "slackAskAdmin") : "slackHowToChat")}</p>
              <div className="flex items-center gap-2 pt-1">
                {slack.canManage ? (
                  <Switch
                    aria-label={t("slackTeamAccounts")}
                    checked={slack.allowTeamAccountsInChannels}
                    disabled={busy}
                    onCheckedChange={saveTeamAccounts}
                  />
                ) : null}
                <span>
                  {t("slackTeamAccounts")} · {t(slack.allowTeamAccountsInChannels ? "slackTeamAccountsOn" : "slackPersonalAccounts")}
                </span>
              </div>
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
          ) : slack.connected && !install ? (
            slack.openUrl || slack.canManage ? (
              <>
                {slack.openUrl ? <ChannelOpenLink href={slack.openUrl} /> : null}
                {slack.canManage ? (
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
          ) : slack.canManage && slack.installUrl ? (
            // A full-page navigation: the install route redirects to Slack's approval page, which redirects back here.
            <a href={slack.installUrl} className={cn(buttonVariants({ variant: install ? "default" : "outline", size: "sm" }))}>
              <ChannelLogo id="slack" className="size-4" />
              {t(slack.connected ? "slackReconnect" : "slackAddToSlack")}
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
