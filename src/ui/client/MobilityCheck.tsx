import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { ClientSettings, MobilityCheck, Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { CHECK_EVERY_DAYS, TESTS, checkState, compareChecks, fmtResult, fromCm, keysOf, latest, lengthUnit, newCheck, sitRiseScore, toCm, type MobilityTest } from "../../lib/mobility";
import { notify } from "../../lib/push";
import { addDays, fmtDate, fromYmd } from "../../lib/util";
import { Err, Loading, useLoad } from "../common";
import MobilityTable from "../MobilityTable";

const laterKey = "twe-mobility-later";
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };

/** Home-screen card: shows when the first check (the starting point) or the 8-week check is due. */
export function MobilityCard({ me, settings }: { me: Profile; settings: ClientSettings }) {
  const { data } = useLoad(() => store.listMobilityChecks(me.id).catch(() => [] as MobilityCheck[]), [me.id]);
  const [hidden, setHidden] = useState(() => Number(ls.get(laterKey) || 0) > Date.now());
  if (!data || hidden) return null;
  const st = checkState(data, settings);
  if (st.state !== "baseline" && st.state !== "due") return null;
  return (
    <div className="card flat" style={{ marginTop: 12 }}>
      <Link to="/mobility" className="tap row" style={{ textDecoration: "none" }}>
        <div className="grow">
          <div className="eyebrow">{st.state === "baseline" ? "Your starting point" : "Every 8 weeks"} · 5 min</div>
          <h3 style={{ marginTop: 4 }}>Mobility check</h3>
          <div className="small mute">{st.state === "baseline" ? "5 quick tests, so you can see your range change." : "See how your range has changed."}</div>
        </div>
        <span className="btn small">Start</span>
      </Link>
      <button className="link small" style={{ marginTop: 6 }} onClick={() => { ls.set(laterKey, String(Date.now() + 3 * 864e5)); setHidden(true); }}>Later</button>
    </div>
  );
}

/** The check itself: one test per screen, then the results next to last time's. */
export default function MobilityCheckPage({ me }: { me: Profile }) {
  const { data, error } = useLoad(async () => {
    const [checks, settings] = await Promise.all([store.listMobilityChecks(me.id), store.getSettings(me.id)]);
    return { checks, settings };
  }, [me.id]);
  const [step, setStep] = useState(-1); // -1 intro, 0..n-1 tests, n summary
  const [check, setCheck] = useState<MobilityCheck>(() => newCheck(me.id));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [sr, setSr] = useState<SR>(SR0);
  useEffect(() => { window.scrollTo(0, 0); }, [step, saved]);
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  const units = data.settings.units;
  const last = latest(data.checks);
  const set = (k: string, v: number | undefined) => setCheck(c => {
    const results = { ...c.results };
    if (v == null || Number.isNaN(v)) delete results[k]; else results[k] = v;
    return { ...c, results };
  });

  if (saved) {
    const all = [...data.checks.filter(c => c.id !== check.id), check];
    const cmp = last ? compareChecks(last, check) : null;
    return (
      <div>
        <div className="hero"><Link to="/" className="link">← Home</Link></div>
        <div className="card dark center">
          <div style={{ fontSize: 40 }}>✓</div>
          <h2>{last ? "Check saved" : "Starting point saved"}</h2>
          <p className="mute" style={{ margin: "6px 0 0" }}>
            {cmp ? (cmp.better ? `${cmp.better} result${cmp.better === 1 ? "" : "s"} better than last time.` : "Holding steady. Range comes back to the ones who keep showing up.")
              : "Every 8 weeks you'll see how far you've come."}
          </p>
        </div>
        <div className="card flat" style={{ marginTop: 12 }}><MobilityTable checks={all} units={units} /></div>
        <p className="small mute center">Next check: {fmtDate(addDays(fromYmd(check.date), CHECK_EVERY_DAYS), { month: "short", day: "numeric" })}. Euro sees your results.</p>
        <Link to="/" className="btn block">Home</Link>
      </div>
    );
  }

  if (step === -1) {
    return (
      <div>
        <div className="hero">
          <Link to="/" className="link">← Back</Link>
          <div className="eyebrow" style={{ marginTop: 12 }}>{last ? `Last one: ${fmtDate(fromYmd(last.date), { month: "short", day: "numeric" })}` : "Your starting point"}</div>
          <h1 style={{ marginTop: 4 }}>Mobility check</h1>
          <p className="mute" style={{ margin: "6px 0 0" }}>5 quick tests, about 5 minutes. No warm-up needed, no forcing it: we want where you are today, not your best day.</p>
        </div>
        <div className="card flat stack">
          <b>You'll need</b>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>A wall</li>
            <li>A tape measure or ruler (for the ankle test)</li>
            <li>A bit of floor space, barefoot is best</li>
          </ul>
        </div>
        <button className="btn block" style={{ marginTop: 16 }} onClick={() => setStep(0)}>Start</button>
      </div>
    );
  }

  if (step < TESTS.length) {
    const t = TESTS[step];
    const answered = keysOf(t).every(k => check.results[k] != null);
    return (
      <div>
        <div className="hero">
          <div className="row">
            <button className="link" onClick={() => setStep(step - 1)}>← Back</button>
            <span className="grow" />
            <div className="mc-dots" aria-label={`Test ${step + 1} of ${TESTS.length}`}>{TESTS.map((_, i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
          </div>
          <div className="eyebrow" style={{ marginTop: 12 }}>Test {step + 1} of {TESTS.length} · {t.area}</div>
          <h1 style={{ marginTop: 4 }}>{t.name}</h1>
        </div>
        <div className="mc-step">
          <ol className="mc-how">{t.how.map((h, i) => <li key={i}>{h}</li>)}</ol>
          <TestInput t={t} check={check} units={units} last={last} set={set} sr={sr} setSr={setSr} />
          <button className="btn block" disabled={!answered} onClick={() => setStep(step + 1)}>{step === TESTS.length - 1 ? "See my results" : "Next"}</button>
          <button className="link" onClick={() => { keysOf(t).forEach(k => set(k, undefined)); if (t.kind === "score") setSr(SR0); setStep(step + 1); }}>Skip this one</button>
        </div>
      </div>
    );
  }

  // summary
  const done = TESTS.filter(t => keysOf(t).some(k => check.results[k] != null)).length;
  const save = async () => {
    setBusy(true); setSaveErr(null);
    try {
      await store.addMobilityCheck(check);
      await store.addLog({ clientId: me.id, by: "client", text: `Mobility check · ${TESTS.filter(t => keysOf(t).some(k => check.results[k] != null)).map(t => `${t.name} ${keysOf(t).map(k => fmtResult(t, check.results[k], units)).join(" / ")}`).join(" · ")}` });
      notify("coach", `${me.name.split(" ")[0]} did their mobility check`, last ? "Results next to last time are on their page." : "Their starting point is in.", `/client/${me.id}`);
      setSaved(true);
    } catch (e: any) { setSaveErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="hero">
        <button className="link" onClick={() => setStep(TESTS.length - 1)}>← Back</button>
        <h1 style={{ marginTop: 12 }}>Your results</h1>
        <p className="mute" style={{ margin: "6px 0 0" }}>{done} of {TESTS.length} tests{last ? ", next to last time" : ""}.</p>
      </div>
      <div className="card flat"><MobilityTable checks={[...data.checks, check]} units={units} /></div>
      <label className="f" style={{ marginTop: 14 }}>Anything Euro should know?
        <textarea value={check.note || ""} onChange={e => setCheck(c => ({ ...c, note: e.target.value || undefined }))} placeholder="e.g. left hip felt tight, didn't sleep well" />
      </label>
      {saveErr && <p className="small" style={{ color: "var(--warn)" }}>{saveErr}</p>}
      <button className="btn block" disabled={busy || !done} onClick={save}>{busy ? "Saving…" : "Save"}</button>
    </div>
  );
}

function TestInput({ t, check, units, last, set, sr, setSr }: {
  t: MobilityTest; check: MobilityCheck; units: "kg" | "lb"; last?: MobilityCheck; set: (k: string, v: number | undefined) => void;
  sr: SR; setSr: (s: SR) => void;
}) {
  const lastTxt = (k: string) => last?.results[k] != null ? `Last time: ${fmtResult(t, last.results[k], units)}` : null;
  if (t.kind === "length") {
    const u = lengthUnit(units);
    return (
      <div className="stack">
        <div className="mc-sides">
          {keysOf(t).map(k => {
            const cur = check.results[k];
            return (
              <label key={k} className="f">{k.endsWith(".L") ? "Left foot forward" : "Right foot forward"} ({u})
                <input type="number" inputMode="decimal" min={0} max={units === "kg" ? 30 : 12} step={0.5}
                  value={cur == null ? "" : fromCm(cur, units)}
                  onChange={e => set(k, e.target.value === "" ? undefined : toCm(Math.max(0, Number(e.target.value)), units))} />
                {lastTxt(k) && <span className="small mute">{lastTxt(k)}</span>}
              </label>
            );
          })}
        </div>
        <p className="small mute" style={{ margin: 0 }}>Most people land between {units === "kg" ? "5 and 15 cm" : "2 and 6 in"}. A side that's {units === "kg" ? "2 cm" : "an inch"} or more behind is worth knowing about.</p>
      </div>
    );
  }
  if (t.kind === "level") {
    const cur = check.results[t.id];
    return (
      <div className="mc-levels" role="group" aria-label={t.name}>
        {t.levels!.map((l, i) => (
          <button key={i} className="mc-level" aria-pressed={cur === i} onClick={() => set(t.id, i)}>
            <span className="n">{i + 1}</span><span className="grow">{l}</span>
          </button>
        ))}
        {lastTxt(t.id) && <span className="small mute">{lastTxt(t.id)}</span>}
      </div>
    );
  }
  return <SitRise sr={sr} setSr={setSr} lastTxt={lastTxt(t.id)} onChange={v => set(t.id, v)} />;
}

type SR = { down: number; up: number; wobble: boolean; touched: boolean };
const SR0: SR = { down: 0, up: 0, wobble: false, touched: false };

/** Sit to stand: count the supports going down and coming up; the score works itself out. */
function SitRise({ sr, setSr, lastTxt, onChange }: { sr: SR; setSr: (s: SR) => void; lastTxt: string | null; onChange: (v: number) => void }) {
  const change = (p: Partial<SR>) => { const next = { ...sr, ...p, touched: true }; setSr(next); onChange(sitRiseScore(next.down, next.up, next.wobble)); };
  const counter = (label: string, k: "down" | "up") => (
    <div className="row">
      <span className="grow">{label}</span>
      <div className="mc-count">
        <button className="btn ghost small" aria-label={`${label}: one less`} disabled={sr[k] <= 0} onClick={() => change({ [k]: sr[k] - 1 })}>−</button>
        <b>{sr[k]}</b>
        <button className="btn ghost small" aria-label={`${label}: one more`} disabled={sr[k] >= 5} onClick={() => change({ [k]: sr[k] + 1 })}>+</button>
      </div>
    </div>
  );
  return (
    <div className="card flat stack">
      {counter("Supports going down", "down")}
      {counter("Supports coming up", "up")}
      <label className="switch small"><input type="checkbox" checked={sr.wobble} onChange={e => change({ wobble: e.target.checked })} /> I lost my balance a bit</label>
      <div className="row">
        <span className="grow small mute">Score (10 = no help at all)</span>
        <b style={{ fontSize: 22 }}>{sr.touched ? sitRiseScore(sr.down, sr.up, sr.wobble) : "–"}</b>
      </div>
      {!sr.touched && <button className="btn ghost small" onClick={() => change({})}>No help needed: 10</button>}
      {lastTxt && <span className="small mute">{lastTxt}</span>}
    </div>
  );
}
