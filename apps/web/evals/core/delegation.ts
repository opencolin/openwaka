import type { Web } from "../user-cases/fixture";
import { record } from "../slack/assertions";
import type { Live } from "../user-cases/live";

// A child can begin before the parent's stream closes. Observe complete SSE
// lines before forwarding the bytes that complete them to the SDK.
export function observeDelegations(response: Response, register: (call: string, message: string) => void) {
  if (!response.body) return response;
  const decoder = new TextDecoder();
  let pending = "";
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(bytes, controller) {
      pending += decoder.decode(bytes, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      if (pending.length > 1024 * 1024) throw new Error("Oversized delegation event");
      for (const line of lines) {
        if (!line.startsWith("data:") || line.slice(5).trim() === "[DONE]") continue;
        const part = JSON.parse(line.slice(5));
        if (part.type !== "tool-call" || part.toolName !== "agent") continue;
        const message = record(JSON.parse(part.input)).message;
        if (typeof message === "string" && message.trim()) register(part.toolCallId, message);
      }
      controller.enqueue(bytes);
    },
  }));
  return new Response(body, { status: response.status, headers: response.headers });
}

export async function delegate(f: Live, web: Web, prompt: string) {
  const model = f.model.bind(f);
  const calls = new Map<string, { message: string; marker: string; requests: number[] }>();
  const parents: number[] = [];
  const root = JSON.stringify(prompt).slice(1, -1);
  f.model = async (data, signal, forward) => {
    const input = JSON.stringify(data.prompt);
    const parent = input.includes(root) && Array.isArray(data.tools) && data.tools.some(t => t.name === "agent");
    const matches = [...calls.values()].filter(c => input.includes(c.marker));
    if (!forward || (!parent && matches.length !== 1)) throw new Error("Ambiguous copy request");
    (parent ? parents : matches[0].requests).push(f.requests.length);
    return model(data, signal, parent ? async () => observeDelegations(await forward(), (id, message) => {
      const marker = JSON.stringify(message).slice(1, -1);
      if (!id || calls.has(id) || calls.size >= 11 || f.markers.has(marker)) throw new Error("Ambiguous agent call");
      calls.set(id, { message, marker, requests: [] });
      f.markers.add(marker);
    }) : forward);
  };
  try {
    const turn = await f.post(web, prompt);
    await Promise.all(f.observers);
    return { turn, calls, parents };
  } finally {
    f.model = model;
    for (const { marker } of calls.values()) f.markers.delete(marker);
  }
}
