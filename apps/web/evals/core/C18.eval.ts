import { id } from "../user-cases/fixture";
import { route } from "../user-cases/storage";
import { admin } from "../workflows/fixture";
import { auth, invite } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C18", "Page language controls codes while both invitation paths prefer the inviter's saved locale.", async f => {
  const inbox = f.setup.userCases.email;
  for (const [label, otpMarker, inviteMarker] of [
    ["conflicting", "是你的 Waka 验证码", "hat Sie zu Eval Team auf Waka eingeladen"],
    ["weighted", "é seu código de acesso à Waka", "convidou você para Eval Team na Waka"],
    ["fallback", "is your Waka sign-in code", "invited you to join Eval Team on Waka"],
  ]) {
    const actor = await admin(f), conflicting = label === "conflicting";
    await f.sql('UPDATE "user" SET locale=$2 WHERE id=$1', actor.userId, conflicting ? "de" : null);
    const web = await f.web(actor), cookie = web.cookie.split(";")[0] + (conflicting ? "; waka_locale=zh" : "");
    const headers = { cookie, "accept-language": label === "fallback" ? "ja" : "en;q=0.3,pt-BR;q=0.9" };
    for (const path of ["code", "direct", "batch"]) {
      const email = id() + "@example.test", cursor = inbox.cursor();
      const response = await (path === "code" ? auth(cookie, "email-otp/send-verification-otp", { email, type: "sign-in" }, headers)
        : path === "direct" ? invite(web, email, headers) : route("orgs/[orgId]/invitations/batch", { orgId: actor.orgId }, cookie, {
          method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ role: "member", emails: [email] }),
        }));
      const messages = inbox.messages.slice(cursor).filter(m => m.to === email);
      f.check(response.ok && messages.length === 1 && messages[0].subject.endsWith(path === "code" ? otpMarker : inviteMarker),
        label + " " + path + " subject");
    }
  }
});
