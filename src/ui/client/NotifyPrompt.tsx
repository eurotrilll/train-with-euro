import { useEffect, useRef, useState } from "react";
import type { Profile } from "../../lib/types";
import { enablePush, pushStatus, type PushStatus } from "../../lib/push";
import { store } from "../../lib/store";

/* Asked right after someone joins, in Euro's words. Our own screen first: the phone's
   Allow / Don't Allow box only appears after "Yes", because a "Don't Allow" there is hard to undo.
   "Maybe later" → asked once more a week later, then never again (Settings always has the switch). */

const ASK_AGAIN_AFTER = 7 * 864e5;
type Asked = { count: number; last: number };
const key = (id: string) => `twe-notify-ask-${id}`;
const getAsked = (id: string): Asked => { try { return JSON.parse(localStorage.getItem(key(id)) || "null") || { count: 0, last: 0 }; } catch { return { count: 0, last: 0 }; } };
const setAsked = (id: string, a: Asked) => { try { localStorage.setItem(key(id), JSON.stringify(a)); } catch { /* ignore */ } };

export function shouldAsk(a: Asked, now = Date.now()): boolean {
  return a.count === 0 || (a.count === 1 && now - a.last >= ASK_AGAIN_AFTER);
}

export default function NotifyPrompt({ me }: { me: Profile }) {
  const [status, setStatus] = useState<PushStatus | "demo" | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shouldAsk(getAsked(me.id))) return;
    let live = true;
    (async () => {
      const st = store.mode === "demo" ? "demo" as const : await pushStatus().catch(() => "unsupported" as PushStatus);
      // only ask when there's something to turn on: set up on the server, and possible on this device
      if (!live || !(st === "off" || st === "needs-install" || st === "demo")) return;
      // give the home screen a moment, and never stack on top of another pop-up (e.g. the Sunday check-in)
      setTimeout(() => { if (live && !document.querySelector('[role="dialog"]')) { setStatus(st); setOpen(true); } }, 1200);
    })();
    return () => { live = false; };
  }, [me.id]);

  useEffect(() => {
    if (!open) return;
    box.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") later(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  });

  if (!open || !status) return null;
  const mark = () => { const a = getAsked(me.id); setAsked(me.id, { count: a.count + 1, last: Date.now() }); };
  const later = () => { mark(); setOpen(false); };
  const yes = async () => {
    if (status === "demo") { setMsg("Notifications work on the live app. This is how clients will see it."); return; }
    setBusy(true);
    try {
      const st = await enablePush();
      setAsked(me.id, { count: 2, last: Date.now() }); // answered: don't ask again
      if (st === "on") setOpen(false);
      else setMsg(st === "blocked" ? "Your phone said no. You can turn them on any time in Settings." : "No problem. You can turn them on any time in Settings.");
    } catch (e: any) { setMsg(e?.message || String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="sheet-backdrop" onClick={e => { if (e.target === e.currentTarget) later(); }}>
      <div className="sheet nprompt" role="dialog" aria-modal="true" aria-labelledby="np-title" tabIndex={-1} ref={box}>
        {status === "needs-install" ? (
          <>
            <h2 id="np-title">One quick thing first</h2>
            <p>Tap <b>Share</b> → <b>Add to Home Screen</b>, then open Train With Euro from there. That's where I can send you reminders, and the app works even without signal.</p>
            <button className="btn block" onClick={later}>Got it</button>
          </>
        ) : (
          <>
            <h2 id="np-title">You're in Range Gang now</h2>
            <p>Turn on notifications so you don't miss your Sunday check-in, my replies, or a new program drop. About 2 a week, no spam.</p>
            {msg && <p className="small" role="status">{msg}</p>}
            {msg ? (
              <button className="btn block" onClick={() => setOpen(false)}>Close</button>
            ) : (
              <>
                <button className="btn block" disabled={busy} onClick={yes}>{busy ? "One moment…" : "Yes, check in on me"}</button>
                <button className="link nlater" onClick={later}>Maybe later</button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
