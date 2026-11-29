import { Link } from "react-router-dom";
import type { Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { exposures } from "../../lib/engine";
import { fmtDate, fromYmd } from "../../lib/util";
import { Empty, Err, Loading, Spark, useLoad } from "../common";
import type { ClientSettings, MobilityCheck } from "../../lib/types";
import { checkState } from "../../lib/mobility";
import MobilityTable from "../MobilityTable";

export default function Progress({ me }: { me: Profile }) {
  const { data, error } = useLoad(async () => {
    const [workouts, sessions, settings, checks] = await Promise.all([
      store.listWorkouts(me.id), store.listSessions(me.id), store.getSettings(me.id), store.listMobilityChecks(me.id).catch(() => []),
    ]);
    return { workouts, sessions, settings, checks };
  }, [me.id]);
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  const unit = data.settings.units;
  const weeks = Math.max(0, ...data.workouts.map(w => w.week));

  // every lift the client has logged, by name, so swaps and new weeks line up
  const names = [...new Set(data.sessions.flatMap(s => s.blocks.flatMap(b => b.items)
    .filter(rx => !rx.warmup && (s.logs[rx.id] || []).some(l => l?.weight != null)).map(rx => rx.name)))];
  const lifts = names.map(name => {
    const ex = exposures(name, data.sessions, data.workouts);
    const byWeek: (number | null)[] = Array(weeks).fill(null);
    for (const e of ex) {
      const v = e.best ?? e.top;
      if (v != null) byWeek[e.week - 1] = Math.max(byWeek[e.week - 1] ?? 0, v);
    }
    const bests = ex.map(e => e.best).filter((v): v is number => v != null);
    const heaviest = Math.max(...ex.map(e => e.top ?? 0));
    const first = bests[0], best = bests.length ? Math.max(...bests) : null;
    const prThisWeek = ex.length > 1 && (ex[ex.length - 1].top ?? 0) >= heaviest && (ex[ex.length - 1].top ?? 0) > Math.max(...ex.slice(0, -1).map(e => e.top ?? 0));
    return { name, ex, byWeek, heaviest, first, best, prThisWeek };
  }).sort((a, b) => b.ex.length - a.ex.length || a.name.localeCompare(b.name));

  const done = data.sessions.filter(s => s.done).sort((a, b) => b.date.localeCompare(a.date));
  const wById = new Map(data.workouts.map(w => [w.id, w]));

  return (
    <div>
      <div className="hero">
        <Link to="/" className="link">← Back</Link>
        <h1 style={{ marginTop: 12 }}>Progress</h1>
        <p className="mute">{done.length} workout{done.length === 1 ? "" : "s"} done</p>
      </div>
      <RangeSection checks={data.checks} settings={data.settings} />
      <h2 style={{ marginTop: 24, marginBottom: 10 }}>Strength</h2>
      {lifts.length === 0 ? <Empty>Log a few sets and your progress shows up here.</Empty> : (
        <div className="stack">
          <p className="small mute" style={{ margin: 0 }}>“Est. max” is what you could likely lift once, worked out from your best set. It goes up when you add weight or reps.</p>
          {lifts.map(l => (
            <div key={l.name} className="card flat">
              <div className="row">
                <h3 className="grow">{l.name}</h3>
                {l.prThisWeek && <span className="tag ok">PR</span>}
              </div>
              <div className="stat3">
                <div><b>{l.heaviest} {unit}</b><span>Heaviest</span></div>
                <div><b>{l.best ?? "—"}{l.best ? " " + unit : ""}</b><span>Est. max</span></div>
                <div><b>{l.first && l.best ? (l.best - l.first >= 0 ? "+" : "") + Math.round((l.best - l.first) * 10) / 10 : "—"}</b><span>Since start</span></div>
              </div>
              <Spark values={l.byWeek} />
            </div>
          ))}
        </div>
      )}
      {done.length > 0 && (
        <>
          <h2 style={{ marginTop: 28 }}>Recent workouts</h2>
          <div className="stack" style={{ marginTop: 10 }}>
            {done.slice(0, 12).map(s => {
              const w = wById.get(s.workoutId);
              const sets = Object.values(s.logs).flat().filter(l => l && l.reps != null).length;
              return (
                <Link key={s.id} to={`/w/${s.workoutId}`} className="card flat tap row">
                  <div className="grow">
                    <div className="eyebrow">{fmtDate(fromYmd(s.date))}{w ? ` · Week ${w.week}` : ""}</div>
                    <h3 style={{ marginTop: 4 }}>{w?.title || "Workout"}</h3>
                  </div>
                  <span className="small mute">{sets} sets</span>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/** Range: the mobility check results, and when the next one is. */
function RangeSection({ checks, settings }: { checks: MobilityCheck[]; settings: ClientSettings }) {
  const st = checkState(checks, settings);
  if (st.state === "off" && !checks.length) return null;
  return (
    <section>
      <h2 style={{ marginBottom: 10 }}>Range</h2>
      {checks.length ? (
        <div className="card flat">
          <MobilityTable checks={checks} units={settings.units} />
          <div className="row" style={{ marginTop: 10 }}>
            <span className="grow small mute">{st.state === "ok" ? `Next check: ${fmtDate(st.next, { month: "short", day: "numeric" })}` : st.state === "due" ? "Your 8-week check is due." : ""}</span>
            {st.state === "due" && <Link to="/mobility" className="btn small">Do it now</Link>}
          </div>
        </div>
      ) : (
        <Link to="/mobility" className="card flat tap row">
          <div className="grow"><h3>Take your first mobility check</h3><div className="small mute">5 quick tests. Every 8 weeks you'll see your range change here.</div></div>
          <span className="btn small">Start</span>
        </Link>
      )}
    </section>
  );
}
