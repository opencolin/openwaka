import { api } from "../everyday/fixture";
import { id } from "../user-cases/fixture";
import { fund } from "../user-cases/shared";
import { route } from "../user-cases/storage";
import { admin } from "../workflows/fixture";
import { protocolCase, webCharges } from "./fixture";

export default protocolCase("C03", "Spending and revoking a team trial preserve ordinary manual funds across both APIs.", async f => {
  const contracts = await import("../../lib/contracts/platform");
  const actor = await admin(f), web = await f.web(actor), organizationId = actor.orgId;
  await f.sql('UPDATE organization SET "starterCreditsEligible"=false WHERE id=$1', organizationId);
  await fund(f, organizationId, 900000);
  const version = "2026-12-10", grantId = "trial-v1-" + id();
  const headers = { authorization: "Bearer " + process.env.WAKA_PLATFORM_API_TOKEN, "Waka-Version": version, "content-type": "application/json" };
  const read = async (label: string) => {
    const response = await route("platform/organizations/[organizationId]", { organizationId }, "", { query: "?trial=1", headers });
    f.check(response.ok && response.headers.get("Waka-Version") === version, label + " versioned organization");
    return contracts.GetPlatformOrganizationResponseSchema.parse(await response.json());
  };
  const initial = await read("initial"), credits = initial.teamTrial?.offerCredits;
  if (!credits || credits <= 10) throw new Error("No usable trial offer");
  f.check(initial.organization.balanceCredits === 90 && initial.teamTrial?.current === null && credits === 2500, "ordinary balance and quoted trial");
  const path = "platform/credit-grants/[grantId]", expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  const put = await route(path, { grantId }, "", { method: "PUT", headers, body: JSON.stringify({ organizationId, credits, expiresAt }) });
  const { grant, created } = contracts.PutPlatformGrantResponseSchema.parse(await put.json());
  f.check(put.status === 201 && put.headers.get("Waka-Version") === version && created && grant.id === grantId &&
    grant.source === "manual" && grant.credits === credits && grant.expiresAt === expiresAt, "quoted manual trial granted");
  const { charge, costs } = await webCharges(web);
  await charge(id(), 80000);
  f.check(await costs(), "raw trial usage cost", [80000]);
  const remaining = credits - 10, micros = String(remaining * 10000);
  const used = await read("partial");
  f.check(used.teamTrial?.current?.id === grantId && used.teamTrial.current.remainingCredits === remaining &&
    used.teamTrial.offerCredits === null && used.organization.balanceCredits === remaining + 90, "platform spends trial first");
  const consoleReport = async () => (await api(web, "billing")).json();
  const partial = await consoleReport();
  f.check(partial.breakdown.trialMicros === micros && partial.breakdown.freeMicros === "900000" &&
    partial.balanceMicros === String((remaining + 90) * 10000), "console separates manual and trial funds");
  const post = await route(path + "/revoke", { grantId }, "", { method: "POST", headers, body: "{}" });
  const revoked = contracts.RevokePlatformGrantResponseSchema.parse(await post.json());
  f.check(post.ok && post.headers.get("Waka-Version") === version && revoked.revoked && revoked.revokedMicros === micros &&
    revoked.revokedCredits === remaining, "only unspent trial revoked");
  const after = await read("revoked"), billing = await consoleReport();
  f.check(after.organization.balanceCredits === 90 && after.teamTrial?.current === null && after.teamTrial.offerCredits === credits,
    "platform restores offer and ordinary balance");
  f.check(!billing.teamTrial && !("trialMicros" in billing.breakdown) && billing.balanceMicros === "900000" &&
    billing.breakdown.freeMicros === "900000", "console keeps only ordinary funds");
});
