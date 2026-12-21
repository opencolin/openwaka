"use client";

import * as React from "react";
import Link from "next/link";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { ArrowLeft, Hash, Loader2, Lock, RotateCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";

import { ModelPicker } from "@/components/model-picker";
import { modelDisplayName } from "@/lib/model-catalog";
import { ChannelLogo } from "@/components/brand-icons";
import { PageHeader, PageLoadError, SearchInput } from "@/components/page-header";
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
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { readSlackChannels, updateSlackChannels } from "@/lib/api/real-client";
import { errorCopyKey } from "@/lib/error-copy";
import { useLocale, type TranslationKey } from "@/lib/i18n";
import {
  applyPatchResponse,
  buildDraftPolicies,
  computePendingPatch,
  filterSlackChannels,
  isPermissiveDelta,
  normalizeChannelPolicy,
  parseSlackChannelsPatchResponse,
  parseSlackChannelsResponse,
  policiesEqual,
  type SlackChannelFilterTab,
  type SlackChannelPolicy,
  type SlackChannelsResponse,
  type SlackManagedChannel,
  type SlackPostMode,
} from "@/lib/slack-channels-view-model";
import { useDemo } from "@/lib/state";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; data: SlackChannelsResponse }
  | { status: "forbidden" }
  | { status: "not_connected" }
  | { status: "error"; errorKey: TranslationKey };

/** Same solid destructive confirm style used across Waka confirmation dialogs. */
const DESTRUCTIVE_ACTION =
  "bg-destructive text-destructive-foreground [background-image:none] hover:bg-destructive/90";

export function SlackChannelsView() {
  const { organizationId, canManageOrg } = useDemo();
  const { t } = useLocale();

  if (!organizationId) {
    return (
      <div className="mx-auto w-full max-w-[896px] space-y-6 pb-24">
        <div className="space-y-3">
          <Link
            href="/channels"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            <span>{t("slackChannelsBack")}</span>
          </Link>
          <PageHeader title={t("slackChannelsTitle")} />
        </div>
        <SlackChannelsSkeleton />
      </div>
    );
  }

  return <SlackChannelsContent key={organizationId} orgId={organizationId} canManageOrg={canManageOrg} />;
}

function SlackChannelsContent({ orgId, canManageOrg }: { orgId: string; canManageOrg: boolean }) {
  const { t } = useLocale();

  const [loadState, setLoadState] = React.useState<LoadState>({ status: "loading" });
  const [refreshing, setRefreshing] = React.useState(false);
  const [reloadTick, setReloadTick] = React.useState(0);

  const [draftToggle, setDraftToggle] = React.useState(true);
  const [draftPolicies, setDraftPolicies] = React.useState<Record<string, SlackChannelPolicy>>({});

  const [tab, setTab] = React.useState<SlackChannelFilterTab>("external");
  const [query, setQuery] = React.useState("");

  const [editingChannelId, setEditingChannelId] = React.useState<string | null>(null);
  const [modalDraft, setModalDraft] = React.useState<SlackChannelPolicy | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<TranslationKey | null>(null);

  const baseline = loadState.status === "ready" ? loadState.data : null;

  const showPosting = baseline?.externalPermissionsEnabled === true;
  const catalog = baseline?.catalog ?? [];
  const showModels = catalog.length > 0;
  const editPosting = showPosting && draftToggle;
  React.useEffect(() => {
    if (!canManageOrg) return;
    let cancelled = false;

    void readSlackChannels(orgId).then((res) => {
      if (cancelled) return;
      setRefreshing(false);

      if (res.status === 403) {
        setLoadState({ status: "forbidden" });
        return;
      }
      if (res.status === 404 || res.body.error === "slack_not_connected") {
        setLoadState({ status: "not_connected" });
        return;
      }
      if (res.status !== 200) {
        setLoadState({ status: "error", errorKey: errorCopyKey(res.body.error ?? { status: res.status }) });
        return;
      }

      const parsed = parseSlackChannelsResponse(res.body);
      if (!parsed) {
        setLoadState({ status: "error", errorKey: errorCopyKey("invalid_response") });
        return;
      }

      setLoadState({ status: "ready", data: parsed });
      if (!parsed.externalPermissionsEnabled || !parsed.channels.some(ch => ch.isExternal)) setTab("all");
      setDraftToggle(parsed.allowExternalChannels);
      setDraftPolicies(buildDraftPolicies(parsed.channels));
      setSaveError(null);
    });

    return () => {
      cancelled = true;
    };
  }, [orgId, canManageOrg, reloadTick]);

  const { changeCount, payload } = React.useMemo(() => {
    if (!baseline) return { changeCount: 0, payload: {} };
    return computePendingPatch(baseline, draftToggle, draftPolicies);
  }, [baseline, draftToggle, draftPolicies]);

  const editingChannel = React.useMemo(
    () => (baseline && editingChannelId ? baseline.channels.find((ch) => ch.id === editingChannelId) ?? null : null),
    [baseline, editingChannelId],
  );

  const editingBeforePolicy = React.useMemo(() => {
    if (!editingChannel) return null;
    return draftPolicies[editingChannel.id] ?? editingChannel.policy;
  }, [editingChannel, draftPolicies]);

  function openEditDialog(channel: SlackManagedChannel) {
    const current = normalizeChannelPolicy(draftPolicies[channel.id] ?? channel.policy);
    setEditingChannelId(channel.id);
    setModalDraft(current);
    setConfirmOpen(false);
  }

  function closeEditDialog() {
    setEditingChannelId(null);
    setModalDraft(null);
    setConfirmOpen(false);
  }

  function commitModalDraft() {
    if (!editingChannel || !modalDraft) return;
    const normalized = normalizeChannelPolicy(modalDraft);
    setDraftPolicies((prev) => ({ ...prev, [editingChannel.id]: normalized }));
    setSaveError(null);
    closeEditDialog();
  }

  function handleApplyClick() {
    if (!editingChannel || !modalDraft || !editingBeforePolicy) return;
    const normalized = normalizeChannelPolicy(modalDraft);
    if (isPermissiveDelta(editingBeforePolicy, normalized)) {
      setConfirmOpen(true);
      return;
    }
    commitModalDraft();
  }

  function handleDiscard() {
    if (!baseline || saving) return;
    setDraftToggle(baseline.allowExternalChannels);
    setDraftPolicies(buildDraftPolicies(baseline.channels));
    setSaveError(null);
  }

  async function handleSave() {
    if (!baseline || changeCount === 0 || saving) return;
    setSaving(true);
    setSaveError(null);

    const res = await updateSlackChannels(orgId, payload);
    setSaving(false);

    if (res.status !== 200) {
      setSaveError(errorCopyKey(res.body.error ?? { status: res.status }));
      return;
    }

    const parsedPatch = parseSlackChannelsPatchResponse(res.body);
    const nextBaseline: SlackChannelsResponse = parsedPatch
      ? applyPatchResponse(baseline, parsedPatch)
      : {
          ...baseline,
          allowExternalChannels: draftToggle,
          channels: baseline.channels.map((ch) => {
            const draft = draftPolicies[ch.id];
            return draft ? { ...ch, policy: normalizeChannelPolicy(draft) } : ch;
          }),
        };

    setLoadState({ status: "ready", data: nextBaseline });
    setDraftToggle(nextBaseline.allowExternalChannels);
    setDraftPolicies(buildDraftPolicies(nextBaseline.channels));
    toast.success(t("slackChannelsSavedToast"));
  }

  const externalCount = baseline ? baseline.channels.filter((ch) => ch.isExternal).length : 0;
  const allCount = baseline ? baseline.channels.length : 0;
  const filteredChannels = baseline ? filterSlackChannels(baseline.channels, query, tab) : [];

  const headerSubtitle = baseline?.workspaceName
    ? t("slackChannelsSubtitleWorkspace", { workspace: baseline.workspaceName })
    : undefined;

  return (
    <div className="mx-auto w-full max-w-[896px] space-y-6 pb-24">
      <div className="space-y-3">
        <Link
          href="/channels"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          <span>{t("slackChannelsBack")}</span>
        </Link>

        <PageHeader
          title={t("slackChannelsTitle")}
          description={headerSubtitle}
          actions={
            baseline ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshing || saving}
                onClick={() => {
                  setRefreshing(true);
                  setReloadTick((value) => value + 1);
                }}
              >
                <RotateCw className={cn("size-3.5", refreshing && "motion-safe:animate-spin")} aria-hidden />
                {t("slackChannelsRefresh")}
              </Button>
            ) : null
          }
        />
      </div>

      {!canManageOrg || loadState.status === "forbidden" ? (
        <AdminOnlyCard />
      ) : loadState.status === "loading" ? (
        <SlackChannelsSkeleton />
      ) : loadState.status === "not_connected" ? (
        <SlackNotConnectedCard />
      ) : loadState.status === "error" ? (
        <PageLoadError
          message={t(loadState.errorKey)}
          onRetry={() => {
            setLoadState({ status: "loading" });
            setReloadTick((value) => value + 1);
          }}
        />
      ) : (
        <>
          {showPosting && <section className="rounded-xl border border-border bg-card p-4 sm:px-5">
            <div className="flex items-start justify-between gap-4 sm:items-center">
              <div className="min-w-0 space-y-1">
                <h2 className="text-[15px] font-medium text-foreground">{t("slackChannelsKillSwitchTitle")}</h2>
                <p className="text-[13px] text-muted-foreground">{t("slackChannelsKillSwitchDesc")}</p>
              </div>
              <Switch
                checked={draftToggle}
                onCheckedChange={(checked) => {
                  setDraftToggle(checked);
                  setSaveError(null);
                }}
                disabled={saving}
                aria-label={t("slackChannelsKillSwitchTitle")}
                className="mt-0.5 sm:mt-0"
              />
            </div>
            {!draftToggle ? (
              <p
                role="status"
                className="mt-3 flex items-center gap-2 border-t border-divider-subtle pt-3 text-[13px] font-medium text-warning"
              >
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning-dot" />
                <span>{t("slackChannelsPausedNote")}</span>
              </p>
            ) : null}
          </section>}
          {!showModels && <p className="text-sm text-muted-foreground">{t("modelSingleEndpoint")}</p>}

          {/* Channel Table Card */}
          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <Tabs value={tab} onValueChange={(next) => setTab(next as SlackChannelFilterTab)}>
                <TabsList>
                  <TabsTrigger value="external" className="tabular-nums">
                    {t("slackChannelsTabExternal", { count: externalCount })}
                  </TabsTrigger>
                  <TabsTrigger value="all" className="tabular-nums">
                    {t("slackChannelsTabAll", { count: allCount })}
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <SearchInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("slackChannelsFilterPlaceholder")}
                wrapperClassName="sm:w-56"
                className="h-9"
              />
            </div>

            {tab === "external" && externalCount === 0 && !query.trim() ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-foreground">{t("slackChannelsNoExternalTitle")}</p>
                <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
                  {t("slackChannelsNoExternalDesc")}
                </p>
              </div>
            ) : filteredChannels.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-muted-foreground">
                {t("slackChannelsNoMatches")}
              </div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-background/60 hover:bg-background/60">
                        <TableHead className="px-4 text-[13px] font-medium text-muted-foreground">
                          {t("slackChannelsColChannel")}
                        </TableHead>
                        {showModels && <TableHead className="px-4 text-[13px] text-muted-foreground">{t("modelChannel")}</TableHead>}
                        {showPosting && <>
                        <TableHead className="px-4 text-[13px] font-medium text-muted-foreground">
                          {t("slackChannelsColWho")}
                        </TableHead>
                        <TableHead className="px-4 text-[13px] font-medium text-muted-foreground">
                          {t("slackChannelsColReplies")}
                        </TableHead>
                        <TableHead className="px-4 text-[13px] font-medium text-muted-foreground">
                          {t("slackChannelsColNewPosts")}
                        </TableHead>
                        </>}
                        <TableHead className="px-4 text-right text-[13px] font-medium text-muted-foreground">
                          <span className="sr-only">{t("slackChannelsColAction")}</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredChannels.map((channel) => {
                        const effectivePolicy = normalizeChannelPolicy(draftPolicies[channel.id] ?? channel.policy);
                        const dirty = !policiesEqual(channel.policy, effectivePolicy);
                        const paused = showPosting && channel.isExternal && !draftToggle;

                        return (
                          <TableRow
                            key={channel.id}
                            className={cn(
                              "border-divider-subtle hover:bg-row-hover",
                              dirty && "bg-primary/[0.03] hover:bg-primary/[0.05]",
                            )}
                          >
                            <TableCell className="px-4 py-3.5 whitespace-normal">
                              <div className="flex items-center gap-1.5">
                                {channel.isPrivate ? (
                                  <Lock className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                                ) : (
                                  <Hash className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                                )}
                                <span className="font-medium text-foreground">{channel.name}</span>
                                {dirty ? (
                                  <span
                                    title={t("slackChannelsUnsavedIndicator")}
                                    aria-label={t("slackChannelsUnsavedIndicator")}
                                    className="size-1.5 shrink-0 rounded-full bg-primary"
                                  />
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-[13px] text-muted-foreground">
                                {channel.isExternal ? t("slackChannelsExternalLabel") : t("slackChannelsInternalLabel")}
                                {paused ? ` · ${t("slackChannelsPausedShort")}` : ""}
                              </p>
                            </TableCell>

                            {showModels && <TableCell className="px-4 py-3.5 text-muted-foreground">
                              {effectivePolicy.defaultModel ? modelDisplayName(effectivePolicy.defaultModel) : t("modelInherit")}
                            </TableCell>}
                            {showPosting && <>
                            <TableCell className={cn("px-4 py-3.5", paused && "opacity-55")}>
                              <WhoCell channel={channel} policy={effectivePolicy} t={t} />
                            </TableCell>

                            <TableCell className={cn("px-4 py-3.5", paused && "opacity-55")}>
                              <PostModeCell
                                isExternal={channel.isExternal}
                                mode={effectivePolicy.threadReplyMode}
                                t={t}
                              />
                            </TableCell>

                            <TableCell className={cn("px-4 py-3.5", paused && "opacity-55")}>
                              <PostModeCell
                                isExternal={channel.isExternal}
                                mode={effectivePolicy.newPostsMode}
                                t={t}
                              />
                            </TableCell>

                            </>}
                            <TableCell className="px-4 py-3.5 text-right">
                              {showModels || (showPosting && channel.isExternal) ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={(!showModels && paused) || saving}
                                  onClick={() => openEditDialog(channel)}
                                >
                                  {t("slackChannelsEdit")}
                                </Button>
                              ) : (
                                <span className="text-[13px] text-subtle-foreground">
                                  {t("slackChannelsManagedAuto")}
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* Mobile stacked rows */}
                <ul className="divide-y divide-divider-subtle md:hidden">
                  {filteredChannels.map((channel) => {
                    const effectivePolicy = normalizeChannelPolicy(draftPolicies[channel.id] ?? channel.policy);
                    const dirty = !policiesEqual(channel.policy, effectivePolicy);
                    const paused = showPosting && channel.isExternal && !draftToggle;

                    return (
                      <li
                        key={channel.id}
                        className={cn("space-y-3 px-4 py-3.5", dirty && "bg-primary/[0.03]")}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {channel.isPrivate ? (
                                <Lock className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                              ) : (
                                <Hash className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                              )}
                              <span className="truncate font-medium text-foreground">{channel.name}</span>
                              {dirty ? (
                                <span
                                  title={t("slackChannelsUnsavedIndicator")}
                                  aria-label={t("slackChannelsUnsavedIndicator")}
                                  className="size-1.5 shrink-0 rounded-full bg-primary"
                                />
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-[13px] text-muted-foreground">
                              {channel.isExternal ? t("slackChannelsExternalLabel") : t("slackChannelsInternalLabel")}
                              {paused ? ` · ${t("slackChannelsPausedShort")}` : ""}
                            </p>
                          </div>

                          {showModels || (showPosting && channel.isExternal) ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={(!showModels && paused) || saving}
                              onClick={() => openEditDialog(channel)}
                            >
                              {t("slackChannelsEdit")}
                            </Button>
                          ) : (
                            <span className="shrink-0 text-[13px] text-subtle-foreground">
                              {t("slackChannelsManagedAuto")}
                            </span>
                          )}
                        </div>

                        {showModels && <p className="flex justify-between gap-3 text-[13px]">
                          <span className="text-muted-foreground">{t("modelChannel")}</span>
                          {effectivePolicy.defaultModel ? modelDisplayName(effectivePolicy.defaultModel) : t("modelInherit")}
                        </p>}
                        {showPosting && <dl className={cn("grid grid-cols-1 gap-2 text-[13px]", paused && "opacity-55")}>
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-muted-foreground">{t("slackChannelsColWho")}</dt>
                            <dd className="text-right">
                              <WhoCell channel={channel} policy={effectivePolicy} t={t} align="right" />
                            </dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-muted-foreground">{t("slackChannelsColReplies")}</dt>
                            <dd className="text-right">
                              <PostModeCell
                                isExternal={channel.isExternal}
                                mode={effectivePolicy.threadReplyMode}
                                t={t}
                              />
                            </dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-muted-foreground">{t("slackChannelsColNewPosts")}</dt>
                            <dd className="text-right">
                              <PostModeCell
                                isExternal={channel.isExternal}
                                mode={effectivePolicy.newPostsMode}
                                t={t}
                              />
                            </dd>
                          </div>
                        </dl>}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          {showPosting && <div className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-[13px] text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <p>{t("slackChannelsGuardrailNote")}</p>
          </div>}
        </>
      )}

      {/* Sticky Bottom Save Bar */}
      {changeCount > 0 ? (
        <div
          role="region"
          aria-live="polite"
          className="fixed inset-x-4 bottom-5 z-40 mx-auto max-w-[640px] rounded-xl border border-border bg-card px-4 py-3 shadow-overlay"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground tabular-nums">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning-dot" />
                <span>
                  {changeCount === 1
                    ? t("slackChannelsUnsavedOne")
                    : t("slackChannelsUnsavedMany", { count: changeCount })}
                </span>
              </p>
              {saveError ? (
                <p role="alert" className="text-[13px] text-destructive">
                  {t(saveError)}
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2">
              <Button type="button" variant="outline" size="sm" disabled={saving} onClick={handleDiscard}>
                {t("slackChannelsDiscard")}
              </Button>
              <Button type="button" size="sm" disabled={saving} onClick={() => void handleSave()}>
                {saving ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : null}
                {saving ? t("slackChannelsSaving") : t("slackChannelsSaveChanges")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Edit Channel Dialog */}
      <Dialog
        open={Boolean(editingChannel && modalDraft)}
        onOpenChange={(open) => {
          if (!open && !confirmOpen) closeEditDialog();
        }}
      >
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-[520px]">
          {editingChannel && modalDraft ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-1.5 pr-8">
                  {editingChannel.isPrivate ? (
                    <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  ) : (
                    <Hash className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <span className="truncate">{editingChannel.name}</span>
                </DialogTitle>
                <DialogDescription>{editingChannel.isExternal && editPosting ? t("slackChannelsEditSubtitle") : t("modelChannels")}</DialogDescription>
              </DialogHeader>

              {showModels && <div className="space-y-2">
                <p className="text-[13px] font-medium">{t("modelChannel")}</p>
                <ModelPicker label={t("modelChannel")} catalog={catalog} inherit={t("modelInherit")}
                  value={modalDraft.defaultModel ?? null} onChange={defaultModel => setModalDraft({ ...modalDraft, defaultModel })} />
              </div>}
              {editingChannel.isExternal && editPosting && <div className="space-y-4">
                {/* Control 1: Who can prompt */}
                <div className="space-y-2">
                  <p className="text-[13px] font-medium text-foreground">{t("slackChannelsColWho")}</p>
                  <PolicyRadioPair
                    label={t("slackChannelsColWho")}
                    value={modalDraft.allowExternalPrompt ? "external" : "members"}
                    onValueChange={(next) => {
                      const allowExternal = next === "external";
                      setModalDraft((prev) =>
                        prev ? normalizeChannelPolicy({ ...prev, allowExternalPrompt: allowExternal }) : prev,
                      );
                    }}
                    options={[
                      {
                        value: "members",
                        title: t("slackChannelsMembersOnly"),
                        description: t("slackChannelsMembersOnlyDesc"),
                      },
                      {
                        value: "external",
                        title: t("slackChannelsPlusExternal"),
                        description: t("slackChannelsPlusExternalDesc"),
                        warn: true,
                      },
                    ]}
                  />
                </div>

                {/* Control 2: Replies in threads */}
                <div className="space-y-2">
                  <p className="text-[13px] font-medium text-foreground">{t("slackChannelsColReplies")}</p>
                  <PolicyRadioPair
                    label={t("slackChannelsColReplies")}
                    value={modalDraft.threadReplyMode}
                    onValueChange={(next) => {
                      if (modalDraft.allowExternalPrompt && next === "preview") return;
                      setModalDraft((prev) =>
                        prev ? normalizeChannelPolicy({ ...prev, threadReplyMode: next as SlackPostMode }) : prev,
                      );
                    }}
                    options={[
                      {
                        value: "preview",
                        title: t("slackChannelsPreviewFirst"),
                        description: t("slackChannelsPreviewFirstRepliesDesc"),
                        disabled: modalDraft.allowExternalPrompt,
                      },
                      {
                        value: "auto",
                        title: t("slackChannelsAutoSend"),
                        description: t("slackChannelsAutoSendRepliesDesc"),
                        warn: true,
                      },
                    ]}
                  />
                  {modalDraft.allowExternalPrompt ? (
                    <p className="text-[13px] leading-snug text-warning">{t("slackChannelsAutoLockNote")}</p>
                  ) : null}
                </div>

                {/* Control 3: New posts by Waka */}
                <div className="space-y-2">
                  <p className="text-[13px] font-medium text-foreground">{t("slackChannelsColNewPosts")}</p>
                  <PolicyRadioPair
                    label={t("slackChannelsColNewPosts")}
                    value={modalDraft.newPostsMode}
                    onValueChange={(next) => {
                      setModalDraft((prev) =>
                        prev ? normalizeChannelPolicy({ ...prev, newPostsMode: next as SlackPostMode }) : prev,
                      );
                    }}
                    options={[
                      {
                        value: "preview",
                        title: t("slackChannelsPreviewFirst"),
                        description: t("slackChannelsPreviewFirstPostsDesc"),
                      },
                      {
                        value: "auto",
                        title: t("slackChannelsAutoSend"),
                        description: t("slackChannelsAutoSendPostsDesc"),
                        warn: true,
                      },
                    ]}
                  />
                  {modalDraft.newPostsMode === "preview" ? (
                    <p className="text-[13px] leading-snug text-muted-foreground">
                      {t("slackChannelsPreviewPostsNote")}
                    </p>
                  ) : null}
                </div>

                {/* Amber Warning Callout */}
                {modalDraft.allowExternalPrompt ||
                modalDraft.threadReplyMode === "auto" ||
                modalDraft.newPostsMode === "auto" ? (
                  <div
                    role="note"
                    className="flex items-start gap-2.5 rounded-lg border border-warning-dot/40 bg-warning-bg px-3.5 py-2.5 text-[13px] leading-snug text-warning"
                  >
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <p>
                      {modalDraft.allowExternalPrompt
                        ? t("slackChannelsWarningExternal")
                        : t("slackChannelsWarningAutoSend")}
                    </p>
                  </div>
                ) : null}
              </div>}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeEditDialog}>
                  {t("cancel")}
                </Button>
                <Button type="button" onClick={handleApplyClick}>
                  {t("slackChannelsApply")}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Red Confirmation AlertDialog for permissive deltas */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="sm:max-w-[440px]">
          {editingChannel && modalDraft ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="text-destructive">
                  {t("slackChannelsConfirmTitle", { channel: editingChannel.name })}
                </AlertDialogTitle>
                <AlertDialogDescription>{t("slackChannelsConfirmDesc")}</AlertDialogDescription>
              </AlertDialogHeader>

              <ul className="space-y-1.5 rounded-lg border border-border bg-muted/60 px-3.5 py-3 text-[13px] text-foreground">
                {modalDraft.allowExternalPrompt ? (
                  <li className="flex items-start gap-2">
                    <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-destructive" />
                    <span>{t("slackChannelsConfirmBulletExternal")}</span>
                  </li>
                ) : null}
                {modalDraft.threadReplyMode === "auto" ? (
                  <li className="flex items-start gap-2">
                    <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-destructive" />
                    <span>{t("slackChannelsConfirmBulletReplies")}</span>
                  </li>
                ) : null}
                {modalDraft.newPostsMode === "auto" ? (
                  <li className="flex items-start gap-2">
                    <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-destructive" />
                    <span>{t("slackChannelsConfirmBulletPosts")}</span>
                  </li>
                ) : null}
              </ul>

              <AlertDialogFooter>
                <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                <AlertDialogAction className={DESTRUCTIVE_ACTION} onClick={commitModalDraft}>
                  {t("slackChannelsApply")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : null}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function WhoCell({
  channel,
  policy,
  t,
  align = "left",
}: {
  channel: SlackManagedChannel;
  policy: SlackChannelPolicy;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  align?: "left" | "right";
}) {
  if (!channel.isExternal || !policy.allowExternalPrompt) {
    return <span className="text-sm text-muted-foreground">{t("slackChannelsMembersOnly")}</span>;
  }
  return (
    <div className={cn("flex flex-col gap-0.5", align === "right" ? "items-end" : "items-start")}>
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-warning">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning-dot" />
        <span>{t("slackChannelsPlusExternal")}</span>
      </span>
    </div>
  );
}

function PostModeCell({
  isExternal,
  mode,
  t,
}: {
  isExternal: boolean;
  mode: SlackPostMode;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}) {
  if (!isExternal) {
    return <span className="text-sm text-muted-foreground">{t("slackChannelsAutoSend")}</span>;
  }
  if (mode === "auto") {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-warning">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning-dot" />
        <span>{t("slackChannelsAutoSend")}</span>
      </span>
    );
  }
  return <span className="text-sm text-muted-foreground">{t("slackChannelsPreviewFirst")}</span>;
}

type PolicyRadioOption = {
  value: string;
  title: string;
  description: string;
  warn?: boolean;
  disabled?: boolean;
};

function PolicyRadioPair({
  label,
  value,
  options,
  onValueChange,
}: {
  label: string;
  value: string;
  options: [PolicyRadioOption, PolicyRadioOption];
  onValueChange: (value: string) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          nativeButton
          render={<button type="button" />}
          className={cn(
            "flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-lg border border-input bg-card px-3 py-2.5 text-left transition-colors duration-150 ease-out outline-none",
            "hover:border-input-hover hover:bg-muted/40",
            "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
            option.warn
              ? "data-checked:border-warning-dot data-checked:bg-warning-bg/70 data-checked:hover:border-warning-dot data-checked:hover:bg-warning-bg/70"
              : "data-checked:border-primary data-checked:bg-primary/5 data-checked:hover:border-primary data-checked:hover:bg-primary/5",
            "data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-50",
            "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          <span className="text-sm font-medium text-foreground">{option.title}</span>
          <span className="text-[13px] leading-snug text-muted-foreground">{option.description}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}

function AdminOnlyCard() {
  const { t } = useLocale();
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-6">
      <div className="flex items-start gap-3">
        <Lock className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="space-y-1">
          <h2 className="text-[15px] font-medium text-foreground">{t("slackChannelsAdminOnlyTitle")}</h2>
          <p className="text-[13px] text-muted-foreground">{t("slackChannelsAdminOnlyDesc")}</p>
        </div>
      </div>
      <div>
        <Link href="/channels" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          {t("slackChannelsBackToApps")}
        </Link>
      </div>
    </section>
  );
}

function SlackNotConnectedCard() {
  const { t } = useLocale();
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-6">
      <div className="flex items-start gap-3.5">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-card">
          <ChannelLogo id="slack" className="size-6" />
        </span>
        <div className="space-y-1">
          <h2 className="text-[15px] font-medium text-foreground">{t("slackChannelsNotConnectedTitle")}</h2>
          <p className="text-[13px] text-muted-foreground">{t("slackChannelsNotConnectedDesc")}</p>
        </div>
      </div>
      <div>
        <Link href="/channels" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          {t("slackChannelsBackToApps")}
        </Link>
      </div>
    </section>
  );
}

function SlackChannelsSkeleton() {
  return (
    <div aria-hidden className="space-y-6">
      <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4 sm:px-5">
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <Skeleton className="h-5 w-8 rounded-full" />
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <Skeleton className="h-9 w-48 rounded-lg" />
          <Skeleton className="h-9 w-56 rounded-md" />
        </div>
        <div className="divide-y divide-divider-subtle">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-20" />
              </div>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-14 rounded-sm" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
