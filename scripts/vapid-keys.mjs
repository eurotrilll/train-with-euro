// Make a key pair for notifications (Web Push / VAPID). Run once: node scripts/vapid-keys.mjs
// Public key  → Cloudflare secret "VAPID_PUBLIC_KEY" (not actually secret, but kept with the others)
// Private key → Cloudflare → the Worker → Settings → Variables and Secrets → Secret "VAPID_PRIVATE_KEY"
// Changing the pair later means everyone has to turn notifications on again.
const b64u = b => Buffer.from(b).toString("base64url");
const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
console.log("VAPID_PUBLIC_KEY  =", b64u(pub));
console.log("VAPID_PRIVATE_KEY =", jwk.d);
