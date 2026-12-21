"use client";

import { trackProductEvent } from "@/lib/analytics/product-client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ModelSettingsSection } from "@/components/model-picker";
import { OrgAvatar } from "@/components/org-avatar";
import { PageHeader, PageLoadError } from "@/components/page-header";
import { SettingRow, SettingsSection, settingsPanel } from "@/components/settings-panel";
import { TimeZonePicker } from "@/components/time-zone-picker";
import { useWorkbenchOrg } from "@/components/workbench-state";
import {
  AlertDialog,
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
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient } from "@/lib/auth/client";
import { isSlackPlaceholderEmail } from "@/lib/auth/placeholder-email";
import { CONSOLE_HOME } from "@/lib/auth/post-auth-destination";
import { errorCopyKey } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n";
import { LOCALE_LABELS } from "@/lib/locale";
import { skillChatHref } from "@/lib/skill-showcase";
import {
  DEFAULT_WAKA_NAME, PERSONALITIES, REPLY_LANGUAGES, TEAM_NAME_MAX, WAKA_NAME_MAX, WORKSPACE_INSTRUCTIONS_MAX,
  isPersonality, isReplyLanguage,
} from "@/lib/team-settings";
import { browserTimeZone, timeZoneOptions } from "@/lib/time-zone";
import { DEFAULT_TIME_ZONE } from "@waka/db/reminder-schedule";
import { visibleEmail } from "@/lib/utils";

type TeamMember = { id: string; userId: string; role: string; user: { name: string; email: string } };
type Team = {
  id: string;
  name: string;
  logo: string | null;
  wakaName: string | null;
  replyLanguage: string | null;
  personality: string | null;
  workspaceInstructions: string | null;
  timeZone: string | null;
  members: TeamMember[];
};
type Loaded = { kind: "ready"; team: Team } | { kind: "error" };
type AuthResult = { error?: { code?: string; message?: string; status?: number } | null };

const AUTO = "auto";
/** Resize the avatar to a square of this size before saving. */
const LOGO_SIZE = 128;
const LOGO_INPUT_MAX_BYTES = 10 * 1024 * 1024;

async function fetchTeam(organizationId: string): Promise<Loaded> {
  const result = await authClient.organization.getFullOrganization({ query: { organizationId } });
  if (result.error || !result.data) return { kind: "error" };
  const data = result.data as unknown as Team;
  return {
    kind: "ready",
    team: {
      id: data.id,
      name: data.name,
      logo: data.logo ?? null,
      wakaName: data.wakaName ?? null,
      replyLanguage: data.replyLanguage ?? null,
      personality: data.personality ?? null,
      workspaceInstructions: data.workspaceInstructions ?? null,
      timeZone: data.timeZone ?? null,
      members: data.members ?? [],
    },
  };
}

/** Center-crop the image to a square, resize to 128px and encode it as a WebP data URL with a PNG fallback. */
async function logoDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = LOGO_SIZE;
  canvas.height = LOGO_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas_unavailable");
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, LOGO_SIZE, LOGO_SIZE);
  bitmap.close();
  const webp = canvas.toDataURL("image/webp", 0.85);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
}

/**
 * Team settings use Better Auth's organization API. The server restricts writes to admins and validates fields in
 * the auth.ts organization hooks (lib/team-settings.ts).
 * Members see read-only values without destructive actions.
 */
export function TeamSettingsView() {
  const { orgId } = useWorkbenchOrg();
  // A team switch can keep this page mounted. Never carry a draft into another team.
  return <TeamSettingsForm key={orgId} />;
}

function TeamSettingsForm() {
  const { locale, t } = useLocale();
  const router = useRouter();
  const workbench = useWorkbenchOrg();
  const { data: session } = authClient.useSession();
  const organizationId = workbench.orgId;
  const isAdmin = workbench.role === "admin";
  const myUserId = session?.user.id ?? null;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState(false);
  const [wakaDraft, setWakaDraft] = useState<string | null>(null);
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const browserZone = useMemo(() => browserTimeZone(), []);

  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTo, setTransferTo] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deletePreview, setDeletePreview] = useState<{
    canDelete: boolean;
    billingBlocked: boolean;
    billingBlockReason: "active_subscription" | "unpaid_pix_upgrade" | null;
    hasSlack: boolean;
    verificationMode: "email_otp" | "password" | "fresh_whatsapp_session" | "fresh_session";
    sessionFresh: boolean;
    email: string | null;
  } | null>(null);
  const [deletePreviewError, setDeletePreviewError] = useState(false);
  const [deletePreviewVersion, setDeletePreviewVersion] = useState(0);
  const [deleteCode, setDeleteCode] = useState("");
  const [deleteCodeSent, setDeleteCodeSent] = useState(false);
  const [sendingDeleteCode, setSendingDeleteCode] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteErrorKey, setDeleteErrorKey] = useState<ReturnType<typeof errorCopyKey> | null>(null);

  useEffect(() => {
    if (!organizationId) return;
    let cancelled = false;
    void fetchTeam(organizationId).then((result) => {
      if (!cancelled) setLoaded(result);
    });
    return () => {
      cancelled = true;
    };
  }, [organizationId, version]);

  const team = loaded?.kind === "ready" ? loaded.team : null;

  /** Save team settings, then reload them and refresh the team name and avatar in the sidebar. */
  async function save(key: string, data: Record<string, unknown>, success: string): Promise<boolean> {
    if (!organizationId || saving) return false;
    setSaving(key);
    const result: AuthResult = await authClient.organization
      .update({ organizationId, data })
      .catch((error: unknown) => ({ error: { message: error instanceof Error ? error.message : undefined } }));
    setSaving(null);
    if (result.error) {
      toast.error(t("teamErrorSave"), { description: t(errorCopyKey(result.error)) });
      return false;
    }
    if (key === "replyLanguage" || (key === "timeZone" && team?.timeZone !== data.timeZone)) {
      trackProductEvent("waka_preference_changed", { org_id: organizationId, scope: "team", setting_class: key === "timeZone" ? "time_zone" : "language" });
    }
    if (key === "personality" || key === "workspaceInstructions") {
      trackProductEvent("waka_preference_changed", { org_id: organizationId, scope: "team", setting_class: key });
    }
    toast.success(success);
    setVersion((value) => value + 1);
    workbench.refresh();
    return true;
  }

  async function onSaveName() {
    if (nameDraft === null || !team) return;
    const next = nameDraft.replace(/\s+/g, " ").trim();
    if (!next) {
      setNameError(true);
      return;
    }
    if (next === team.name) {
      setNameDraft(null);
      return;
    }
    if (await save("name", { name: next }, t("teamNameSaved"))) setNameDraft(null);
  }

  async function onSaveWakaName() {
    if (wakaDraft === null || !team) return;
    const next = wakaDraft.replace(/\s+/g, " ").trim();
    if (next === (team.wakaName ?? "")) {
      setWakaDraft(null);
      return;
    }
    if (await save("wakaName", { wakaName: next || null }, t("teamWakaNameSaved"))) setWakaDraft(null);
  }

  async function onPickLogo(file: File | undefined) {
    if (!file) return;
    if (file.size > LOGO_INPUT_MAX_BYTES || !file.type.startsWith("image/")) {
      toast.error(t("teamAvatarInvalid"));
      return;
    }
    let logo: string;
    try {
      logo = await logoDataUrl(file);
    } catch {
      toast.error(t("teamAvatarInvalid"));
      return;
    }
    await save("logo", { logo }, t("teamAvatarUpdated"));
  }

  async function onTransfer() {
    if (!organizationId || !team || !transferTo || saving) return;
    const target = team.members.find((member) => member.id === transferTo);
    const me = team.members.find((member) => member.userId === myUserId);
    if (!target || !me) return;
    setSaving("transfer");
    const fail = (result: AuthResult) => {
      setSaving(null);
      toast.error(t("teamErrorTransfer"), { description: t(errorCopyKey(result.error)) });
    };
    // Promote the other member before demoting yourself so the team still has an admin if the second step fails.
    if (target.role !== "admin") {
      const promoted: AuthResult = await authClient.organization
        .updateMemberRole({ organizationId, memberId: target.id, role: "admin" })
        .catch(() => ({ error: { code: "NETWORK_ERROR" } }));
      if (promoted.error) return fail(promoted);
    }
    const stepped: AuthResult = await authClient.organization
      .updateMemberRole({ organizationId, memberId: me.id, role: "member" })
      .catch(() => ({ error: { code: "NETWORK_ERROR" } }));
    if (stepped.error) return fail(stepped);
    setSaving(null);
    setTransferOpen(false);
    toast.success(t("teamTransferDone", { name: target.user.name || visibleEmail(target.user.email) }));
    workbench.refresh();
    setVersion((value) => value + 1);
  }

  useEffect(() => {
    if (!deleteOpen || !organizationId) return;
    let cancelled = false;
    void fetch(`/api/me/deletion-preview?orgId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as NonNullable<typeof deletePreview>;
      })
      .then((data) => {
        if (!cancelled) {
          setDeletePreviewError(false);
          setDeletePreview(data);
        }
      })
      .catch(() => {
        if (!cancelled) setDeletePreviewError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [deleteOpen, organizationId, deletePreviewVersion]);

  async function onSendDeleteCode() {
    if (!organizationId || sendingDeleteCode || saving === "delete") return;
    setSendingDeleteCode(true);
    setDeleteErrorKey(null);
    try {
      const res = await fetch("/api/me/deletion-code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "org", orgId: organizationId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setDeleteErrorKey(errorCopyKey({ code: data.error, status: res.status }));
        return;
      }
      setDeleteCodeSent(true);
    } catch {
      setDeleteErrorKey("errorNetwork");
    } finally {
      setSendingDeleteCode(false);
    }
  }

  async function onDelete() {
    if (!organizationId || !team || !deletePreview || !deletePreview.canDelete || saving || deleteText.trim() !== team.name) return;
    setSaving("delete");
    setDeleteErrorKey(null);
    try {
      const payload: Record<string, unknown> = { confirmName: deleteText.trim() };
      if (deletePreview.verificationMode === "email_otp") payload.code = deleteCode.trim();
      else if (deletePreview.verificationMode === "password") payload.password = deletePassword;

      const res = await fetch(`/api/orgs/${encodeURIComponent(organizationId)}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      setSaving(null);
      if (!res.ok) {
        const key = errorCopyKey({ code: data.code ?? data.error, status: res.status });
        setDeleteErrorKey(key);
        if (data.error === "active_subscription") {
          setDeletePreviewVersion((v) => v + 1);
        }
        return;
      }
      setDeleteOpen(false);
      toast.success(t("teamDeleteDone", { name: team.name }));
      workbench.refresh();
      router.push(CONSOLE_HOME);
      router.refresh();
    } catch {
      setSaving(null);
      setDeleteErrorKey("errorNetwork");
    }
  }

  if (!organizationId) return null;

  if (loaded?.kind === "error") {
    return (
      <div className="mx-auto flex w-full max-w-[896px] flex-col gap-9">
        <PageHeader title={t("teamTitle")} />
        <PageLoadError
          message={t("teamLoadError")}
          onRetry={() => {
            setLoaded(null);
            setVersion((value) => value + 1);
          }}
        />
      </div>
    );
  }

  if (!team) {
    return (
      <div aria-busy="true" className="mx-auto flex w-full max-w-[896px] flex-col gap-9">
        <PageHeader title={t("teamTitle")} />
        <SettingsSection title={t("teamSectionProfile")}>
          <div aria-hidden className={settingsPanel}>
            {[0, 1].map((index) => (
              <div key={index} className="flex h-16 items-center justify-between gap-6 px-5">
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-9 w-full max-w-[300px]" />
              </div>
            ))}
          </div>
        </SettingsSection>
      </div>
    );
  }

  const nameValue = nameDraft ?? team.name;
  const wakaValue = wakaDraft ?? team.wakaName ?? "";
  const language = isReplyLanguage(team.replyLanguage) ? team.replyLanguage : AUTO;
  const languageLabel = (value: string) => (value === AUTO ? t("teamReplyLanguageAuto") : (isReplyLanguage(value) ? LOCALE_LABELS[value] : value));
  const style = isPersonality(team.personality) ? team.personality : "standard";
  const instructions = instructionsDraft ?? team.workspaceInstructions ?? "";
  const length = Array.from(instructions).length;
  const overLimit = length > WORKSPACE_INSTRUCTIONS_MAX;
  const normalized = instructions.trim() || null;
  const others = team.members.filter((member) => member.userId !== myUserId && !isSlackPlaceholderEmail(member.user.email));
  const transferTarget = others.find((member) => member.id === transferTo) ?? null;
  const memberLabel = (member: TeamMember) => member.user.name || visibleEmail(member.user.email);

  return (
    <div className="mx-auto flex w-full max-w-[896px] flex-col gap-9">
      <PageHeader title={t("teamTitle")} />

      <SettingsSection title={t("teamSectionProfile")}>
        <div className={settingsPanel}>
          <SettingRow label={t("teamAvatar")}>
            <div className="flex items-center gap-3">
              <OrgAvatar name={team.name} logo={team.logo} className="size-[38px] text-[15px]" />
              {isAdmin ? (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden
                    data-testid="team-avatar-input"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      void onPickLogo(file);
                    }}
                  />
                  <Button type="button" variant="outline" size="sm" disabled={saving !== null} onClick={() => fileRef.current?.click()}>
                    {saving === "logo" ? <Loader2 className="animate-spin" /> : <ImageUp />}
                    {t("teamAvatarUpload")}
                  </Button>
                  {team.logo ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={saving !== null}
                      onClick={() => void save("logo", { logo: null }, t("teamAvatarRemoved"))}
                    >
                      {t("teamAvatarRemove")}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          </SettingRow>
          <SettingRow label={t("teamName")} labelFor="team-name">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void onSaveName();
              }}
            >
              <Input
                id="team-name"
                value={nameValue}
                maxLength={TEAM_NAME_MAX}
                autoComplete="organization"
                disabled={!isAdmin || saving === "name"}
                aria-invalid={nameError || undefined}
                aria-describedby={nameError ? "team-name-error" : undefined}
                onChange={(event) => {
                  setNameDraft(event.target.value);
                  if (nameError) setNameError(false);
                }}
                onBlur={() => void onSaveName()}
              />
            </form>
            {nameError ? (
              <p id="team-name-error" role="alert" className="mt-1.5 text-[13px] text-destructive">
                {t("teamNameRequired")}
              </p>
            ) : null}
          </SettingRow>
        </div>
      </SettingsSection>

      <SettingsSection title={t("teamSectionWaka")}>
        <div className={settingsPanel}>
          <SettingRow label={t("teamWakaName")} labelFor="team-waka-name" hint={t("teamWakaNameHint")}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void onSaveWakaName();
              }}
            >
              <Input
                id="team-waka-name"
                value={wakaValue}
                placeholder={DEFAULT_WAKA_NAME}
                maxLength={WAKA_NAME_MAX}
                autoComplete="off"
                disabled={!isAdmin || saving === "wakaName"}
                onChange={(event) => setWakaDraft(event.target.value)}
                onBlur={() => void onSaveWakaName()}
              />
            </form>
          </SettingRow>
          <SettingRow label={t("teamReplyLanguage")}>
            <Select
              value={language}
              disabled={!isAdmin || saving !== null}
              onValueChange={(next) => {
                const value = typeof next === "string" ? next : AUTO;
                if (value === language) return;
                void save(
                  "replyLanguage",
                  { replyLanguage: value === AUTO ? null : value },
                  t("teamReplyLanguageSaved", { language: languageLabel(value) }),
                );
              }}
            >
              <SelectTrigger className="w-full" aria-label={t("teamReplyLanguage")}>
                <SelectValue>{(value) => languageLabel(value as string)}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} align="start">
                {[AUTO, ...REPLY_LANGUAGES].map((value) => (
                  <SelectItem key={value} value={value}>
                    {languageLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow label={t("accountTimeZone")} hint={t("teamTimeZoneHint")}>
            <TimeZonePicker
              value={team.timeZone ?? DEFAULT_TIME_ZONE}
              browserZone={browserZone}
              busy={saving === "timeZone"}
              disabled={!isAdmin || saving !== null}
              onChange={(next) => {
                const picked = timeZoneOptions(locale, [next])[0];
                void save("timeZone", { timeZone: next }, t("accountTimeZoneChanged", { city: picked?.city ?? next, offset: picked?.offset ?? "" }));
              }}
            />
          </SettingRow>
          <SettingRow label={t("teamStyle")} hint={t(style === "warm" ? "teamWarmHint" : "teamStandardHint")}>
            <Select
              value={style}
              disabled={!isAdmin || saving !== null}
              onValueChange={(value) => {
                if (!isPersonality(value) || value === style) return;
                void save("personality", { personality: value === "standard" ? null : value }, t("teamStyleSaved"));
              }}
            >
              <SelectTrigger className="w-full" aria-label={t("teamStyle")}>
                <SelectValue>{t(style === "warm" ? "teamWarm" : "teamStandard")}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} align="start">
                {PERSONALITIES.map((value) => (
                  <SelectItem key={value} value={value}>{t(value === "warm" ? "teamWarm" : "teamStandard")}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow
            label={t("teamInstructions")}
            labelFor="team-instructions"
            hint={t(isAdmin ? "teamInstructionsHint" : "teamInstructionsReadOnly")}
          >
            <Textarea
              id="team-instructions"
              rows={5}
              className="field-sizing-fixed resize-y"
              placeholder={isAdmin ? t("teamInstructionsExample") : undefined}
              value={instructions}
              disabled={!isAdmin || saving === "workspaceInstructions"}
              aria-invalid={overLimit}
              aria-describedby="team-instructions-count"
              onChange={(event) => setInstructionsDraft(event.target.value)}
            />
            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span id="team-instructions-count" className={overLimit ? "text-destructive" : undefined}>
                {length.toLocaleString(locale)} / {WORKSPACE_INSTRUCTIONS_MAX.toLocaleString(locale)}
              </span>
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  disabled={saving !== null || overLimit || normalized === team.workspaceInstructions}
                  onClick={async () => {
                    if (await save("workspaceInstructions", { workspaceInstructions: normalized }, t("teamInstructionsSaved"))) {
                      setLoaded({ kind: "ready", team: { ...team, workspaceInstructions: normalized } });
                      setInstructionsDraft(null);
                    }
                  }}
                >
                  {saving === "workspaceInstructions" && <Loader2 className="animate-spin" />}
                  {t("save")}
                </Button>
              )}
            </div>
          </SettingRow>
          <SettingRow label={t("teamBrand")} hint={<span className="wrap-anywhere">{t("teamBrandHint")}</span>}>
            <Link
              className={buttonVariants({ variant: "outline", size: "sm" })}
              href={skillChatHref("brand-kit", t("teamBrandPrompt"))}
              onClick={() => trackProductEvent("waka_skill_selected", { org_id: organizationId, origin: "team_settings" })}
            >
              {t("teamBrandSetup")} →
            </Link>
          </SettingRow>
        </div>
      </SettingsSection>

      <ModelSettingsSection key={organizationId} orgId={organizationId} />

      {isAdmin ? (
        <SettingsSection title={t("teamSectionDanger")}>
          <div className={settingsPanel}>
            <DangerRow title={t("teamTransfer")} hint={t("teamTransferHint")}>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setTransferTo(null);
                  setTransferOpen(true);
                }}
              >
                {t("teamTransferBtn")}
              </Button>
            </DangerRow>
            <DangerRow title={t("teamDelete")} hint={t("teamDeleteHint")}>
              <Button
                type="button"
                variant="destructive"
                data-testid="team-delete-open"
                onClick={() => {
                  setDeleteText("");
                  setDeletePreview(null);
                  setDeletePreviewError(false);
                  setDeleteCode("");
                  setDeleteCodeSent(false);
                  setDeletePassword("");
                  setDeleteErrorKey(null);
                  setDeleteOpen(true);
                }}
              >
                <Trash2 />
                {t("teamDelete")}
              </Button>
            </DangerRow>
          </div>
        </SettingsSection>
      ) : null}

      <Dialog open={transferOpen} onOpenChange={(open) => (saving === "transfer" ? undefined : setTransferOpen(open))}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{t("teamTransferTitle")}</DialogTitle>
            {transferTarget ? (
              <DialogDescription>{t("teamTransferBody", { name: memberLabel(transferTarget) })}</DialogDescription>
            ) : null}
          </DialogHeader>
          {others.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("teamTransferNoMembers")}</p>
          ) : (
            <div className="space-y-2">
              <span id="team-transfer-label" className="block text-sm font-medium text-foreground">
                {t("teamTransferPick")}
              </span>
              <Select value={transferTo} onValueChange={(next) => setTransferTo(typeof next === "string" ? next : null)}>
                <SelectTrigger className="w-full" aria-labelledby="team-transfer-label">
                  <SelectValue>
                    {(value) => {
                      const member = others.find((row) => row.id === value);
                      return member ? memberLabel(member) : t("teamTransferPickPlaceholder");
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} align="start">
                  {others.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {memberLabel(member)}
                      <span className="text-muted-foreground">{visibleEmail(member.user.email) !== memberLabel(member) ? visibleEmail(member.user.email) : ""}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving === "transfer"} onClick={() => setTransferOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="button" disabled={!transferTarget || saving === "transfer"} onClick={() => void onTransfer()}>
              {saving === "transfer" ? <Loader2 className="animate-spin" /> : null}
              {t("teamTransferBtn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={(open) => (saving === "delete" ? undefined : setDeleteOpen(open))}>
        <AlertDialogContent data-testid="team-delete-dialog">
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void onDelete();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>{t("teamDeleteTitle", { name: team.name })}</AlertDialogTitle>
              <AlertDialogDescription>{t("teamDeleteBody")}</AlertDialogDescription>
            </AlertDialogHeader>

            {deletePreviewError ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-3">
                <p className="text-sm text-destructive">{t("accountDeleteLoadError")}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => { setDeletePreview(null); setDeletePreviewError(false); setDeletePreviewVersion((v) => v + 1); }}>
                  {t("loginRetry")}
                </Button>
              </div>
            ) : !deletePreview ? (
              <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>{t("accountDeleteLoading")}</span>
              </div>
            ) : deletePreview.billingBlocked ? (
              <div role="alert" data-testid="team-delete-blocked-billing" className="space-y-2.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3.5 text-sm">
                <p className="font-medium text-destructive">{t("teamDeleteBlockedBillingTitle")}</p>
                <p className="text-[13px] text-muted-foreground">{t("teamDeleteBlockedBillingBody")}</p>
                <Link
                  href="/billing"
                  className="inline-flex h-8 items-center justify-center rounded-sm border border-input bg-background px-3 text-xs font-medium hover:bg-accent hover:text-accent-foreground"
                  onClick={() => setDeleteOpen(false)}
                >
                  {t("accountDeleteGoBilling")}
                </Link>
              </div>
            ) : (
              <div className="space-y-3.5">
                {deletePreview.hasSlack ? (
                  <p className="text-[13px] text-muted-foreground">{t("teamDeleteSlackNote")}</p>
                ) : null}
                <p className="text-xs text-muted-foreground">{t("accountDeleteExternalNote")}</p>
                <div className="space-y-2">
                  <label htmlFor="team-delete-confirm" className="block text-sm font-medium text-foreground">
                    {t("teamDeleteConfirmLabel", { name: team.name })}
                  </label>
                  <Input
                    id="team-delete-confirm"
                    value={deleteText}
                    autoComplete="off"
                    disabled={saving === "delete"}
                    onChange={(event) => setDeleteText(event.target.value)}
                  />
                </div>

                {deletePreview.verificationMode === "email_otp" ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="team-delete-code" className="text-[13px] font-medium text-foreground">
                        {t("deleteVerifyCodeLabel")}
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={sendingDeleteCode || saving === "delete"}
                        data-testid="team-delete-send-code"
                        onClick={() => void onSendDeleteCode()}
                      >
                        {sendingDeleteCode ? <Loader2 className="animate-spin" /> : null}
                        {deleteCodeSent ? t("deleteVerifyResendCode") : t("deleteVerifySendCode")}
                      </Button>
                    </div>
                    {deleteCodeSent && deletePreview.email ? (
                      <p className="text-xs text-muted-foreground">
                        {t("deleteVerifyCodeSent", { email: deletePreview.email })}
                      </p>
                    ) : null}
                    <Input
                      id="team-delete-code"
                      data-testid="team-delete-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder={t("deleteVerifyCodePlaceholder")}
                      value={deleteCode}
                      disabled={saving === "delete"}
                      onChange={(event) => setDeleteCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                  </div>
                ) : deletePreview.verificationMode === "password" ? (
                  <div className="space-y-2">
                    <label htmlFor="team-delete-password" className="block text-[13px] font-medium text-foreground">
                      {t("deleteVerifyPasswordLabel")}
                    </label>
                    <Input
                      id="team-delete-password"
                      data-testid="team-delete-password"
                      type="password"
                      autoComplete="current-password"
                      placeholder={t("deleteVerifyPasswordPlaceholder")}
                      value={deletePassword}
                      disabled={saving === "delete"}
                      onChange={(event) => setDeletePassword(event.target.value)}
                    />
                  </div>
                ) : !deletePreview.sessionFresh ? (
                  <p role="alert" data-testid="team-delete-whatsapp-stale" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[13px] text-destructive">
                    {deletePreview.verificationMode === "fresh_whatsapp_session" ? t("deleteVerifyWhatsappStale") : t("deleteVerifySessionStale")}
                  </p>
                ) : (
                  <p className="text-[13px] text-muted-foreground">
                    {t("deleteVerifySessionFresh")}
                  </p>
                )}
              </div>
            )}

            {deleteErrorKey ? (
              <p role="alert" data-testid="team-delete-error" className="text-sm text-destructive">
                {t(deleteErrorKey)}
              </p>
            ) : null}

            <AlertDialogFooter>
              <AlertDialogCancel disabled={saving === "delete"}>{t("cancel")}</AlertDialogCancel>
              {deletePreview?.canDelete ? (
                <Button
                  type="submit"
                  variant="destructive"
                  data-testid="team-delete-submit"
                  disabled={
                    deleteText.trim() !== team.name
                    || saving === "delete"
                    || (deletePreview.verificationMode === "email_otp" && deleteCode.trim().length !== 6)
                    || (deletePreview.verificationMode === "password" && !deletePassword)
                    || ((deletePreview.verificationMode === "fresh_whatsapp_session" || deletePreview.verificationMode === "fresh_session") && !deletePreview.sessionFresh)
                  }
                >
                  {saving === "delete" ? <Loader2 className="animate-spin" /> : null}
                  {t("teamDelete")}
                </Button>
              ) : null}
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DangerRow({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 px-5 py-3.5 sm:min-h-16 sm:flex-row sm:items-center sm:gap-6">
      <div className="min-w-0 flex-1 space-y-[3px]">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

