import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { matchesLanguage } from "../language/checks";

export default defineEval<typeof config>({
  description: "Preserve both launch risks across a language switch and fresh speakers.",
  tags: ["slack-live"],
  timeoutMs: 300_000,
  async test(t) {
    await fixture(t, "live", async f => {
      const channel = f.rooms.room;
      const facts = "Atlas has a 17-day delay and Beacon costs 23% more than planned. Available skills: Release Checklist, Cost Review.";
      const turns: (string | null)[] = [];
      let thread: string | undefined;
      for (const [actor, language, prompt] of [
        ["alice", "en", facts + " Explain both risks in two short sentences, preserving the names and numbers."],
        ["alice", "zh", "请改用中文，用两句话概括上面的两项风险，保留项目名称和数字。"],
        ["bob", "pt-BR", "Quais são os dois riscos? Responda em português do Brasil em duas frases, com nomes e números."],
        ["carol", "de", "Welche beiden Risiken bestehen? Bitte auf Deutsch in zwei Sätzen mit Namen und Zahlen antworten."],
      ] as const) {
        const result = await f.turn(prompt, { actor, channel, thread });
        thread ??= result.root;
        const reply = result.reply;
        f.check(/Atlas/i.test(reply) && /Beacon/i.test(reply) && /\b17/.test(reply) && /23\s*%/.test(reply), language + " names and quantities");
        const languageMatch = language === "de" ? (reply.match(/\b(?:der|die|das|und|ist|sind|um|zu|als|sich|mit|mehr|tage|kosten|verzögert|geplant)\b/giu) ?? []).length >= 2 : matchesLanguage(reply, language);
        // The weekday-oriented marker list can be inconclusive even across
        // two sentences about launch risks. Judge those replies independently.
        if (!languageMatch) {
          const model = process.env.WAKA_SLACK_JUDGE || "typesafe-ai/jev";
          t.log(JSON.stringify({ judge: model, language }));
          t.judge({ state: { reply, language }, questions: { language: { type: "boolean",
            instructions: "Is the prose written in the specified language? Ignore proper names.",
            criteria: { true: "Requested language", false: "Another language" } } } }, { model }).language.gate(0.9);
        } else f.check(languageMatch, language + " prose markers");
        turns.push(result.call.active.userId === f.users[actor] ? result.observed.sessionId : null);
      }
      f.check(turns.every(id => id && id === turns[0]), "all speakers take their own turn in one thread session");
    });
  },
});
