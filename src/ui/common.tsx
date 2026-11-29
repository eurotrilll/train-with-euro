import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Profile } from "../lib/types";
import { store } from "../lib/store";
import { Link } from "react-router-dom";

/** Load async data; `reload` re-runs it. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    fn().then(d => { if (live) setData(d); }).catch(e => { if (live) setError(String(e?.message || e)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick(t => t + 1), []);
  return { data, error, reload, setData };
}

type Sync = { pending: number; online: boolean; syncing: boolean; lastError?: string };
/** Live sync status (live app only; demo mode is always "saved"). */
export function useSync(): Sync {
  const [st, setSt] = useState<Sync>(() => store.syncState?.() ?? { pending: 0, online: true, syncing: false });
  useEffect(() => store.onSync?.(setSt), []);
  return st;
}

/** "Offline" / "3 waiting to sync" pill. Says nothing when all is well. */
export function SyncBadge({ dark = true }: { dark?: boolean }) {
  const st = useSync();
  if (st.online && !st.pending) return null;
  const txt = !st.online ? (st.pending ? `Offline · ${st.pending} saved on phone` : "Offline") : st.syncing ? "Syncing…" : `${st.pending} waiting to sync`;
  return (
    <button className={`syncbadge${dark ? "" : " light"}`} onClick={() => store.sync?.()} title="Everything is saved on this phone and sends when there's signal" aria-live="polite">
      <span className={`dot${st.online ? "" : " off"}`} aria-hidden="true" />{txt}
    </button>
  );
}

export function Top({ me }: { me: Profile }) {
  return (
    <header className="top">
      <div className="wrap">
        <img src="/icons/logo.png" alt="" />
        <span className="brand">Train With Euro</span>
        <span className="sp" />
        <SyncBadge />
        {store.mode === "demo" && <span className="tag" style={{ borderColor: "#fff8", color: "#fff" }}>Demo</span>}
        <Link to="/settings" className="topbtn" aria-label={`Settings for ${me.name}`}>Settings</Link>
      </div>
    </header>
  );
}

export function Chips<T extends string | number>({ value, options, onChange, label }:
  { value: T | undefined; options: { v: T; t: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(o => (
        <button key={String(o.v)} type="button" className="chip" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.t}</button>
      ))}
    </div>
  );
}

export const Loading = () => <div className="empty">Loading…</div>;
export const Err = ({ msg }: { msg: string }) => <div className="card warn"><b>Something went wrong.</b><div className="small">{msg}</div></div>;

export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }

/** Tiny line chart */
export function Spark({ values }: { values: (number | null)[] }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (pts.length < 2) return null;
  const xs = values.length - 1 || 1, ys = pts.map(p => p[1]);
  const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const d = pts.map(([i, v], k) => `${k ? "L" : "M"}${(i / xs) * 100},${44 - ((v - lo) / span) * 40}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      {pts.map(([i, v]) => <circle key={i} cx={(i / xs) * 100} cy={44 - ((v - lo) / span) * 40} r="2.2" fill="currentColor" />)}
    </svg>
  );
}
