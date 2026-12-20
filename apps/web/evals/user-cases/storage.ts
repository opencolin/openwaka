import { companion, id, type Actor, type Case, type Web } from "./fixture";

export async function blobs(f: Case) {
  const { LocalDirBlobStore } = await import("../../../../packages/db/src/blob-store");
  return new LocalDirBlobStore(f.setup.blobs);
}

export async function seedDoc(f: Case, actor: Actor, text: string, options: { docId?: string; expectedVersion?: number;
  title?: string; ownerless?: boolean; attachment?: string } = {}) {
  const { publishDoc, teamDocPublisher } = await import("../../../../packages/db/src/docs");
  const publisher = options.ownerless ? teamDocPublisher(actor.orgId) : { organizationId: actor.orgId, userId: actor.userId };
  return publishDoc({ actor: publisher, blobs: await blobs(f), source: Buffer.from(text), assets: [],
    bytes: Buffer.from("<html><body>" + text + "</body></html>"),
    ...(options.docId ? { docId: options.docId, expectedVersion: options.expectedVersion! } : { title: options.title ?? "Weekly review" }),
    attachments: [{ path: "attachments/data.csv", bytes: Buffer.from(options.attachment ?? text) }] });
}

type Handler = (req: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
export function route(path: string, params: Record<string, string>, cookie: string, options: {
  publicReader?: boolean; method?: string; query?: string; body?: BodyInit; headers?: Record<string, string> } = {}) {
  const { method = "GET", query = "", body, headers } = options;
  const handlers = companion<Record<string, Handler>>("./app/api/" + path + "/route.ts");
  const url = "/api/" + path.replace(/\[([^\]]+)\]/g, (_, key) => encodeURIComponent(params[key])) + query;
  const target = new URL(url, options.publicReader ? process.env.WAKA_DOCS_PUBLIC_ORIGIN : process.env.BETTER_AUTH_URL);
  const request = new Request(target, { method, headers: { cookie, host: target.host, ...headers }, body });
  return handlers[method](request, { params: Promise.resolve(params) });
}

export function upload(web: Web, bytes: Uint8Array, part = 0, parts = 1, cookie = web.cookie, declared?: number) {
  return route("orgs/[orgId]/uploads", { orgId: web.actor.orgId }, cookie, { method: "POST", body: new Uint8Array(bytes),
    query: "?upload=" + id() + "&part=" + part + "&parts=" + parts + "&name=sample.csv&type=text/csv",
    headers: declared ? { "content-length": String(declared) } : {} });
}

export async function fill(f: Case, actor: Actor, remaining = 0) {
  const objects = (await blobs(f)).objects();
  await objects.put(actor.orgId + "/team/workspace/allocation", Buffer.alloc(48 * 1024 ** 2 - remaining));
  return async () => {
    const items = [];
    for await (const item of (await blobs(f)).objects().list(actor.orgId + "/")) items.push(item);
    return items;
  };
}