/* ---------- Sign in with Apple: the client secret Supabase asks for ----------
   Apple doesn't hand out a fixed secret. Instead you sign a short token with the key file (.p8)
   Apple gives you, and that token is the "Secret Key" in Supabase. It can last at most 6 months,
   so it has to be made again before it runs out. This makes it in the browser: the key file
   never leaves the device. */

const b64u = (b: ArrayBuffer | Uint8Array) => {
  let s = "";
  for (const x of new Uint8Array(b)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const utf8 = (t: string) => new Uint8Array(new TextEncoder().encode(t));

/** Apple's limit is 6 months; stay a little under it. */
export const APPLE_SECRET_DAYS = 180;

/** The .p8 file's text → the private key inside it. */
export async function importP8(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  if (!body) throw new Error("That file is empty. Use the .p8 file you downloaded from Apple.");
  let der: Uint8Array<ArrayBuffer>;
  try { der = Uint8Array.from(atob(body), c => c.charCodeAt(0)); } catch { throw new Error("That doesn't look like Apple's .p8 key file."); }
  try {
    return await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  } catch { throw new Error("That doesn't look like Apple's .p8 key file."); }
}

/**
 * The signed token (ES256) Supabase wants as Apple's "Secret Key (for OAuth)".
 * teamId: your 10-character Team ID · keyId: the key's 10-character ID · clientId: the Services ID
 */
export async function makeAppleSecret(p8: string, teamId: string, keyId: string, clientId: string, now = Math.floor(Date.now() / 1000)): Promise<{ token: string; expires: Date }> {
  const t = teamId.trim(), k = keyId.trim(), c = clientId.trim();
  if (!/^[A-Z0-9]{10}$/.test(t)) throw new Error("The Team ID is 10 letters and numbers (top right of your Apple Developer account).");
  if (!/^[A-Z0-9]{10}$/.test(k)) throw new Error("The Key ID is 10 letters and numbers (shown next to the key in Apple Developer → Keys).");
  if (!c || /\s/.test(c)) throw new Error("Enter the Services ID, e.g. app.trainwitheuro.web.");
  const key = await importP8(p8);
  const exp = now + APPLE_SECRET_DAYS * 86400;
  const header = b64u(utf8(JSON.stringify({ alg: "ES256", kid: k, typ: "JWT" })));
  const claims = b64u(utf8(JSON.stringify({ iss: t, iat: now, exp, aud: "https://appleid.apple.com", sub: c })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(`${header}.${claims}`));
  return { token: `${header}.${claims}.${b64u(sig)}`, expires: new Date(exp * 1000) };
}
