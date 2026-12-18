import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { captureDeployClick, DEPLOY_CLICK_EVENT, deployClickProperties, deployRedirect, VERCEL_DEPLOY_URL, WASMER_DEPLOY_URL, type DeployClickProperties } from "./deploy-link";

const env = { POSTHOG_KEY: "phc_test", POSTHOG_HOST: "https://us.i.posthog.com" };

function request(query = "", referer?: string) {
  return new Request(`https://openwaka.com/deploy${query}`, { headers: referer ? { referer } : {} });
}

/** Runs scheduled work only when asked, like Next.js `after`. */
function deferred() {
  const tasks: (() => Promise<void>)[] = [];
  return { schedule: (task: () => Promise<void>) => { tasks.push(task); }, run: () => Promise.all(tasks.map((task) => task())) };
}

function fakeClient(captureImmediate: (message: unknown) => Promise<void>) {
  const sent: unknown[] = [];
  let shutdowns = 0;
  const factory = () => ({
    captureImmediate: async (message: unknown) => { sent.push(message); await captureImmediate(message); },
    shutdown: async () => { shutdowns += 1; },
  });
  return { factory, sent, shutdowns: () => shutdowns };
}

test("redirects to the Vercel clone URL without caching", () => {
  const response = deployRedirect(request("?utm_source=hn"), () => {}, async () => {});
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), VERCEL_DEPLOY_URL);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const target = new URL(VERCEL_DEPLOY_URL);
  assert.equal(target.origin + target.pathname, "https://vercel.com/new/clone");
  assert.equal(target.searchParams.get("repository-url"), "https://github.com/openwaka/openwaka");
  assert.equal(target.searchParams.get("root-directory"), "apps/web");
});

test("redirects to the Wasmer create-app URL without caching and records the provider", async () => {
  const later = deferred();
  const captured: DeployClickProperties[] = [];
  const req = new Request("https://openwaka.com/deploy/wasmer?utm_source=github&utm_medium=readme", {
    headers: { referer: "https://github.com/openwaka/openwaka" },
  });
  const response = deployRedirect(req, later.schedule, async (properties) => { captured.push(properties); }, "wasmer");
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), WASMER_DEPLOY_URL);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const target = new URL(WASMER_DEPLOY_URL);
  assert.equal(target.origin + target.pathname, "https://wasmer.io/apps/create");
  assert.equal(target.searchParams.get("github"), "openwaka/openwaka");
  await later.run();
  assert.deepEqual(captured, [{ utm_source: "github", utm_medium: "readme", referrer_host: "github.com", provider: "wasmer" }]);
});

test("the READMEs' Deploy buttons go through /deploy and /deploy/wasmer", () => {
  for (const file of ["README.md", "README.zh-CN.md", "README.pt-BR.md", "README.de.md"]) {
    const readme = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
    assert.match(readme, /\(https:\/\/openwaka\.com\/deploy\?utm_source=github&utm_medium=readme&utm_campaign=launch[^)]*\)/, file);
    assert.match(readme, /\(https:\/\/openwaka\.com\/deploy\/wasmer\?utm_source=github&utm_medium=readme&utm_campaign=launch[^)]*\)/, file);
    assert.ok(!readme.includes("vercel.com/new/clone"), `${file} links to Vercel directly`);
    assert.ok(!readme.includes("wasmer.io/apps/create"), `${file} links to Wasmer directly`);
  }
});

test("keeps the UTM parameters and the referrer host, nothing else", () => {
  const url = new URL(`https://openwaka.com/deploy?utm_source=%20hn%20&utm_medium=post&utm_campaign=launch&utm_content=${"x".repeat(100)}&utm_term=t&email=a@b.c`);
  assert.deepEqual(deployClickProperties(url, "https://news.ycombinator.com/item?id=1"), {
    utm_source: "hn", utm_medium: "post", utm_campaign: "launch", utm_content: "x".repeat(64), referrer_host: "news.ycombinator.com",
  });
  assert.deepEqual(deployClickProperties(new URL("https://openwaka.com/deploy?utm_source="), "not a url"), {});
});

test("schedules the capture with the request's UTM properties", async () => {
  const later = deferred();
  const captured: DeployClickProperties[] = [];
  deployRedirect(request("?utm_source=x&utm_medium=social&utm_campaign=launch", "https://t.co/abc"), later.schedule, async (properties) => { captured.push(properties); });
  assert.deepEqual(captured, [], "nothing is sent before the response");
  await later.run();
  assert.deepEqual(captured, [{ utm_source: "x", utm_medium: "social", utm_campaign: "launch", referrer_host: "t.co" }]);
});

test("still redirects when scheduling or the capture throws", async () => {
  const thrown = deployRedirect(request(), () => { throw new Error("after unavailable"); });
  assert.equal(thrown.headers.get("location"), VERCEL_DEPLOY_URL);
  const later = deferred();
  const response = deployRedirect(request("?utm_source=hn"), later.schedule, () => captureDeployClick({ utm_source: "hn" }, env, () => { throw new Error("boom"); }));
  assert.equal(response.status, 302);
  const warn = console.warn;
  console.warn = () => {};
  try {
    await later.run();
  } finally {
    console.warn = warn;
  }
});

test("sends one personless event with the UTM properties", async () => {
  const client = fakeClient(async () => {});
  await captureDeployClick({ utm_source: "hn", referrer_host: "news.ycombinator.com" }, env, client.factory);
  assert.deepEqual(client.sent, [{
    event: DEPLOY_CLICK_EVENT,
    properties: { utm_source: "hn", referrer_host: "news.ycombinator.com", product: "waka", source: "web" },
    options: { process_person_profile: false },
  }]);
  assert.equal(client.shutdowns(), 1);
});

test("sends nothing without a server key and host", async () => {
  let created = 0;
  const factory = () => { created += 1; return fakeClient(async () => {}).factory(); };
  await captureDeployClick({ utm_source: "hn" }, {}, factory);
  await captureDeployClick({ utm_source: "hn" }, { POSTHOG_KEY: "phc_test" }, factory);
  await captureDeployClick({ utm_source: "hn" }, { POSTHOG_KEY: " ", POSTHOG_HOST: "https://us.i.posthog.com" }, factory);
  assert.equal(created, 0);
});

test("a failed or hanging capture settles without throwing", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    await captureDeployClick({}, env, fakeClient(async () => { throw new Error("network"); }).factory);
    const started = Date.now();
    await captureDeployClick({}, env, fakeClient(() => new Promise(() => {})).factory, 50);
    assert.ok(Date.now() - started < 1000);
  } finally {
    console.warn = warn;
  }
});
