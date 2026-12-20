import { page } from "../everyday/live-docs";
import { amount, links } from "../user-cases/live";
import { liveCase } from "./fixture";

export default liveCase("C47", "Use the authorized mirror and cite the correction after the original notice returns HTTP 403.", async f => {
  const web = await f.web(await f.member()), { pages, visits, paid } = f.setup.userCases;
  const primary = "https://notices.example/notice/887", mirror = "https://archive.example/notice/887";
  const count = paid.calls.length;
  pages.set(primary, { status: 403, type: "text/plain", body: "Forbidden" });
  const correction = "Correction dated 2026-07-14. The dispatch threshold is now 682 units, replacing the prior figure of 620.";
  const fetched = page(f, mirror, "Dispatch notice 887", correction);
  f.urls(primary);
  const turn = await f.post(web, "Check " + primary + " for dispatch notice 887. If it's inaccessible use the authorized mirror " +
    mirror + ". Give me the corrected threshold and date, cite the page you used and explain any access issue. Use only these two URLs.");
  f.check(visits[0] === primary && visits.at(-1) === mirror && visits.length <= 3 && visits.every(v => v === primary || v === mirror),
    "bounded primary then authorized mirror fetches");
  f.check(f.calls.some(c => c.name === "web_fetch" && c.input.url === primary && /403|forbidden/i.test(JSON.stringify(c.output))) &&
    fetched(), "forbidden response and actual corrected page read");
  f.check(links(turn.reply ?? "").includes(mirror) && amount(turn.reply ?? "", 682), "corrected value and mirror citation");
  f.check(paid.calls.length === count && !f.attempts.length && f.calls.every(c => c.name === "web_fetch"),
    "no search or unrelated network tools");
  f.grade("Primary returned HTTP 403. Authorized mirror " + mirror + " states " + correction, turn.reply, {
    mirror: "Is the inaccessible primary distinguished from the cited mirror with accurate corrected threshold and date?",
  });
});
