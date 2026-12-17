import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./check-deploy-env.mjs", import.meta.url));
const db = "postgresql://u:p@localhost:5432/waka";

test("local mode only needs the database URL and hides its value", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "waka-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  const missing = spawnSync(process.execPath, [script, "--file", file], { encoding: "utf8", env: {} });
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /required missing: DATABASE_URL\b/);

  writeFileSync(file, `DATABASE_URL=${db}\nWAKA_DOCS_PUBLIC_ORIGIN=https://share.test\nNEXT_PUBLIC_WAKA_DOCS_PUBLIC_ORIGIN=https://share.test\n`);
  const valid = spawnSync(process.execPath, [script, "--file", file], { encoding: "utf8", env: {} });
  assert.equal(valid.status, 0);
  assert.match(valid.stdout, /required present \(1\/1\)/);
  assert.match(valid.stdout, /optional set: WAKA_DOCS_PUBLIC_ORIGIN, NEXT_PUBLIC_WAKA_DOCS_PUBLIC_ORIGIN/);
  assert.doesNotMatch(valid.stdout, /postgresql:\/\/|share\.test/);
});

test("Vercel mode accepts a WAKA or legacy workspace connection alongside Neon", () => {
  for (const prefix of ["WAKA_", ""]) {
    const env = { DATABASE_URL: db, DATABASE_URL_UNPOOLED: db, VERCEL: "1", AWS_REGION: "neon-region",
      [prefix + "S3_BUCKET_NAME"]: "workspace", [prefix + "AWS_REGION"]: "eu-west-1", [prefix + "AWS_ROLE_ARN"]: "test-role" };
    const result = spawnSync(process.execPath, [script], { encoding: "utf8", env });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /required present \(5\/5\)/);
    assert.doesNotMatch(result.stdout, /postgresql:\/\/|test-role/);
  }
});

test("Vercel mode reports the missing workspace connection when only Neon is installed", () => {
  const env = { DATABASE_URL: db, DATABASE_URL_UNPOOLED: db, AWS_REGION: "us-east-1", AWS_ACCESS_KEY_ID: "neon-key",
    AWS_SECRET_ACCESS_KEY: "neon-secret", AWS_ENDPOINT_URL_S3: "https://storage.example.test" };
  const result = spawnSync(process.execPath, [script, "--vercel"], { encoding: "utf8", env });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /required missing: WAKA_S3_BUCKET_NAME, WAKA_AWS_REGION, WAKA_AWS_ROLE_ARN/);
  assert.match(result.stdout, /hint: AWS_REGION is already set \(for example by Neon\); connect Amazon S3 with Connection Name WAKA to avoid variable name conflicts\./);
  assert.match(result.stdout, /set Connection Name to WAKA -> Redeploy/);
  assert.doesNotMatch(result.stdout, /neon-secret/);
});

test("Vercel mode requires the direct Neon URL for migrations", () => {
  const result = spawnSync(process.execPath, [script, "--vercel"], { encoding: "utf8", env: { DATABASE_URL: db } });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /required missing: DATABASE_URL_UNPOOLED/);
});

test("the Stripe env example documents the billing opt-in and leaves it disabled", () => {
  const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  assert.match(example, /^# Set WAKA_BILLING=1 to enable billing\..*\n# WAKA_BILLING=1\nSTRIPE_SECRET_KEY=\nSTRIPE_WEBHOOK_SECRET=/m);
  assert.doesNotMatch(example, /^WAKA_BILLING=1$/m);
});

test("both Deploy Buttons go through /deploy, whose clone URL provisions Neon and S3 without requesting environment variables", () => {
  for (const file of ["README.md", "README.zh-CN.md", "README.pt-BR.md", "README.de.md"]) {
    const readme = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(readme, /\]\(https:\/\/openwaka\.com\/deploy\?utm_source=github[^)]*\)/, `missing Deploy Button in ${file}`);
  }
  const source = readFileSync(new URL("../apps/web/lib/deploy-link.ts", import.meta.url), "utf8");
  const match = source.match(/VERCEL_DEPLOY_URL =\s*"(https:\/\/vercel\.com\/new\/clone\?[^"]+)"/);
  assert.ok(match, "missing VERCEL_DEPLOY_URL in apps/web/lib/deploy-link.ts");
  const { searchParams } = new URL(match[1]);
  assert.equal(searchParams.has("env"), false);
  assert.equal(searchParams.get("repository-url"), "https://github.com/openwaka/openwaka");
  assert.equal(searchParams.get("root-directory"), "apps/web");
  assert.deepEqual(JSON.parse(searchParams.get("stores")), [
    { type: "integration", integrationSlug: "neon", productSlug: "neon", protocol: "storage" },
    { type: "integration", integrationSlug: "aws", productSlug: "aws-s3", protocol: "storage", envVarPrefix: "WAKA" },
  ]);
});
