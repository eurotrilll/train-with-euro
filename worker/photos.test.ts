import { describe, expect, it } from "vitest";
import { photos, type PhotoDeps } from "./photos";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
function world() {
  const files = new Map<string, ArrayBuffer>();
  const w = { files, coach: true };
  const deps: PhotoDeps = {
    isCoach: async () => w.coach,
    bucket: {
      get: async k => (files.has(k) ? { body: new Response(files.get(k)!).body } : null),
      put: async (k, b) => { files.set(k, b); },
      delete: async k => { files.delete(k); },
    },
  };
  const call = async (method: string, path = "", body?: Uint8Array) => (await photos(new Request("https://x.test/api/photos" + path, { method, body: body as BodyInit }), deps))!;
  return { w, call };
}

describe("progress photos", () => {
  it("saves, serves without caching, and deletes", async () => {
    const { w, call } = world();
    const { key } = (await (await call("POST", "", JPEG)).json()) as { key: string };
    expect([...w.files.keys()]).toEqual([`progress/${key}`]);
    const got = await call("GET", "/" + key);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(JPEG);
    expect(got.headers.get("cache-control")).toBe("private, no-store");
    expect((await call("DELETE", "/" + key)).status).toBe(200);
    expect(w.files.size).toBe(0);
    expect((await call("GET", "/" + key)).status).toBe(404);
  });
  it("refuses everyone but the coach, for every action", async () => {
    const { w, call } = world();
    const { key } = (await (await call("POST", "", JPEG)).json()) as { key: string };
    w.coach = false;
    for (const r of [await call("GET", "/" + key), await call("DELETE", "/" + key), await call("POST", "", JPEG)]) expect(r.status).toBe(403);
    expect(w.files.size).toBe(1);
  });
  it("only takes JPEGs and only reaches its own folder", async () => {
    const { w, call } = world();
    expect((await call("POST", "", new TextEncoder().encode("<script>"))).status).toBe(415);
    w.files.set("exercises/a.mp4", new ArrayBuffer(1));
    expect((await call("DELETE", "/..%2Fexercises%2Fa.mp4")).status).toBe(404);
    expect(w.files.size).toBe(1);
  });
});
