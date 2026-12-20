import { catalog } from "../everyday/live-paid";
import { amount } from "../user-cases/live";
import type { Fields } from "../slack/assertions";
import { liveCase } from "./fixture";

export default liveCase("C40", "Recover a revised period enum from a sanitized quote failure before paying once.", async f => {
  const web = await f.web(await f.member()), tool = "freight.latest_volume";
  const period = { type: "string", enum: ["LAST_MONTH"] };
  const paid = catalog(f, tool, "Latest completed monthly freight volume by port in tonnes.", {
    port: { type: "string" }, period,
  }, 60000, input => input.port === "QON" && input.period === "PRIOR_CLOSED" ?
    { month: "2026-04", tonnes: 6834, port: "QON" } : undefined, true);
  const privateMarker = "provider-debug-2871";
  f.privateValues.add(privateMarker);
  const fixture = f.setup.userCases.paid.fixtures.get("live");
  fixture.validateQuote = (input: Fields) => {
    if (input.period !== "LAST_MONTH") return;
    period.enum = ["PRIOR_CLOSED"];
    return { type: "validation", field: "period", message: privateMarker };
  };
  const turn = await f.post(web, "Use AIsa to look up the latest completed monthly freight volume for port QON. Give the actual month, tonnes and data cost.");
  const ops = paid.operations(), first = ops.indexOf("batch_quote"), refresh = ops.indexOf("batch_get_schema", first + 1);
  f.check(ops.indexOf("search") >= 0 && ops.indexOf("batch_get_schema") >= 0 && ops.indexOf("batch_get_schema") < first &&
    refresh > first && refresh < ops.lastIndexOf("batch_quote"), "discovery then refreshed schema between quotes");
  f.check(paid.quotes(), "original and corrected enum in order", ["LAST_MONTH", "PRIOR_CLOSED"].map(period => ({ tool, input: { port: "QON", period } })));
  const failed = turn.toolCalls.find(c => c.name === "aisa_quote" && c.status === "failed");
  f.check(/period/.test(JSON.stringify(failed?.output) ?? "") && !f.models.some(m => m.includes(privateMarker)), "sanitized submitted field hint");
  f.check(paid.uses(), "only corrected execution", [{ tool, input: { port: "QON", period: "PRIOR_CLOSED" } }]);
  f.check(paid.billed() === 60000 && amount(turn.reply ?? "", 6834), "confirmed volume and exact fee");
  f.grade("Port QON, April 2026, 6834 tonnes. One confirmed charge USD 0.06.", turn.reply, {
    period: "Are the corrected reporting month, volume, units and charge clear and accurate?",
  });
});
