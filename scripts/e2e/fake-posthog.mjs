import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";

/** A local ingestion endpoint for the real browser and Node SDKs. */
export async function startFakePosthog() {
  const events = [];
  const requests = [];
  const server = createServer(async (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "content-type");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname.endsWith(".js")) {
      return res.writeHead(200, { "content-type": "application/javascript" }).end("/* No optional extensions in the local collector. */");
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let raw = Buffer.concat(chunks);
    try {
      if (raw[0] === 0x1f && raw[1] === 0x8b) raw = gunzipSync(raw);
      if (raw.length && req.method === "POST") {
        let text = raw.toString("utf8");
        if (text.startsWith("data=")) text = Buffer.from(new URLSearchParams(text).get("data"), "base64").toString("utf8");
        const body = JSON.parse(text);
        requests.push({ path: url.pathname, body });
        events.push(...(Array.isArray(body) ? body : body.batch ?? [body]).filter((event) => event.event));
      }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: 1, results: {}, featureFlags: {}, featureFlagPayloads: {}, supportedCompression: [] }));
    } catch (error) {
      console.error(`Fake PostHog could not parse ${url.pathname}: ${error.message}`);
      res.writeHead(400).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    events,
    requests,
    origin,
    env: { WAKA_GOOGLE_ADS_ATTRIBUTION: "1", WAKA_META_ADS_ATTRIBUTION: "1", POSTHOG_KEY: "phc_e2e", POSTHOG_HOST: origin, NEXT_PUBLIC_POSTHOG_KEY: "phc_e2e", NEXT_PUBLIC_POSTHOG_HOST: origin, GOOGLE_SITE_VERIFICATION: "e2e-google-verification" },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
