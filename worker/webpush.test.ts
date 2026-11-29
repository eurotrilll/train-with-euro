import { describe, expect, it } from "vitest";
import { b64u, encryptPayload, generateVapidKeys, sendPush, unb64u, vapidJwt } from "./webpush";

const enc = new TextEncoder(), dec = new TextDecoder();

/** What the phone's browser does with a push: RFC 8291 decryption. */
async function browserDecrypt(body: Uint8Array, uaPriv: CryptoKey, uaPublic: Uint8Array, auth: Uint8Array): Promise<string> {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  expect(rs).toBe(4096);
  const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, uaPriv, 256));
  const hk = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: s, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
  const ikm = await hk(auth, ecdh, cat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hk(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hk(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), cipher));
  expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
  return dec.decode(plain.slice(0, -1));
}

async function fakeBrowser() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { priv: kp.privateKey, pub, auth, sub: { endpoint: "https://web.push.apple.com/QGuQyavXutnMWS", p256dh: b64u(pub), auth: b64u(auth) } };
}

describe("web push", () => {
  it("encrypts a notification the phone can read", async () => {
    const b = await fakeBrowser();
    const msg = JSON.stringify({ title: "Weekly check-in", body: "1 minute. How was your week?", url: "/" });
    const body = await encryptPayload(b.sub, msg);
    expect(await browserDecrypt(body, b.priv, b.pub, b.auth)).toBe(msg);
  });

  it("signs a VAPID token the push service can verify", async () => {
    const v = { ...(await generateVapidKeys()), subject: "https://trainwitheuro.app" };
    expect(unb64u(v.publicKey)).toHaveLength(65);
    const jwt = await vapidJwt("https://fcm.googleapis.com/fcm/send/abc", v, 1_800_000_000);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(dec.decode(unb64u(c)))).toEqual({ aud: "https://fcm.googleapis.com", exp: 1_800_000_000 + 43200, sub: "https://trainwitheuro.app" });
    const pub = await crypto.subtle.importKey("raw", unb64u(v.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, unb64u(sig), enc.encode(`${h}.${c}`))).toBe(true);
  });

  it("sends with the headers push services require", async () => {
    const b = await fakeBrowser();
    const v = { ...(await generateVapidKeys()), subject: "https://trainwitheuro.app" };
    let seen: { url: string; init: RequestInit } | null = null;
    const status = await sendPush(b.sub, { title: "Hi" }, v, (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(null, { status: 201 }); }) as unknown as typeof fetch);
    expect(status).toBe(201);
    const hd = seen!.init.headers as Record<string, string>;
    expect(seen!.url).toBe(b.sub.endpoint);
    expect(hd["content-encoding"]).toBe("aes128gcm");
    expect(hd.ttl).toBe("86400");
    expect(hd.authorization).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${v.publicKey}$`));
    expect(await browserDecrypt(seen!.init.body as Uint8Array, b.priv, b.pub, b.auth)).toBe('{"title":"Hi"}');
  });
});
