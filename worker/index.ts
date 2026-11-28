/* ---------- Train With Euro · Cloudflare Worker ----------
   Serves the app (static files in dist/) and a small video API backed by R2:

   POST   /api/videos            coach only · body = the video file · returns { key }
   GET    /api/videos/<key>      anyone · streams the video (supports seeking / Safari range requests)
   DELETE /api/videos/<key>      coach only

   "Coach" is checked against Supabase: the browser sends the signed-in user's
   access token + the public anon key, and we ask Supabase who that is. */

interface R2ObjectBody {
  body: ReadableStream;
  size: number;
  httpEtag: string;
  range?: { offset?: number; length?: number; suffix?: number };
  writeHttpMetadata(h: Headers): void;
}
interface R2Bucket {
  get(key: string, opts?: { range?: Headers; onlyIf?: Headers }): Promise<R2ObjectBody | null>;
  head(key: string): Promise<{ size: number } | null>;
  put(key: string, body: ReadableStream | ArrayBuffer | null, opts?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}
interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  VIDEOS: R2Bucket;
  SUPABASE_URL: string;
}

const MAX_BYTES = 95 * 1024 * 1024; // Cloudflare caps a single upload at 100 MB on the free plan
const TYPES: Record<string, string> = {
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-m4v": "m4v",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

async function isCoach(req: Request, env: Env): Promise<boolean> {
  const authorization = req.headers.get("authorization");
  const apikey = req.headers.get("apikey");
  if (!authorization || !apikey) return false;
  const headers = { authorization, apikey };
  const u = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers });
  if (!u.ok) return false;
  const user = (await u.json()) as { id?: string };
  if (!user.id) return false;
  const p = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(user.id)}`, { headers });
  if (!p.ok) return false;
  const rows = (await p.json()) as { role?: string }[];
  return rows[0]?.role === "coach";
}

async function upload(req: Request, env: Env): Promise<Response> {
  if (!(await isCoach(req, env))) return json({ error: "Only the coach can upload videos." }, 403);
  const type = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = TYPES[type];
  if (!ext) return json({ error: "Please upload an MP4 or MOV video." }, 415);
  const size = Number(req.headers.get("content-length") || 0);
  if (size > MAX_BYTES) return json({ error: "That video is over 95 MB. Trim it to the key reps (10–30 seconds is ideal)." }, 413);
  if (!req.body) return json({ error: "No video received." }, 400);
  const key = `exercises/${crypto.randomUUID()}.${ext}`;
  await env.VIDEOS.put(key, req.body, { httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" } });
  return json({ key });
}

async function stream(req: Request, env: Env, key: string): Promise<Response> {
  const obj = await env.VIDEOS.get(key, { range: req.headers, onlyIf: req.headers });
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("accept-ranges", "bytes");
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  const r = obj.range;
  if (req.headers.has("range") && r) {
    const start = r.suffix != null ? obj.size - r.suffix : r.offset ?? 0;
    const length = r.suffix != null ? r.suffix : r.length ?? obj.size - start;
    headers.set("content-range", `bytes ${start}-${start + length - 1}/${obj.size}`);
    headers.set("content-length", String(length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set("content-length", String(obj.size));
  return new Response(obj.body, { headers });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/videos" && req.method === "POST") return upload(req, env);

    const m = url.pathname.match(/^\/api\/videos\/(exercises\/[A-Za-z0-9-]+\.(?:mp4|mov|webm|m4v))$/);
    if (m) {
      const key = m[1];
      if (req.method === "GET" || req.method === "HEAD") return stream(req, env, key);
      if (req.method === "DELETE") {
        if (!(await isCoach(req, env))) return json({ error: "Only the coach can delete videos." }, 403);
        await env.VIDEOS.delete(key);
        return json({ ok: true });
      }
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(req);
  },
};
