import { useState } from "react";
import { disablePush, enablePush, pushStatus, type PushStatus } from "../lib/push";
import { useLoad } from "./common";
import { store } from "../lib/store";
import PushSetup from "./coach/PushSetup";

/** Settings → Notifications: what's on, and the one button that changes it. */
export default function NotificationSettings({ who }: { who: "client" | "coach" }) {
  const { data, setData } = useLoad(() => pushStatus().catch(() => "unsupported" as PushStatus), []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data) return <p className="small mute">Checking…</p>;
  if (store.mode === "demo") return <p className="small mute" style={{ margin: 0 }}>Notifications work on the live app, not in demo mode.</p>;
  if (data === "not-set-up") {
    return who === "coach"
      ? <PushSetup />
      : <p className="small mute" style={{ margin: 0 }}>Euro hasn't switched notifications on yet. They'll show up here when he does.</p>;
  }
  const what = who === "client" ? "Your weekly check-in reminder, Euro's replies, plan changes and new programs." : "Check-ins, finished workouts and form checks, as they happen.";
  const line: Record<Exclude<PushStatus, "not-set-up">, string> = {
    on: "On for this device.",
    off: "Off for this device.",
    blocked: "Blocked. Allow notifications for Train With Euro in your phone's Settings → Notifications (or your browser's site settings), then come back here.",
    "needs-install": "On iPhone, notifications only work for the app on your home screen: tap Share, then Add to Home Screen, and open it from there.",
    unsupported: "This browser can't show notifications. Try the app from your phone's home screen, or Chrome / Safari.",
  };
  const toggle = async () => {
    setBusy(true); setMsg(null);
    try {
      if (data === "on") { await disablePush(); setData("off"); }
      else { const st = await enablePush(); setData(st); if (st === "blocked") setMsg("Your phone said no. Allow notifications in its settings, then try again."); }
    } catch (e: any) { setMsg(e?.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <p className="small mute" style={{ margin: 0 }}>{what}</p>
      <div className="row setrow">
        <span className="grow"><b>{data === "on" ? "On" : data === "off" ? "Off" : data === "blocked" ? "Blocked" : "Not available here"}</b><span className="small mute" style={{ display: "block" }}>{line[data]}</span></span>
        {(data === "on" || data === "off") && <button className={`btn small${data === "on" ? " ghost" : ""}`} disabled={busy} onClick={toggle}>{busy ? "…" : data === "on" ? "Turn off" : "Turn on"}</button>}
      </div>
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
