import { useState } from "react";

const b64u = (b: ArrayBuffer | Uint8Array) => {
  let s = "";
  for (const x of new Uint8Array(b)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/**
 * One-time notifications setup for the coach. The key pair is made here, in the coach's own browser,
 * and pasted straight into Cloudflare, so the private half never goes anywhere else.
 */
export default function PushSetup() {
  const [keys, setKeys] = useState<{ pub: string; priv: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const make = async () => {
    const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const pub = await crypto.subtle.exportKey("raw", kp.publicKey);
    const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    setKeys({ pub: b64u(pub), priv: jwk.d! });
  };
  const copy = async (name: string, v: string) => { try { await navigator.clipboard.writeText(v); setCopied(name); } catch { setCopied(null); } };
  const Row = ({ name, v }: { name: string; v: string }) => (
    <div className="stack" style={{ marginTop: 8 }}>
      <div className="row"><code className="grow" style={{ fontWeight: 700 }}>{name}</code>
        <button className="btn ghost small" onClick={() => copy(name, v)}>{copied === name ? "Copied ✓" : "Copy"}</button></div>
      <input type="text" readOnly value={v} onFocus={e => e.target.select()} aria-label={name} style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
    </div>
  );
  return (
    <div className="card flat notify">
      <div className="row"><span className="bell" aria-hidden="true">🔔</span><b className="grow">Set up notifications (one time)</b></div>
      <ol className="small" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
        <li>In Supabase → SQL Editor, run <code>supabase/migrations/006_push.sql</code>.</li>
        <li>Tap <b>Make keys</b> below. They're made in this browser; nobody else sees them.</li>
        <li>Cloudflare → Workers &amp; Pages → <b>train-with-euro</b> → Settings → <b>Variables and Secrets</b> → Add → type <b>Secret</b>, once for each of the three below. Save and deploy.</li>
      </ol>
      {!keys ? (
        <button className="btn small" style={{ marginTop: 10 }} onClick={make}>Make keys</button>
      ) : (
        <>
          <Row name="VAPID_PUBLIC_KEY" v={keys.pub} />
          <Row name="VAPID_PRIVATE_KEY" v={keys.priv} />
          <div className="stack" style={{ marginTop: 8 }}>
            <code style={{ fontWeight: 700 }}>SUPABASE_SERVICE_ROLE_KEY</code>
            <div className="small mute">Copy it from Supabase → Project Settings → API keys → <b>service_role</b> (secret). It stays on the server.</div>
          </div>
          <p className="small" style={{ margin: "10px 0 0" }}><b>Keep the private key secret.</b> Paste it only into Cloudflare. If you lose it, make new keys here; everyone then turns notifications on again. After saving, reload this page: this card turns into "Get notified".</p>
        </>
      )}
    </div>
  );
}
