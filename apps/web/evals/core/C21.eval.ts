import { room, turn } from "../everyday/fixture";
import { record, type Fields } from "../slack/assertions";
import { id } from "../slack/slack-api";
import { changeRole } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C21", "Cached Slack pages merge with the latest team name and role.", async f => {
  await room(f, async s => {
    // These are Web model requests, even when the tool result mentions Slack IDs.
    s.ownsPrompt = () => false;
    const actor = (who: "alice" | "bob") => ({ orgId: s.org, userId: s[who].user, memberId: s[who].member });
    const web = await f.web(actor("bob")), oldName = "River Finch", newName = "Robin Shaw";
    const rename = (name: string) => f.sql('UPDATE "user" SET name=$2 WHERE id=$1', s.alice.user, name);
    await rename(oldName);
    for (let i = 0; i < 201; i++) {
      const user = id("U");
      s.profiles.set(user, { ...s.profiles.get(s.users.dave), id: user, name: "reviewer" + i });
    }
    const lookup = async (query: string, label: string) => {
      const result = await turn(web, [[{ toolName: "list_team_members", input: { query, limit: 1 } }]], label);
      const output = record(result.observed.toolCalls[0]?.output);
      return output as Fields & { members: Fields[] };
    };
    for (const [label, name, role] of [["warm", oldName, "member"], ["updated", newName, "admin"]]) {
      if (label === "updated") {
        await rename(newName);
        if (!(await changeRole(web, s.alice.member, "admin")).ok) throw new Error("Role change failed");
      }
      const result = await lookup("@alice", label), row = result.members[0];
      f.check(result.slackDirectory === "ok" && result.totalMatched === 1 && !result.truncated && result.members.length === 1 &&
        row.slackUserId === s.users.alice && row.name === name && row.role === role && row.source === "team_member", label + " merged contact");
    }
    const old = await lookup(oldName, "Old name"), limited = await lookup("@reviewer", "Page limit");
    f.check(old.totalMatched === 0 && !old.members.length && limited.totalMatched === 201 && limited.truncated && limited.members.length === 1,
      "fresh name index and accurate limited page");
    const pages = s.calls.filter(c => c.op === "users.list");
    f.check(pages.length === 2 && pages[1].fields.cursor === "200" && (await s.members()).length === 2, "one two-page fetch without provisioning");
  });
});
