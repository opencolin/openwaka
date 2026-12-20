import type { Actor } from "../user-cases/fixture";
import type { Live } from "../user-cases/live";
import { blobs } from "../user-cases/storage";
import { workspace } from "../workflows/workspace";

export async function sources(f: Live, actor: Actor, inputs: Record<string, string | Buffer>) {
  const store = (await blobs(f)).objects();
  const prefix = actor.orgId + "/team/workspace/";
  const originals = Object.entries(inputs).map(([name, data]) => [prefix + name, Buffer.from(data)] as const);
  for (const [key, bytes] of originals) await store.put(key, bytes);
  const snapshot = await workspace(f, actor);
  return async () => {
    const files = await snapshot();
    f.check(originals.every(([key, bytes]) => files.get(key)?.equals(bytes)), "original source bytes preserved");
    return files;
  };
}
