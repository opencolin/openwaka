import { id } from "../user-cases/fixture";
import { auth } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C17", "Only a fresh sibling session can redeem an outstanding change-email code.", async f => {
  const actor = await f.member(), user = actor.userId, placeholder = id() + "@whatsapp.invalid", newEmail = id() + "@example.test";
  await f.sql(`UPDATE "user" SET email=$2,"emailVerified"=false WHERE id=$1`, user, placeholder);
  const old = await f.web(actor);
  const [{ session }] = await f.sql('SELECT id AS session FROM session WHERE "userId"=$1', user);
  const fresh = await f.web(actor), inbox = f.setup.userCases.email, cursor = inbox.cursor();
  const request = await auth(old.cookie, "email-otp/request-email-change", { newEmail });
  const otp = inbox.messages.slice(cursor).find(m => m.to === newEmail)?.subject.match(/^([0-9]{6}) /)?.[1];
  if (!request.ok || !otp) throw new Error("Missing change-email code");
  await f.sql(`UPDATE session SET "createdAt"=now()-interval '16 minutes' WHERE id=$1`, session);
  const redeem = (cookie: string) => auth(cookie, "email-otp/change-email", { newEmail, otp });
  const identity = async () => (await f.sql('SELECT email,"emailVerified" FROM "user" WHERE id=$1', user))[0];
  const denied = await redeem(old.cookie);
  f.check(denied.status === 403 && (await denied.json()).code === "FRESH_SESSION_REQUIRED", "freshness checked on redemption");
  const before = await identity();
  f.check(before.email === placeholder && !before.emailVerified, "stale session leaves identity unchanged");
  const accepted = await redeem(fresh.cookie), after = await identity();
  f.check(accepted.ok && after.email === newEmail && after.emailVerified, "fresh sibling redeems preserved code");
  const replay = await redeem(fresh.cookie);
  f.check(replay.status === 403 && (await replay.json()).code === "EMAIL_CHANGE_NOT_ALLOWED", "verified account rejects replay");
});
