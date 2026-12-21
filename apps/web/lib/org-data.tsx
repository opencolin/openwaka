"use client";

import * as React from "react";
import useSWR, { SWRConfig, useSWRConfig, type SWRConfiguration } from "swr";

import {
  fetchOrgBilling,
  fetchOrgBillingBalance,
  fetchOrgBillingUsage,
  fetchOrgReminder,
  reminderDetailUrl,
  fetchOrgSetup,
  fetchOrgSkill,
  fetchOrgSkills,
} from "@/lib/api/real-client";
import type { UsageRange } from "@/lib/billing-model";
import { fetchMembers, type MembersData } from "@/lib/members-data";

/**
 * Client-side SWR cache for workbench pages. Show the last data immediately while refreshing it in the background.
 * OrgDataScope clears the cache when the account or team changes. Signing out unmounts the shell and discards it.
 * Keys also include orgId.
 * Each resource has a key (usually the API URL) and a load function that returns the body on 200 and throws
 * LoadError otherwise.
 * Hover prefetch and page mount share the same in-flight request (see shared).
 */

export class LoadError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** Reason for the sync error banner: API error code, HTTP status or the original network error text. */
export function loadErrorText(error: Error): string {
  if (error instanceof LoadError) return error.code;
  return error.message || "request_failed";
}

export type OrgResource<T = Record<string, unknown>> = { key: string; load: () => Promise<T> };

type JsonResponse = { status: number; body: Record<string, unknown> | null };

function api(key: string, read: () => Promise<JsonResponse>): OrgResource {
  return {
    key,
    load: async () => {
      const res = await read();
      const body = res.body && typeof res.body === "object" ? res.body : {};
      if (res.status !== 200) throw new LoadError(res.status, typeof body.error === "string" ? body.error : `HTTP ${res.status}`);
      return body;
    },
  };
}

const base = (orgId: string) => `/api/orgs/${orgId}`;

/** Read endpoints for each page, keyed by their API URLs. */
export const orgResources = {
  billing: (orgId: string) => api(`${base(orgId)}/billing`, () => fetchOrgBilling(orgId)),
  billingUsage: (orgId: string, range: UsageRange, admin: boolean) =>
    api(`${base(orgId)}/billing/usage?range=${range}#${admin ? "team" : "self"}`, () => fetchOrgBillingUsage(orgId, range)),
  /** The account menu's balance. */
  billingBalance: (orgId: string) => api(`${base(orgId)}/billing?view=balance`, () => fetchOrgBillingBalance(orgId)),
  /** The member's setup progress, for the sidebar's setup card. */
  setup: (orgId: string) => api(`${base(orgId)}/setup`, () => fetchOrgSetup(orgId)),
  reminder: (orgId: string, reminderId: string, runId?: string | null) => api(reminderDetailUrl(orgId, reminderId, runId), () => fetchOrgReminder(orgId, reminderId, runId)),
  skills: (orgId: string) => api(`${base(orgId)}/skills`, () => fetchOrgSkills(orgId)),
  skill: (orgId: string, name: string) => api(`${base(orgId)}/skills/${encodeURIComponent(name)}`, () => fetchOrgSkill(orgId, name)),
};

/** Members combines multiple Better Auth calls under its own key. Include the role because admins also fetch pending invitations. */
export function membersResource(orgId: string, isAdmin: boolean): OrgResource<MembersData> {
  return { key: `${base(orgId)}/members#${isAdmin ? "admin" : "member"}`, load: () => fetchMembers(orgId, isAdmin) };
}

type Loader = () => Promise<unknown>;

/**
 * Reuse in-flight requests for the same key across hover prefetch, page mounts and concurrent components.
 * Only a hover prefetch result can be reused after completion, once by a mounting page within ten seconds. Discard
 * other completed results.
 */
const PREFETCH_REUSE_MS = 10_000;
type Shared = { promise: Promise<unknown>; at: number; prefetch: boolean; done: boolean };
const inflight = new Map<string, Shared>();

/**
 * Increment on cache invalidation. A hover prefetch records this value at start and skips the cache write if the
 * value has changed.
 * This keeps stale responses from restoring old data, such as a deleted skill. Invalidating any key discards the
 * write; the page can refetch on mount.
 */
let invalidations = 0;
const bumpInvalidations = () => {
  invalidations += 1;
};

function shared(key: string, load: Loader, prefetch = false): Promise<unknown> {
  const hit = inflight.get(key);
  if (hit && (!hit.done || (hit.prefetch && Date.now() - hit.at < PREFETCH_REUSE_MS))) {
    // The page consumed the prefetched result. Later reads start a fresh request.
    if (!prefetch && hit.prefetch) inflight.delete(key);
    return hit.promise;
  }
  const entry: Shared = { promise: load(), at: Date.now(), prefetch, done: false };
  inflight.set(key, entry);
  entry.promise.then(
    () => {
      entry.done = true;
      if (!entry.prefetch && inflight.get(key) === entry) inflight.delete(key);
    },
    () => {
      if (inflight.get(key) === entry) inflight.delete(key);
    },
  );
  return entry.promise;
}

/** Serve cached data immediately and refresh in the background. Call reload after writes. */
export function useOrgResource<T>(resource: OrgResource<T> | null, options?: SWRConfiguration<T, Error>) {
  const key = resource?.key ?? null;
  // SWR calls the latest render's fetcher, so it can capture resource directly.
  const swr = useSWR<T, Error>(key, (k: string) => shared(k, resource!.load) as Promise<T>, options);
  const { mutate } = swr;
  const reload = React.useCallback(() => {
    if (key) inflight.delete(key);
    bumpInvalidations();
    return mutate();
  }, [key, mutate]);
  return { data: swr.data, error: swr.error, reload };
}

/** Refetch only the exact key. */
function useRefreshOrgKey() {
  const { mutate } = useSWRConfig();
  return React.useCallback(
    (key: string) => {
      inflight.delete(key);
      bumpInvalidations();
      return mutate(key);
    },
    [mutate],
  );
}

/**
 * After a skill was saved or imported: reloads the skills list and, with `name`, that skill's page. Only those two keys are
 * refreshed, not the pages of the other skills. Call it as `invalidateSkills(orgId, name)`.
 */
export function useInvalidateSkills() {
  const refresh = useRefreshOrgKey();
  return React.useCallback(
    (orgId: string, name?: string) =>
      Promise.all([refresh(orgResources.skills(orgId).key), ...(name ? [refresh(orgResources.skill(orgId, name).key)] : [])]),
    [refresh],
  );
}

/** Skip prefetching recently fetched keys. Mounting the page already triggers a background refresh. */
const PREFETCH_FRESH_MS = 30_000;
const lastPrefetch = new Map<string, number>();

/**
 * Warm the page data on hover, focus or press. Link prefetch handles the route itself (see useWarmLink in
 * workbench-state.tsx).
 * The page reuses this request on mount.
 */
export function useWarmRoute(orgId: string | null, role: string | null) {
  const { mutate } = useSWRConfig();
  return React.useCallback(
    (href: string) => {
      for (const resource of orgResourcesForHref(href, orgId, role)) {
        const at = lastPrefetch.get(resource.key);
        if (at && Date.now() - at < PREFETCH_FRESH_MS) continue;
        lastPrefetch.set(resource.key, Date.now());
        const startedAt = invalidations;
        void shared(resource.key, resource.load, true).then(
          (data) => {
            if (invalidations === startedAt) void mutate(resource.key, data, { revalidate: false });
            else lastPrefetch.delete(resource.key);
          },
          () => lastPrefetch.delete(resource.key),
        );
      }
    },
    [mutate, orgId, role],
  );
}

/** Hover, keyboard focus and a touch press all signal navigation intent. */
export function warmHandlers(warm: (href: string) => void, href: string) {
  const run = () => warm(href);
  return { onMouseEnter: run, onFocus: run, onTouchStart: run };
}

/** Map the link's href to the page data to fetch on hover. */
function orgResourcesForHref(href: string, orgId: string | null, role: string | null): OrgResource<unknown>[] {
  if (!orgId) return [];
  const path = href.split(/[?#]/)[0];
  if (path === "/members") return [membersResource(orgId, role === "admin")];
  if (path === "/skills") return [orgResources.skills(orgId)];
  const detail = path.match(/^\/(reminders|skills)\/([^/]+)$/);
  if (detail) {
    const id = decodeURIComponent(detail[2]);
    if (detail[1] === "reminders") return [orgResources.reminder(orgId, id)];
    return [orgResources.skill(orgId, id)];
  }
  return [];
}

/**
 * Wrap the workbench shell (sidebar and page). The account:team scope clears the cache when either changes.
 * Signing out to /login unmounts the shell, so the next mount starts with an empty cache.
 */
export function OrgDataScope({ scope, children }: { scope: string; children: React.ReactNode }) {
  const [cache] = React.useState(() => {
    inflight.clear();
    bumpInvalidations();
    lastPrefetch.clear();
    return new Map();
  });
  const [current, setCurrent] = React.useState(scope);
  if (current !== scope) {
    cache.clear();
    inflight.clear();
    bumpInvalidations();
    lastPrefetch.clear();
    setCurrent(scope);
  }
  const value = React.useMemo<SWRConfiguration>(
    () => ({
      provider: () => cache,
      // Show the sync failure banner with manual retry. Skip automatic retries and refetch on window focus.
      shouldRetryOnError: false,
      revalidateOnFocus: false,
    }),
    [cache],
  );
  return <SWRConfig value={value}>{children}</SWRConfig>;
}
