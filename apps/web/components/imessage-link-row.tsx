"use client";

import * as React from "react";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";

import { ChannelLogo } from "@/components/brand-icons";
import { ChannelCard, ChannelConnected, ChannelOpenLink } from "@/components/channel-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { Skeleton } from "@/components/ui/skeleton";
import { readImessageLink, startImessageLink, unbindOrgChannel } from "@/lib/api/real-client";
import { qrCountdown } from "@/lib/channel-view";
import { errorCopyKey } from "@/lib/error-copy";
import { parseImessageLinkCode, parseImessageStatus, type ImessageLinkCode, type ImessageLinkStatus } from "@/lib/imessage-link-view";
import { useLocale } from "@/lib/i18n";

const POLL_MS = 2_500;

/**
 * The iMessage card on Chat apps, for a deployment with iMessage set up: the member links, opens or unlinks their own
 * chat. It reads its own status; the dialog issues the code and polls until Waka confirms the link.
 */
export function ImessageLinkRow({ orgId }: { orgId: string }) {
  const { t } = useLocale();
  const [status, setStatus] = React.useState<ImessageLinkStatus>();
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    void readImessageLink(orgId).then((result) => {
      if (cancelled) return;
      if (result.status === 200) {
        setStatus(parseImessageStatus(result.body));
        setLoadError(null);
      } else {
        setLoadError(typeof result.body.error === "string" ? result.body.error : "imessage_unavailable");
      }
    });
    return () => { cancelled = true; };
  }, [orgId, attempt]);

  const retry = () => {
    setLoadError(null);
    setAttempt((value) => value + 1);
  };

  const action = status?.linked ? (
    <>
      {status.openUrl ? <ChannelOpenLink href={status.openUrl} /> : null}
      <UnlinkButton orgId={orgId} size="sm" variant="outline" onUnlinked={() => setStatus((previous) => previous && unlinkedStatus(previous))} />
    </>
  ) : status ? (
    <Button type="button" variant="outline" size="sm" onClick={() => setDialogOpen(true)}>{t("imessageLink")}</Button>
  ) : loadError ? (
    <Button type="button" variant="outline" size="sm" onClick={retry}>{t("retry")}</Button>
  ) : null;

  return (
    <>
      <ChannelCard
        id="imessage"
        action={action}
        status={
          !status && !loadError ? (
            <Skeleton className="h-3 w-24" />
          ) : status?.linked ? (
            <ChannelConnected label={t("imessageLinked")} detail={status.handle ?? undefined} />
          ) : status ? (
            <p>{t("botsPhaseNotBound")}</p>
          ) : (
            <p role="alert">{t(errorCopyKey(loadError ?? "imessage_unavailable"))}</p>
          )
        }
      />
      {dialogOpen ? (
        <ImessageLinkDialog
          orgId={orgId}
          onStatus={setStatus}
          onClose={() => setDialogOpen(false)}
        />
      ) : null}
    </>
  );
}

function unlinkedStatus(status: ImessageLinkStatus): ImessageLinkStatus {
  return { ...status, linked: false, handle: null, openUrl: null };
}

/**
 * Issues one code on open (or on "Get a new code"), then polls the status every few seconds and on window focus until
 * the link lands. The code is shown three ways: an sms: button, a QR code for a phone, and the code and line to type.
 * Without a number (the admin hands it out) only the code is shown.
 */
function ImessageLinkDialog({ orgId, onStatus, onClose }: { orgId: string; onStatus(status: ImessageLinkStatus): void; onClose(): void }) {
  const { t } = useLocale();
  const [status, setStatus] = React.useState<ImessageLinkStatus | null>(null);
  const [prepared, setPrepared] = React.useState<ImessageLinkCode | null>(null);
  const [issueError, setIssueError] = React.useState<string | null>(null);
  const [readError, setReadError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(Date.now);
  const [attempt, setAttempt] = React.useState(0);
  const reportStatus = React.useEffectEvent((next: ImessageLinkStatus) => onStatus(next));
  const closeAfterRemoval = React.useEffectEvent((next: ImessageLinkStatus) => {
    onStatus(next);
    onClose();
  });

  // Each open or explicit retry reads the link first, then issues at most one code. The next read is scheduled
  // after issuance so an older poll cannot expire the new code.
  React.useEffect(() => {
    let cancelled = false;
    let mayIssue = true;
    let wasLinked: boolean | undefined;
    let polling = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      if (polling) return;
      polling = true;
      clearTimeout(timer);
      try {
        const result = await readImessageLink(orgId);
        if (cancelled) return;
        if (result.status !== 200) {
          setReadError(typeof result.body.error === "string" ? result.body.error : "imessage_unavailable");
          return;
        }
        setReadError(null);
        const next = parseImessageStatus(result.body);
        // A removal in this or another tab ends the dialog. Only a new open or retry may issue a code.
        if (wasLinked && !next.linked) {
          closeAfterRemoval(next);
          return;
        }
        setStatus(next);
        if (next.linked) {
          setPrepared(null);
          setIssueError(null);
          if (wasLinked !== true) reportStatus(next);
        } else if (next.available && mayIssue) {
          const issued = await startImessageLink(orgId);
          if (cancelled) return;
          const code = issued.status === 200 ? parseImessageLinkCode(issued.body) : null;
          if (code) {
            setPrepared(code);
            setStatus({ ...next, pendingUntil: code.expiresAt });
            setNow(Date.now());
          } else {
            setIssueError(issued.status === 200 ? "invalid_response" : typeof issued.body.error === "string" ? issued.body.error : "imessage_unavailable");
          }
        }
        if (next.linked || next.available) mayIssue = false;
        wasLinked = next.linked;
      } finally {
        polling = false;
        if (!cancelled) timer = setTimeout(() => void poll(), POLL_MS);
      }
    }

    // Coming back from Messages on the same computer usually means the code was just sent.
    const onFocus = () => void poll();
    window.addEventListener("focus", onFocus);
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [orgId, attempt]);

  React.useEffect(() => {
    if (!prepared) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [prepared]);

  const retry = () => {
    setPrepared(null);
    setReadError(null);
    setIssueError(null);
    setAttempt((value) => value + 1);
  };

  // Another tab may have issued a newer code, which replaces this one on the server.
  const expired = Boolean(prepared && (Date.parse(prepared.expiresAt) <= now || status?.pendingUntil !== prepared.expiresAt));
  const countdown = prepared && !expired ? qrCountdown(prepared.expiresAt, now) : null;
  const activeError = issueError ?? readError;
  const unavailable = status?.available === false && !status.linked;
  const preparing = !prepared && !activeError && !unavailable;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center border border-border bg-card">
              <ChannelLogo id="imessage" className="size-6" />
            </span>
            iMessage
          </DialogTitle>
        </DialogHeader>

        {!unavailable && activeError ? (
          <div role="alert" className="border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
            {t(errorCopyKey(activeError))}
          </div>
        ) : null}

        {unavailable ? (
          <p className="text-sm">{t("imessageUnavailable")}</p>
        ) : status?.linked ? (
          <div className="space-y-3">
            <ChannelConnected label={t("imessageLinked")} detail={status.handle ?? undefined} />
            <p className="text-sm text-muted-foreground">{t("imessageLinkedHint")}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {preparing ? (
              <div className="flex flex-col items-center justify-center gap-2.5 border border-border bg-muted/40 px-4 py-8 text-sm text-muted-foreground">
                <Loader2 className="size-5 animate-spin text-foreground/70" aria-hidden />
                <span>{t("imessagePreparing")}</span>
              </div>
            ) : prepared && !expired && !("link" in prepared) ? (
              <>
                <ManualCode code={prepared.code} hint={t("imessageAdminNumberHint")} />
                <WaitingForText countdown={countdown} />
                <p className="text-sm text-muted-foreground">{t("imessageConfirmHint")}</p>
              </>
            ) : prepared && !expired && "link" in prepared ? (
              <>
                <p className="text-sm text-muted-foreground">{t("imessageLinkHint")}</p>
                {/* An sms: link: the system opens Messages (or the SMS app) with the code typed in. */}
                <a className={buttonVariants({ size: "lg", className: "w-full" })} href={prepared.link}>
                  {t("imessageOpen")}
                  <ExternalLink className="size-4" aria-hidden />
                </a>
                <div className="flex flex-col items-center gap-2.5 border border-border bg-muted/30 px-4 py-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={prepared.qrImage}
                    width={184}
                    height={184}
                    alt={t("imessageQrAlt")}
                    className="border border-border bg-white p-2.5"
                  />
                  <WaitingForText countdown={countdown} />
                </div>
                <ManualCode code={prepared.code} hint={t("imessageManualHint", { number: prepared.phoneNumber })} />
                <p className="text-sm text-muted-foreground">{t("imessageConfirmHint")}</p>
              </>
            ) : prepared && expired ? (
              <>
                <p className="text-sm text-muted-foreground">{t("imessageCodeExpired")}</p>
                <Button type="button" size="lg" className="w-full" onClick={retry}>
                  {t("imessageNewCode")}
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" className="w-full" onClick={retry}>
                {t("retry")}
              </Button>
            )}
          </div>
        )}

        <DialogFooter>
          {status?.linked && status.openUrl ? <ChannelOpenLink href={status.openUrl} /> : null}
          {status?.linked ? (
            <UnlinkButton
              orgId={orgId}
              variant="destructive"
              onUnlinked={() => {
                onStatus(unlinkedStatus(status));
                onClose();
              }}
              onError={setIssueError}
            />
          ) : null}
          <Button type="button" variant="outline" onClick={onClose}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Waiting for your text", with how long the code has left. */
function WaitingForText({ countdown }: { countdown: string | null }) {
  const { t } = useLocale();
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="size-1.5 rounded-full bg-success-dot" />
        {t("imessageWaiting")}
      </span>
      {countdown ? (
        <>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{t("botsQrCountdown", { time: countdown })}</span>
        </>
      ) : null}
    </p>
  );
}

/** The code in a box with a copy button, under where to text it, for people who type it by hand. */
function ManualCode({ code, hint }: { code: string; hint: string }) {
  const { t } = useLocale();
  const [copied, setCopied] = React.useState<"done" | "failed" | null>(null);

  React.useEffect(() => {
    if (copied !== "done") return;
    const timer = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="space-y-1.5">
      <p className="text-[13px] text-muted-foreground">{hint}</p>
      <div className="flex items-stretch gap-2">
        <code className="flex min-w-0 flex-1 items-center border border-border bg-muted/40 px-3 font-mono text-sm tracking-wide text-foreground select-all">
          {code}
        </code>
        <Button type="button" variant="outline" size="icon" aria-label={t("imessageCopyCode")} onClick={() => void copy()}>
          {copied === "done" ? <Check className="size-4 text-success" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        </Button>
      </div>
      <p aria-live="polite" className="min-h-4 text-xs text-muted-foreground">
        {copied === "done" ? t("imessageCodeCopied") : copied === "failed" ? t("imessageCopyFailed") : null}
      </p>
    </div>
  );
}

/** Unlink behind a confirmation that says the chat's history with Waka goes too. */
function UnlinkButton({
  orgId,
  variant,
  size,
  onUnlinked,
  onError,
}: {
  orgId: string;
  variant: "outline" | "destructive";
  size?: "sm";
  onUnlinked(): void;
  onError?(code: string): void;
}) {
  const { t } = useLocale();
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const mounted = React.useRef(false);

  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function unlink() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await unbindOrgChannel(orgId, "imessage");
    if (!mounted.current) return;
    setBusy(false);
    setConfirm(false);
    if (result.status === 200) {
      onUnlinked();
    } else {
      const code = typeof result.body.error === "string" ? result.body.error : "imessage_unavailable";
      if (onError) onError(code);
      else setError(code);
    }
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} disabled={busy} onClick={() => setConfirm(true)}>
        {t("imessageUnlink")}
      </Button>
      {error ? <p role="alert" className="basis-full text-[13px] text-destructive">{t(errorCopyKey(error))}</p> : null}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("imessageUnlinkTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("imessageUnlinkHint")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void unlink()}>
              {t("imessageUnlink")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
