"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { SettingRow, SettingsSection, settingsPanel } from "@/components/settings-panel";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLocale } from "@/lib/i18n";
import { MODEL_USE_DEFAULT, modelDisplayName, type ModelOption, type ModelPreferences, type ModelSettings } from "@/lib/model-catalog";

function settingsUrl(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/model-settings`;
}

// Both callers are keyed by team, so neither drafts nor pending responses cross a team switch.
export function useModelSettings(orgId: string | null, refresh: boolean | number = false) {
  const [settings, setSettings] = useState<ModelSettings | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!orgId) return;
    const controller = new AbortController();
    fetch(settingsUrl(orgId), { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("model_settings_failed");
        const data: ModelSettings = await response.json();
        if (!controller.signal.aborted) {
          setSettings(data);
          setFailed(false);
        }
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [orgId, refresh]);
  return { settings, setSettings, failed };
}

const INHERIT = "inherit";

export function ModelPicker({ label, catalog, value, inherit, command, disabled, onChange }: {
  label: string;
  catalog: readonly ModelOption[];
  value: string | null;
  inherit: string;
  command?: boolean;
  disabled?: boolean;
  onChange: (id: string | null) => void;
}) {
  const { t } = useLocale();
  const tiers = { balanced: t("modelBalanced"), fast: t("modelFast"), deep: t("modelDeep") };
  const options: ModelOption[] = [
    { id: INHERIT, name: inherit },
    ...(command ? [{ id: MODEL_USE_DEFAULT, name: t("modelUseDefault") }] : []),
    ...catalog,
  ];
  return (
    <Select value={value ?? INHERIT} disabled={disabled}
      onValueChange={next => { if (next) onChange(next === INHERIT ? null : next); }}>
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue>{options.find(item => item.id === (value ?? INHERIT))?.name}</SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {options.map(item => (
          <SelectItem key={item.id} value={item.id}>
            {item.name}
            {item.tier && <span aria-hidden className="ml-2 text-xs text-muted-foreground">{tiers[item.tier]}</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ModelSettingsSection({ orgId }: { orgId: string }) {
  const { t } = useLocale();
  const [attempt, setAttempt] = useState(0);
  const { settings, setSettings, failed } = useModelSettings(orgId, attempt);
  const [saving, setSaving] = useState(false);
  async function save(key: keyof ModelPreferences, value: string | null) {
    if (!settings || saving || value === settings[key]) return;
    setSaving(true);
    try {
      const response = await fetch(settingsUrl(orgId), {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ [key]: value }),
      });
      if (!response.ok) throw new Error("model_settings_failed");
      setSettings(await response.json());
      toast.success(t("modelSaved"));
    } catch {
      toast.error(t("teamErrorSave"));
    } finally {
      setSaving(false);
    }
  }
  function row(key: keyof ModelPreferences, label: string, inherit: string) {
    if (!settings) return null;
    const command = key === "fastModel" || key === "deepModel";
    const value = settings[key];
    const editable = key === "personalDefaultModel" || settings.isAdmin;
    return (
      <SettingRow label={label}>
        {editable ? (
          <ModelPicker {...{ label, inherit, command, value }} catalog={settings.catalog} disabled={saving}
            onChange={id => void save(key, id)} />
        ) : (
          <span className="text-sm">{value === MODEL_USE_DEFAULT ? t("modelUseDefault") : value ? modelDisplayName(value) : inherit}</span>
        )}
      </SettingRow>
    );
  }
  if (!settings && !failed) return null;
  const automatic = (id: string) => t("modelAutomatic", { name: modelDisplayName(id) });
  return (
    <SettingsSection title={t("modelTitle")}>
      <div className={settingsPanel}>
        {!settings ? (
          <SettingRow label={t("teamLoadError")}>
            <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>{t("retry")}</Button>
          </SettingRow>
        ) : !settings.multiModelEnabled ? (
          <p className="px-5 py-4 text-sm text-muted-foreground">{t("modelSingleEndpoint")}</p>
        ) : (
          <>
            {row("personalDefaultModel", t("modelPersonal"), t("modelWorkspace"))}
            {row("workspaceDefaultModel", t("modelWorkspace"), automatic(settings.deployment.workspace))}
            {row("fastModel", "!fast", automatic(settings.deployment.fast))}
            {row("deepModel", "!deep", automatic(settings.deployment.deep))}
            {settings.slackConnected && (
              <SettingRow label={t("modelChannels")}>
                <Link className="text-sm font-medium hover:underline" href={settings.isAdmin ? "/channels/slack" : "/channels"}>
                  {settings.isAdmin ? t("slackManageChannels") : t("navBots")} →
                </Link>
              </SettingRow>
            )}
          </>
        )}
      </div>
    </SettingsSection>
  );
}
