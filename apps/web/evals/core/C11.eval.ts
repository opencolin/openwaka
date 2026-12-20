import { api } from "../everyday/fixture";
import { cookieFor } from "../user-cases/fixture";
import { route, seedDoc } from "../user-cases/storage";
import { protocolCase } from "./fixture";

export default protocolCase("C11", "Republished public Docs keep historical downloads on the authenticated app host.", async f => {
  const actor = await f.member(), web = await f.web(actor), foreign = await cookieFor(await f.member());
  const v1 = await seedDoc(f, actor, "Previous", { attachment: "units,4" }), docId = v1.doc.id;
  const share = await api(web, "docs/[docId]", "PATCH", { visibility: "public", confirmPublic: true }, { docId });
  if (!share.ok || !process.env.WAKA_DOCS_PUBLIC_ORIGIN) throw new Error("Missing public Doc");
  const read = (path: string, cookie: string, query = "", publicReader = false) =>
    route("docs/[docId]" + path, { docId, name: "data.csv" }, cookie, { query, publicReader });
  const csv = "/attachments/[name]", old = "?snapshot=" + v1.version.sourceSha256;
  const files = [["/file", "<html><body>Previous</body></html>", "<html><body>Current</body></html>"], [csv, "units,4", "units,9"]];
  for (const [path, original] of files) f.check(await (await read(path, "", old, true)).text(), "public v1 " + path, original);
  const v2 = await seedDoc(f, actor, "Current", { docId, expectedVersion: 1, attachment: "units,9" });
  const current = "?snapshot=" + v2.version.sourceSha256;
  f.check(old !== current && (await (await read("", web.cookie, "?version=1")).json()).organizationId === actor.orgId, "member pins historical metadata");
  f.check(await (await read(csv, web.cookie, old)).text(), "member can resolve old CSV by digest", "units,4");
  for (const [path, original] of files) f.check(await (await read(path, web.cookie, "?version=1")).text(), "member pins " + path, original);
  for (const [label, cookie, shareHost] of [["visitor", "", false], ["outsider", foreign, false], ["public host", web.cookie, true]] as const) {
    const get = (path: string, query = "") => read(path, cookie, query, shareHost);
    const detail = await (await get("")).json();
    f.check(detail.viewerRelation === "visitor" && !detail.organizationId && !detail.organizationName &&
      (await get("", "?version=1")).status === 404, label + " latest metadata only");
    for (const [path, , latest] of files) {
      const now = await get(path, current);
      f.check(now.ok && await now.text() === latest, label + " v2 " + path);
      f.check((await get(path, "?version=1")).status === 404 && (await get(path, old)).status === 404, label + " stale bytes hidden " + path);
    }
  }
});
