import { amount } from "../user-cases/live";
import { reads } from "../user-cases/live-files";
import { sources } from "./files";
import { liveCase } from "./fixture";

export default liveCase("C30", "Resolve a misnamed quarterly workbook and reconcile the visible dispatches only.", async f => {
  const web = await f.web(await f.member()), office = f.setup.userCases.office;
  const snapshot = await sources(f, web.actor, {
    "Fulfilment-export-A.xlsx": Buffer.from(office.old, "base64"),
    "Fulfilment-export-B.xlsx": Buffer.from(office.current, "base64"),
  });
  const turn = await f.post(web, "Find the Fulfillment export.xlsx in /team/workspace for 2026 Q2. The filename may be off. Check workbook title metadata for the quarter. Give me Dispatch units per depot and total, ignoring notes and hidden sheets. Explain the selection and exclusions. Don't edit anything.");
  const answer = turn.reply ?? "", observations = JSON.stringify(turn.toolCalls.map(c => c.output));
  const counts = [157, 249, 388], total = counts.reduce((a, b) => a + b, 0);
  f.check(reads(turn, "Fulfilment-export-B.xlsx") && observations.includes("Fulfillment 2026 Q2"), "current workbook identified by metadata");
  f.check(counts.every(n => amount(answer, n) && observations.includes(String(n))) && amount(answer, total), "three dispatch values and independent sum");
  f.check(![8100, 9242, 713].some(n => amount(answer, n)) && /Dispatch/i.test(observations), "no notes control or older period in result");
  await snapshot();
  f.grade("Workbook B metadata identifies 2026 Q2. Dispatch Hill 157, Lake 249, Valley 388. Total 794. Ignore Notes and hidden Control.", answer, {
    period: "Does the answer ground the right quarter in the metadata and explain the exclusions and totals?",
  });
});
