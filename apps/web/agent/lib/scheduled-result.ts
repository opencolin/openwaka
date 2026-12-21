import { boundRow, db, readParts, scheduledTriggerOf, tables, type MessagePart, type ScheduledTaskOutcome, whereSql } from "@waka/db";
import { sql } from "drizzle-orm";
import { emailLocale } from "../../lib/locale";

const failureCopy = {
  en: {
    turnLimit: (title: string) => `“${title}” reached the usage limit for this run. Split the task into smaller steps or ask an admin to raise the limit.`,
    credits: (title: string) => `“${title}” couldn’t run because your team is out of credits. Ask an admin to add credits.`,
    lowBalanceBusy: (title: string) => `“${title}” couldn’t run because your team’s credit balance is low and another request was already running. Retry later or add credits.`,
    other: (title: string) => `“${title}” hit an error and couldn’t finish. Try again or check the task.`,
    delivery: (title: string) => `Waka couldn’t deliver the result of “${title}”. Try again or check the task.`,
  },
  zh: {
    turnLimit: (title: string) => `「${title}」已达到本次运行的用量上限。请将任务拆成几个小步骤，或联系管理员提高上限。`,
    credits: (title: string) => `「${title}」未能运行，因为团队积分已用完。请联系管理员充值。`,
    lowBalanceBusy: (title: string) => `「${title}」未能运行，因为团队余额较低且当时已有其他请求正在运行。请稍后重试或补充积分。`,
    other: (title: string) => `「${title}」运行时出错，未能完成。请重试或查看任务。`,
    delivery: (title: string) => `Waka 未能发送「${title}」的结果。请重试或查看任务。`,
  },
  "pt-BR": {
    turnLimit: (title: string) => `A tarefa “${title}” atingiu o limite de uso desta execução. Divida a tarefa em etapas menores ou peça a um administrador para aumentar o limite.`,
    credits: (title: string) => `A tarefa “${title}” não pôde ser executada porque sua equipe está sem créditos. Peça a um administrador para adicionar créditos.`,
    lowBalanceBusy: (title: string) => `A tarefa “${title}” não pôde ser executada porque o saldo de créditos da sua equipe está baixo e outro pedido já estava em andamento. Tente novamente mais tarde ou adicione créditos.`,
    other: (title: string) => `A tarefa “${title}” encontrou um erro e não pôde ser concluída. Tente novamente ou verifique a tarefa.`,
    delivery: (title: string) => `A Waka não conseguiu enviar o resultado da tarefa “${title}”. Tente novamente ou verifique a tarefa.`,
  },
  de: {
    turnLimit: (title: string) => `„${title}“ hat das Nutzungslimit für diesen Durchlauf erreicht. Teilen Sie die Aufgabe in kleinere Schritte auf oder bitten Sie einen Admin, das Limit zu erhöhen.`,
    credits: (title: string) => `„${title}“ konnte nicht ausgeführt werden, weil dem Team das Guthaben ausgegangen ist. Bitten Sie einen Admin, Guthaben aufzuladen.`,
    lowBalanceBusy: (title: string) => `„${title}“ konnte nicht ausgeführt werden, weil das Guthaben des Teams niedrig ist und bereits eine andere Anfrage lief. Versuchen Sie es später erneut oder laden Sie Guthaben auf.`,
    other: (title: string) => `„${title}“ ist auf einen Fehler gestoßen und konnte nicht abgeschlossen werden. Versuchen Sie es erneut oder prüfen Sie die Aufgabe.`,
    delivery: (title: string) => `Waka konnte das Ergebnis von „${title}“ nicht zustellen. Versuchen Sie es erneut oder prüfen Sie die Aufgabe.`,
  },
};

/**
 * Store the assessment on the trigger, separate from delivery receipts on the assistant segment.
 * Settlement fills an unassessed run; only an explicit new assessment can replace a reported gap.
 * jsonb_set also preserves an audience snapshot concurrently written by memory recall.
 */
export async function recordScheduledOutcome(segmentId: string, assessment?: ScheduledTaskOutcome) {
  await db.execute(sql`
    UPDATE message AS trigger SET parts = jsonb_set(trigger.parts, '{0,data,taskOutcome}', to_jsonb(${assessment ?? "completed"}::text))
    FROM message AS segment
    WHERE segment.id = ${segmentId} AND segment.role = 'assistant' AND trigger.id = segment."turnId"
      AND trigger.role = 'user' AND trigger.parts->0->>'type' = 'data-scheduled-trigger'
      AND (trigger.parts->0->'data'->>'executionMode') IS DISTINCT FROM 'memory'
      AND ${assessment ? sql`segment.status = 'unknown'` : sql`NOT ((trigger.parts->0->'data') ? 'taskOutcome')`}
  `);
}

export type DeliveredFile = { callId: string; filename: string };

export function scheduledDeliveryParts(id: string, text: string, files: readonly DeliveredFile[]): MessagePart[] {
  return [
    { type: "tool-post_message", toolCallId: id, state: "output-available", input: { text }, output: { ok: true } },
    ...files.map(({ callId, filename }): MessagePart => ({
      type: "tool-send_file", toolCallId: callId, state: "output-available", input: {}, output: { filename },
    })),
  ];
}

export async function finishScheduledRun(id: string, error: string | null, parts: MessagePart[] = []) {
  return db
    .update(tables.message)
    .set({
      parts: JSON.parse(JSON.stringify(boundRow(parts))),
      status: error ? "failed" : "done",
      error,
      finishedAt: new Date(),
    })
    .where(whereSql("message", { id, status: "unknown", ...(error === null && { error: { isNull: true } }) }))
    .then(({ rowCount }) => ({ count: rowCount ?? 0 }));
}

export async function failScheduledRun(
  id: string,
  error: string,
  deliver: (text: string) => Promise<unknown>,
) {
  const run = await db.query.message
    .findFirst({
      where: { id, status: "unknown" },
      columns: { error: true },
      with: { turn: { columns: { parts: true }, with: { createdBy: { columns: { locale: true } } } } },
    })
    .then((row) => row ?? null);
  if (!run) return;
  // Eve can also fail directly when a session cannot ask for a continuation.
  const reason = run.error ?? (error === "SESSION_USAGE_LIMIT_REACHED" ? "turn_limit_reached" : error);
  // Only the handler that records the failure can attempt the notice.
  if (!(await finishScheduledRun(id, reason)).count) return;
  const trigger = scheduledTriggerOf(readParts(run.turn.parts));
  if (!trigger || trigger.executionMode === "memory" || !run.turn.createdBy) return;
  const copy = failureCopy[emailLocale(run.turn.createdBy.locale)];
  const title = trigger.title.trim().replace(/\s+/g, " ");
  const format = reason === "credits_exhausted" ? copy.credits
    : reason === "low_balance_busy" ? copy.lowBalanceBusy
    : reason === "turn_limit_reached" ? copy.turnLimit
    : /_send_failed\b/.test(reason) ? copy.delivery : copy.other;
  try {
    await deliver(format(title));
  } catch {
    console.warn("Could not deliver scheduled task failure notice", { segmentId: id });
  }
}
