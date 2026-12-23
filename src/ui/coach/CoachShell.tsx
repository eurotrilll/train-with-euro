import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import type { Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { coachTheme, setCoachTheme } from "../../lib/theme";
import { SyncBadge, useLoad } from "../common";
import { needsAttendance } from "../../lib/sessions";
import { addDays, ymd } from "../../lib/util";

/* Line icons, 20px, drawn with currentColor so they follow the sidebar's text color */
const I = {
  inbox: "M4 13h4l2 3h4l2-3h4M5 5h14l1 8v6H4v-6z",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-6 6.5-6s5.9 2.4 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c2 .9 3.2 2.9 3.5 5.6",
  video: "M3 6h12v12H3zM15 10l6-3v10l-6-3",
  book: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11",
  cal: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  review: "M4 5h16M4 12h10M4 19h7M17 15l2 2 4-4",
  home: "M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  check: "M5 4h14v16H5zM9 9l2 2 4-4M9 15h6",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  photo: "M4 7h4l2-3h4l2 3h4v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6 6 18",
  out: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  alert: "M12 3 2 20h20zM12 9v5M12 17v.5",
  session: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4",
};
/** Fire after approving, declining or reviewing so the sidebar badges update. */
export const COUNTS_EVENT = "twe:counts";
export const refreshCounts = () => window.dispatchEvent(new Event(COUNTS_EVENT));

export const Icon = ({ d, size = 20 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

export default function CoachShell({ me, onSignOut, children }: { me: Profile; onSignOut: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(coachTheme);
  const other = theme === "dark" ? "light" : "dark";
  const loc = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  // badge counts, refreshed whenever the coach moves between sections
  const { data: counts, reload } = useLoad(async () => {
    const [pending, forms, checkins, errors, bookings] = await Promise.all([
      store.listSuggestions({ status: "pending" }), store.listFormChecks(), store.listCheckins().catch(() => []), store.listErrors().catch(() => []),
      store.listBookings({ from: ymd(addDays(new Date(), -30)), to: ymd(addDays(new Date(), 1)) }).catch(() => []),
    ]);
    const fresh = checkins.filter(c => c.status === "new");
    // clients with something to review: a new check-in or changes waiting
    const review = new Set([...pending.map(s => s.clientId), ...fresh.map(c => c.clientId)]).size;
    return { approvals: pending.length, forms: forms.filter(f => f.status === "new").length, checkins: fresh.length, review, problems: new Set(errors.map(e => e.message)).size,
      sessions: needsAttendance(bookings).length + bookings.filter(b => !b.clientId && b.status !== "canceled").length };
  }, [loc.pathname, loc.key]);
  useEffect(() => {
    window.addEventListener(COUNTS_EVENT, reload);
    return () => window.removeEventListener(COUNTS_EVENT, reload);
  }, [reload]);
  const total = (counts?.approvals || 0) + (counts?.forms || 0) + (counts?.checkins || 0);

  const item = (to: string, icon: string, label: string, count?: number, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? "on" : undefined)}>
      <Icon d={icon} /><span>{label}</span>{count ? <b className="count" aria-label={`${count} waiting`}>{count}</b> : null}
    </NavLink>
  );

  return (
    <div className="shell">
      <header className="mtop">
        <button className="iconbtn" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}>
          <Icon d={I.menu} size={24} />{total > 0 && <span className="dot" aria-hidden="true" />}
        </button>
        <img src="/icons/logo.png" alt="" />
        <span className="brand">Train With Euro</span>
        <span style={{ marginLeft: "auto" }}><SyncBadge /></span>
      </header>

      <aside className={`side${open ? " open" : ""}`} aria-label="Coach menu">
        <div className="side-brand">
          <img src="/icons/logo.png" alt="" />
          <span className="brand">Train With Euro</span>
          <button className="iconbtn close" onClick={() => setOpen(false)} aria-label="Close menu"><Icon d={I.close} /></button>
        </div>
        <nav>
          {item("/coach/dashboard", I.home, "Dashboard")}
          {item("/coach/review", I.review, "Weekly review", counts?.review)}
          {item("/", I.inbox, "Approvals", counts?.approvals, true)}
          {item("/coach/clients", I.people, "Clients")}
          {item("/coach/form", I.video, "Form checks", counts?.forms)}
          {item("/coach/checkins", I.check, "Check-ins", counts?.checkins)}
          {item("/coach/photos", I.photo, "Progress photos")}
          {item("/coach/sessions", I.session, "Sessions", counts?.sessions)}
          <div className="grp">Library</div>
          {item("/coach/library", I.book, "Exercises")}
          {item("/coach/programs", I.cal, "Programs")}
          <div className="grp">History</div>
          {item("/coach/log", I.clock, "Change log")}
          {item("/coach/problems", I.alert, "Problems", counts?.problems)}
          <div className="grp">Account</div>
          {item("/coach/settings", I.gear, "Settings")}
          <button onClick={() => { setCoachTheme(other); setTheme(other); }}><Icon d={theme === "dark" ? I.sun : I.moon} /><span>{theme === "dark" ? "Light mode" : "Dark mode"}</span></button>
        </nav>
        <div className="side-foot">
          <SyncBadge />
          {store.mode === "demo" && <span className="tag" style={{ borderColor: "#fff8", color: "#fff" }}>Demo</span>}
          <div className="who"><span className="av">{me.name.slice(0, 1).toUpperCase()}</span><span className="grow">{me.name}<small>Coach</small></span></div>
          <button className="iconbtn" onClick={onSignOut} aria-label="Sign out" title="Sign out"><Icon d={I.out} /></button>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}

      <div className="shell-main">
        <main className="wrap wide">{children}</main>
      </div>
    </div>
  );
}
