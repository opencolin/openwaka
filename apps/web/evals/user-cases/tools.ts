import type { Fields } from "../slack/assertions";
import { id, inSession, type Case, type Session } from "./fixture";

// At direct boundaries use the shipped schema and definition. Eve supplies these
// callbacks in native runs. The tests only replace transport or sandbox I/O.
type Definition<T> = {
  inputSchema: { parse(value: unknown): unknown };
  execute(input: unknown, ctx: unknown): Promise<T>;
  approval: {
    request(ctx: unknown): Promise<string | { type: string; reason: string }>;
    prompt(ctx: unknown): string;
    response(ctx: unknown): Promise<{ status: string }> | { status: string };
  };
};

export function tool<T = Fields>(f: Case, session: Session, definition: { inputSchema: unknown } | undefined, input: unknown, callId = id(), extra: Fields = {}) {
  if (!definition) throw new Error("The requested tool is unavailable in this eval.");
  const def = definition as Definition<T>;
  const parsed = def.inputSchema.parse(input);
  const ctx = { session, callId, toolInput: parsed, input: parsed, abortSignal: f.signal, getToken: async () => ({ token: "" }), ...extra };
  return {
    request: () => def.approval.request(ctx),
    prompt: () => def.approval.prompt(ctx),
    response: (responder: Session, interactionId: string, attributes: Fields = {}) => def.approval.response({ ...ctx,
      request: { callId, interactionId, toolInput: parsed, principal: session.auth.current },
      response: { decision: "approve", principal: { ...responder.auth.current, attributes: { ...responder.auth.current.attributes, ...attributes } } } }),
    execute: (approved = false) => inSession(session, (_, current) =>
      def.execute(parsed, { ...ctx, session: current, ...(approved && { approval: { decision: "approve" } }) })),
  };
}

export async function refused(work: () => unknown, expected: RegExp) {
  try { await work(); }
  catch (error) {
    if (error instanceof Error && expected.test(error.message)) return true;
    throw error;
  }
  return false;
}

export async function skillDenied(f: Case, session: Session) {
  const { default: write } = await import("../../agent/tools/write_file");
  let called = false;
  const refusedWrite = await refused(async () => {
    const result = await write.execute({ filePath: "/team/workspace/../skills/review/SKILL.md", content: "private" } as never,
      { session, abortSignal: f.signal, getSandbox: async () => { called = true; throw new Error("Unexpected underlying write"); } } as never);
    for await (const value of result as AsyncIterable<unknown>) f.t.log(String(value));
  }, /Only an admin can change team skills/);
  return refusedWrite && !called;
}
