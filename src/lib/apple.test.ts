import { describe, expect, it } from "vitest";
import { APPLE_SECRET_DAYS, makeAppleSecret } from "./apple";

const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));

async function testKey() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  let s = ""; for (const x of der) s += String.fromCharCode(x);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(s).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  return { pem, pub: kp.publicKey };
}

describe("Apple client secret", () => {
  it("makes a token Apple can check: ES256, right claims, 180 days", async () => {
    const { pem, pub } = await testKey();
    const now = 1_800_000_000;
    const { token, expires } = await makeAppleSecret(pem, "ABCDE12345", "KEY1234567", "app.trainwitheuro.web", now);
    const [h, c, sig] = token.split(".");
    expect(JSON.parse(new TextDecoder().decode(unb64u(h)))).toEqual({ alg: "ES256", kid: "KEY1234567", typ: "JWT" });
    expect(JSON.parse(new TextDecoder().decode(unb64u(c)))).toEqual({ iss: "ABCDE12345", iat: now, exp: now + APPLE_SECRET_DAYS * 86400, aud: "https://appleid.apple.com", sub: "app.trainwitheuro.web" });
    expect(expires.getTime()).toBe((now + APPLE_SECRET_DAYS * 86400) * 1000);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, unb64u(sig), new TextEncoder().encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });
  it("says what's wrong in plain words", async () => {
    const { pem } = await testKey();
    await expect(makeAppleSecret(pem, "short", "KEY1234567", "x")).rejects.toThrow(/Team ID/);
    await expect(makeAppleSecret(pem, "ABCDE12345", "KEY1234567", "")).rejects.toThrow(/Services ID/);
    await expect(makeAppleSecret("not a key", "ABCDE12345", "KEY1234567", "x")).rejects.toThrow(/\.p8/);
  });
});
