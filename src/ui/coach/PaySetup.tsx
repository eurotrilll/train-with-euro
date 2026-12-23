import { useState } from "react";
import { store } from "../../lib/store";
import { useLoad } from "../common";

/** Coach settings: connect Stripe so clients can pay for packs at /pay. */
export default function PaySetup() {
  const { data: st, error, setData } = useLoad(() => store.payStatus(), []);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (action: "connect" | "check" | "disconnect", done: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { setData(await store.payAction(action, action === "connect" ? key.trim() : undefined)); setKey(""); setMsg(done); }
    catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  const link = `${location.origin}/pay`;
  return (
    <section className="card flat stack">
      <div className="row"><h3 className="grow">Payments (Stripe)</h3>{st && (st.ready ? <span className={`tag${st.live ? " ok" : ""}`}>{st.live ? "Connected" : "Test mode"}</span> : <span className="tag">Not connected</span>)}</div>
      <p className="small mute">Clients pay for their packs at <a href="/pay" target="_blank" rel="noreferrer">{link.replace(/^https?:\/\//, "")}</a>. The $600 10-pack can be 2 payments of $300 or Klarna. You get a notification for each payment, and the money goes to your bank through Stripe.</p>
      {error && <p className="small" style={{ color: "var(--warn)" }}>{error}</p>}
      {st && !st.ready && (<>
        <ol className="small" style={{ paddingLeft: 18 }}>
          <li>Make an account at <b>stripe.com</b> and finish its setup (your ID and bank account).</li>
          <li>For Klarna: <b>Settings → Payment methods</b>, turn on <b>Klarna</b>.</li>
          <li>Go to <b>Developers → API keys</b> and copy the <b>Secret key</b> (it starts with sk_live_). Paste it here and nowhere else: it gives access to your Stripe account. The app keeps it on the server and never shows it again.</li>
        </ol>
        <input type="password" autoComplete="off" placeholder="Paste your Stripe secret key" aria-label="Stripe secret key" value={key} onChange={e => setKey(e.target.value)} />
        <button className="btn small" disabled={busy || !key.trim()} onClick={() => run("connect", "Stripe is connected.")}>{busy ? "Connecting…" : "Connect Stripe"}</button>
      </>)}
      {st?.ready && (<>
        <p className="small">Klarna: <b>{st.klarna ? "on" : "off"}</b>{!st.klarna && ". Turn it on in Stripe (Settings → Payment methods), then tap Check again."}</p>
        <div className="row">
          <button className="btn small" onClick={async () => { try { await navigator.clipboard.writeText(link); setMsg("Link copied."); } catch { setMsg(link); } }}>Copy payment link</button>
          <button className="btn ghost small" disabled={busy} onClick={() => run("check", "Checked.")}>Check again</button>
          <button className="link small" disabled={busy} onClick={() => { if (confirm("Disconnect Stripe? Nobody can pay on the page until you connect it again. Second payments already set up in Stripe still get charged.")) run("disconnect", "Disconnected."); }}>Disconnect</button>
        </div>
      </>)}
      {msg && <p className="small" role="status">{msg}</p>}
      {err && <p className="small" role="alert" style={{ color: "var(--warn)" }}>{err}</p>}
    </section>
  );
}
