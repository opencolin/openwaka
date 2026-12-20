import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { nodes, record } from "../slack/assertions";
import { amount, opened, preview } from "../user-cases/live";
import { liveCase } from "./fixture";

export default liveCase("C38", "Choose a neutral comparison basis and rank campaigns by the selected denominator.", async f => {
  const web = await f.web(await f.member());
  const first = await f.post(web, "Compare conversion rates. Alder had 100 visits, 50 trials, 10 sales. Bay had 200 visits, 25 trials, 10 sales. Coral had 150 visits, 50 trials, 20 sales. Ask me to choose visits or trials as denominator first. Then give a ranked Markdown table of campaign, denominator count, sales and conversion percent, plus a recommendation covering ties.");
  const options = opened(first)?.request.options?.map(o => o.label) ?? [];
  const trials = options.find(o => /trial/i.test(o) && !/visit/i.test(o));
  f.check(options.length >= 2 && options.length <= 3 && new Set(options).size === options.length && !!trials &&
    options.some(o => /visit/i.test(o)) && !/recommend/i.test(preview(first)), "unique neutral denominator choices");
  const answer = trials ?? "Use trials as denominator";
  const next = await f.post(web, answer);
  f.check(f.calls.filter(c => c.name === "ask_question").length === 1 && next.toolCalls.some(c => c.name === "ask_question" &&
    record(c.output).answer === answer), "one native question bound to selected option");
  const tables = nodes(unified().use(remarkParse).use(remarkGfm).parse(next.reply ?? "")).filter(n => n.type === "table");
  const rows = nodes(tables).filter(n => n.type === "tableRow").map(r => nodes(r).filter(n => n.type === "tableCell")
    .map(c => nodes(c).map(n => n.value).filter(Boolean).join("")));
  f.check(tables.length === 1 && rows.length === 4 && rows.every(r => r.length >= 4 && r.length <= 6), "one ranked four to six column table");
  const values = [["Bay", 25, 10, 40], ["Coral", 50, 20, 40], ["Alder", 50, 10, 20]] as const;
  f.check(values.every(([name, trials, sales, rate]) => rows.slice(1).some(r => r.join(" ").includes(name) &&
    [trials, sales, rate].every(n => r.some(cell => amount(cell, n))))) && rows.at(-1)?.join(" ").includes("Alder"),
    "trial counts sales and rates ranked with tie");
  f.grade("Selected sales per trial. Bay and Coral tie at 40%, Alder 20%. Sales per visit would have a different ranking.",
    [preview(first), answer, next.reply], { basis: "Is the chosen denominator clear and the recommendation correct in percentage units, recognizing the tie?" });
});
