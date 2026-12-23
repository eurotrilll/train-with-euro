/* ---------- Progress photos ----------
   POST   /api/photos          coach only · body = a JPEG · returns { key }
   GET    /api/photos/<key>    coach only
   DELETE /api/photos/<key>    coach only

   Same R2 bucket as the exercise videos, under progress/. The public video route only serves exercises/,
   so these can't be reached without the coach's sign-in, and nothing along the way may keep a copy. */

export interface PhotoDeps {
  isCoach(req: Request): Promise<boolean>;
  bucket: {
    get(key: string): Promise<{ body: ReadableStream | null } | null>;
    put(key: string, body: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
    delete(key: string): Promise<void>;
  };
}

const MAX_BYTES = 5 * 1024 * 1024; // the app shrinks photos to well under 1 MB first
const PRIVATE = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...PRIVATE } });

/** Route /api/photos requests. Returns null for anything else. */
export async function photos(req: Request, d: PhotoDeps): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (path !== "/api/photos" && !path.startsWith("/api/photos/")) return null;
  if (!(await d.isCoach(req))) return json({ error: "Only the coach can open progress photos." }, 403);

  if (path === "/api/photos" && req.method === "POST") {
    if (Number(req.headers.get("content-length") || 0) > MAX_BYTES) return json({ error: "That photo is too big." }, 413);
    const body = await req.arrayBuffer();
    if (body.byteLength > MAX_BYTES) return json({ error: "That photo is too big." }, 413);
    const b = new Uint8Array(body);
    if (b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return json({ error: "That isn't a JPEG photo." }, 415);
    const key = `${crypto.randomUUID()}.jpg`;
    await d.bucket.put(`progress/${key}`, body, { httpMetadata: { contentType: "image/jpeg" } });
    return json({ key });
  }

  const key = path.match(/^\/api\/photos\/([a-f0-9-]{36}\.jpg)$/)?.[1];
  if (key && req.method === "GET") {
    const o = await d.bucket.get(`progress/${key}`);
    return o?.body ? new Response(o.body, { headers: { "content-type": "image/jpeg", ...PRIVATE } }) : json({ error: "That photo is gone." }, 404);
  }
  if (key && req.method === "DELETE") {
    await d.bucket.delete(`progress/${key}`);
    return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
}
