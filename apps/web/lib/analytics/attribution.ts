import { db, tables } from "@waka/db";
import { and, eq, gt, inArray, lte } from "drizzle-orm";
import { type AdChannel, CLICK_SECONDS, readClick } from "./ad-click";
import { adChannels } from "./config";

const clicks = { google: "openwaka:google-click", meta: "openwaka:meta-click" };
const payments = "openwaka:posthog-payment";
const cache = tables.chatStateCache;

async function removeExpired() {
  await db.delete(cache).where(and(inArray(cache.keyPrefix, [...Object.values(clicks), payments]), lte(cache.expiresAt, new Date())));
}

/** The payment webhook has no browser session. Bind the opt-in to this new account until the original click expires. */
export async function signupAttribution(userId: string, cookies: Partial<Record<AdChannel, string | null>>, createdAt: Date) {
  const enabled = adChannels();
  const google = enabled.google && readClick("google", cookies.google, createdAt);
  const meta = enabled.meta && readClick("meta", cookies.meta, createdAt);
  // A visitor can consent on two separate landings. Only the latest eligible click travels with the conversion.
  const channel = meta && (!google || meta.click_time > google.click_time) ? "meta" : "google";
  const click = channel === "meta" ? meta : google;
  if (!click) return;
  try {
    await removeExpired();
    await db.insert(cache).values({
      keyPrefix: clicks[channel], cacheKey: userId, value: cookies[channel]!,
      expiresAt: new Date(Date.parse(click.click_time) + CLICK_SECONDS * 1000),
    }).onConflictDoNothing();
  } catch {
    // Signup and its conversion still work if a later purchase cannot be attributed.
    console.warn("Could not save ad attribution");
  }
  return click;
}

export async function paymentAttribution(userId: string, paidAt: Date) {
  const enabled = adChannels();
  if (!enabled.enabled) return;
  try {
    const [row] = await db.select({ prefix: cache.keyPrefix, value: cache.value }).from(cache).where(and(
      inArray(cache.keyPrefix, Object.values(clicks)), eq(cache.cacheKey, userId), gt(cache.expiresAt, new Date()),
    ));
    if (!row) return;
    const channel = row.prefix === clicks.meta ? "meta" : "google";
    if (enabled[channel]) return readClick(channel, row.value, paidAt);
  } catch {
    console.warn("Could not read ad attribution");
  }
}

/** Concurrent Stripe retries must not reach a live destination twice, even before PostHog deduplicates storage. */
export async function claimPaymentEvent(uuid: string) {
  await removeExpired();
  const inserted = await db.insert(cache).values({
    keyPrefix: payments, cacheKey: uuid, value: "1", expiresAt: new Date(Date.now() + CLICK_SECONDS * 1000),
  }).onConflictDoNothing().returning({ key: cache.cacheKey });
  return inserted.length === 1;
}
