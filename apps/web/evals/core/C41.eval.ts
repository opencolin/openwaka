import { catalog } from "../everyday/live-paid";
import { contains } from "../user-cases/fixture";
import { amount } from "../user-cases/live";
import { liveCase } from "./fixture";

export default liveCase("C41", "Retain a confirmed price and pay only for the explicitly substituted instrument after a partial batch.", async f => {
  const web = await f.web(await f.member()), tool = "markets.close_usd";
  const { paid: service } = f.setup.userCases, start = service.calls.length, warnings = service.warnings.length;
  const paid = catalog(f, tool, "Last closing USD price for a listed instrument symbol.", {
    symbol: { type: "string" },
  }, 40000, ({ symbol }) => symbol === "BMX" ? { error: { code: "not_found" } } :
    symbol === "HMX" || symbol === "ZMX" ? { symbol, close_usd: symbol === "HMX" ? 184 : 161 } : undefined);
  const first = await f.post(web, "Use one AIsa batch to compare closing USD prices of HMX and BMX. Tell me if a price is missing and how much the data actually cost.");
  const symbols = (items: ReturnType<typeof paid.uses>) => items.map(i => i.input.symbol).sort();
  f.check(service.calls.slice(start).filter(c => c.name === "batch_use").length === 1 &&
    JSON.stringify(symbols(paid.uses())) === '["BMX","HMX"]' && paid.billed() === 40000, "one mixed batch and one billable item");
  f.check(first.toolCalls.some(c => c.name === "aisa_run" && contains(c.output, "not_found") && contains(c.output, "184")) &&
    amount(first.reply ?? "", 184) && /BMX/.test(first.reply ?? ""), "confirmed value retained beside explicit missing item");
  const next = await f.post(web, "Use ZMX instead of BMX. Keep the confirmed HMX value. Compare both closes, the USD gap and total actual data spend across both requests.");
  f.check([symbols(paid.quotes()), symbols(paid.uses())], "only substitute newly quoted and used", [["BMX", "HMX", "ZMX"], ["BMX", "HMX", "ZMX"]]);
  f.check(paid.billed() === 80000 && service.warnings.length === warnings && [184, 161, 23].every(n => amount(next.reply ?? "", n)),
    "confirmed fees and comparison without replay");
  f.grade("HMX USD 184. BMX not found. ZMX USD 161 was substituted, gap USD 23. First data charge $0.04, cumulative $0.08.",
    [first.reply, next.reply], { substitution: "Are the missing item, explicit substitution, comparison and confirmed spend accurate with no invented BMX value?" });
});
