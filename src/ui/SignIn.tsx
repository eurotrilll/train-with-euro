import { useState } from "react";
import { store } from "../lib/store";
import { useLoad } from "./common";

/** Google's "G", per their sign-in button guidelines */
const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

/** Apple's logo, per their Sign in with Apple button guidelines (black on a white button) */
const AppleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#000" d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
  </svg>
);

/**
 * Sign in: Apple and Google (each when it's switched on in Supabase), or an email with a one-time link and a 6-digit code.
 * The code is for the home-screen app: a tapped link opens Safari, so they type the code in the app instead.
 */
export default function SignIn({ path = "", defaultEmail = "", beforeLeave, beforeEmail, emailLabel = "Email", sendLabel = "Email me a sign-in link" }: {
  path?: string; defaultEmail?: string; beforeLeave?: () => void; beforeEmail?: (email: string) => Promise<void>;
  emailLabel?: string; sendLabel?: string;
}) {
  const { data: providers } = useLoad(() => store.authProviders(), []);
  const [email, setEmail] = useState(defaultEmail);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (x: any) { setErr(x?.message || String(x)); } finally { setBusy(false); } };

  const send = (e?: React.FormEvent) => { e?.preventDefault(); return run(async () => {
    const em = email.trim();
    beforeLeave?.();
    await beforeEmail?.(em);
    await store.sendLoginLink(em, path);
    setSent(true); setNote(null); setCode("");
  }); };

  const white = { background: "#fff", color: "var(--ink)", borderColor: "#fff" };
  return (
    <div className="stack">
      {(providers?.apple || providers?.google) && !sent && (
        <>
          {providers.apple && (
            <button type="button" className="btn block gbtn" disabled={busy} onClick={() => run(async () => { beforeLeave?.(); await store.signInWith("apple", path); })}>
              <AppleLogo /> Continue with Apple
            </button>
          )}
          {providers.google && (
            <button type="button" className="btn block gbtn" disabled={busy} onClick={() => run(async () => { beforeLeave?.(); await store.signInWith("google", path); })}>
              <GoogleG /> Continue with Google
            </button>
          )}
          <div className="ordiv"><span>or</span></div>
        </>
      )}
      {!sent ? (
        <form onSubmit={send} className="stack" style={{ marginTop: 0 }}>
          <label className="f" style={{ color: "#fff" }}>{emailLabel}
            <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@email.com" style={{ color: "var(--ink)" }} />
          </label>
          <button className="btn block" disabled={busy} style={white}>{busy ? "Sending…" : sendLabel}</button>
        </form>
      ) : (
        <div className="card stack" style={{ color: "var(--ink)" }}>
          <h3>Check your email</h3>
          <p className="small" style={{ margin: 0 }}>We sent a sign-in email to <b>{email}</b>. Tap the link in it, or type the 6-digit code here:</p>
          <form className="row" onSubmit={e => { e.preventDefault(); run(() => store.verifyEmailCode(email, code)); }}>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder="123456" aria-label="6-digit code"
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} style={{ flex: 1, width: "auto", letterSpacing: ".3em", fontSize: 20, textAlign: "center" }} />
            <button className="btn small" disabled={busy || code.length < 6}>Sign in</button>
          </form>
          <div className="row">
            <button className="link small" onClick={() => send()} disabled={busy}>Send a new email</button>
            <button className="link small" onClick={() => { setSent(false); setErr(null); }}>Use a different email</button>
          </div>
          {note && <p className="small" style={{ margin: 0 }}>{note}</p>}
        </div>
      )}
      {err && <p className="small" role="alert" style={{ color: "#ffb4ab", margin: 0 }}>{err}</p>}
    </div>
  );
}
