import type { ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";

const icon = (d: ReactNode) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const TABS = [
  { to: "/", t: "Today", i: icon(<><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 2.8v4M16 2.8v4M9 15l2.2 2.2L15.5 13" /></>) },
  { to: "/progress", t: "Progress", i: icon(<path d="M4 20V13M10 20V9M16 20v-6M22 20H2M20.5 4l-6 5.5-4-3L4 11" />) },
  { to: "/settings", t: "Settings", i: icon(<><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" /></>) },
];

/** The client's main navigation. Steps aside during a workout, warm-up or mobility check. */
export default function TabBar() {
  const { pathname } = useLocation();
  if (!TABS.some(t => t.to === pathname)) return null;
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(t => <NavLink key={t.to} to={t.to} end>{t.i}<span>{t.t}</span></NavLink>)}
    </nav>
  );
}
