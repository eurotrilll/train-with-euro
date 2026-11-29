import { useState } from "react";
import { disablePush, enablePush, pushStatus, type PushStatus } from "../lib/push";
import { useLoad } from "./common";
import PushSetup from "./coach/PushSetup";

const SNOOZE = "twe-push-snooze";
const snoozed = () => { try { return Number(localStorage.getItem(SNOOZE) || 0) > Date.now(); } catch { return false; } };

/** "Turn on notifications", only when it's possible and not on yet. Shows nothing until the server is set up. */
export default function NotifyCard({ who }: { who: "client" | "coach" }) {
  const { data, setData } = useLoad(() => pushStatus().catch(() => "unsupported" as PushStatus), []);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(snoozed());
  const [msg, setMsg] = useState<string | null>(null);
  if (data === "not-set-up" && who === "coach") return <PushSetup />;
  if (!data || hidden || data === "unsupported" || data === "not-set-up" || data === "on") return null;
  const why = who === "client" ? "Your Sunday check-in, Euro's replies and new programs." : "Check-ins, finished workouts and form checks, as they happen.";
  const later = () => { try { localStorage.setItem(SNOOZE, String(Date.now() + 14 * 864e5)); } catch { /* ignore */ } setHidden(true); };
  return (
    <div className="card flat notify" role="region" aria-label="Notifications">
      <div className="row">
        <span className="bell" aria-hidden="true">🔔</span>
        <div className="grow">
          <b>{data === "blocked" ? "Notifications are blocked" : "Get notified"}</b>
          <div className="small mute">{data === "needs-install" ? "On iPhone: tap Share, then Add to Home Screen, and open the app from there. Then you can turn notifications on." : data === "blocked" ? "Turn them on for Train With Euro in your phone's Settings → Notifications." : why}</div>
        </div>
      </div>
      {msg && <p className="small" role="status" style={{ margin: "8px 0 0" }}>{msg}</p>}
      <div className="row" style={{ marginTop: 10 }}>
        {data === "off" && <button className="btn small" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const st = await enablePush(); setData(st); if (st !== "on") setMsg(st === "blocked" ? "Blocked: allow notifications in your phone's settings." : "Not turned on."); }
          catch (e: any) { setMsg(e?.message || String(e)); } finally { setBusy(false); }
        }}>{busy ? "Turning on…" : "Turn on"}</button>}
        <button className="link small" onClick={later}>Not now</button>
      </div>
    </div>
  );
}

/** Small on/off line for settings areas. */
export function NotifyToggle() {
  const { data, setData } = useLoad(() => pushStatus().catch(() => "unsupported" as PushStatus), []);
  if (!data || data === "unsupported" || data === "not-set-up" || data === "needs-install") return null;
  return (
    <button className="link small" style={{ color: "#fffb" }} onClick={async () => {
      if (data === "on") { await disablePush(); setData("off"); } else setData(await enablePush());
    }}>{data === "on" ? "🔔 Notifications on · turn off" : data === "blocked" ? "🔕 Notifications blocked" : "🔕 Turn on notifications"}</button>
  );
}
