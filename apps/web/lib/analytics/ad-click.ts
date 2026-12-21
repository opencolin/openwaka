export const CLICK_COOKIES = { google: "waka_google_click", meta: "waka_meta_click" } as const;
export const CLICK_PATH = "/api/auth";
export const CLICK_SECONDS = 90 * 86_400;
const GOOGLE_KEYS = ["gclid", "gbraid", "wbraid"] as const;
export type AdChannel = keyof typeof CLICK_COOKIES;
type Click = { key: typeof GOOGLE_KEYS[number] | "fbclid"; id: string };

function validId(key: string, id: string) {
  return (key !== "fbclid" || id.length <= 400) && /^[A-Za-z0-9_-]{1,512}$/.test(id);
}

/** Preserve Google's precedence on mixed URLs. Never fall through from a malformed Google click to Meta. */
export function landingClick(params: URLSearchParams): Click | undefined {
  for (const key of GOOGLE_KEYS) {
    const ids = params.getAll(key);
    if (ids.length === 1 && validId(key, ids[0])) return { key, id: ids[0] };
  }
  if (GOOGLE_KEYS.some(key => params.has(key)) || params.has("via") || params.has("dub_id")) return;
  const ids = params.getAll("fbclid");
  if (ids.length === 1 && validId("fbclid", ids[0])) return { key: "fbclid", id: ids[0] };
}

export function consentedClick(click: Click, landedAt: number) {
  return `${Math.floor(landedAt)}.${click.key}.${click.id}`;
}

/** Revalidate browser input both on sign-up and when reading the short-lived attribution. */
export function readClick(channel: AdChannel, raw: string | null | undefined, at: Date): Record<string, string> | undefined {
  if (!raw || raw.length > 550) return;
  const parts = raw.split(".");
  const [time, key, id] = parts;
  if (parts.length !== 3 || !/^\d{13}$/.test(time) || !validId(key, id)) return;
  if (channel === "meta" ? key !== "fbclid" : !GOOGLE_KEYS.some(k => k === key)) return;
  const age = at.getTime() - Number(time);
  if (age < 0 || age >= CLICK_SECONDS * 1000) return;
  const click_time = new Date(Number(time)).toISOString();
  return channel === "meta" ? { fbc: `fb.1.${time}.${id}`, click_time } : { [key]: id, click_time };
}
