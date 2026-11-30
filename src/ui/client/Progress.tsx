import { Link, useSearchParams } from "react-router-dom";
import type { Activity, Booking, CheckIn, ClientSettings, MobilityCheck, Profile, Session, Workout } from "../../lib/types";
import { store } from "../../lib/store";
import { adherence } from "../../lib/adherence";
import { checkState } from "../../lib/mobility";
import { sessionStats } from "../../lib/sessions";
import { proteinGoal } from "../../lib/checkin";
import { bodySummary, liftProgress, rangeHeadline, strengthHeadline, type LiftProgress } from "../../lib/progress";
import { warmupDays, warmupStreak } from "../../lib/warmup";
import { addDays, fmtDate, fromYmd, ymd } from "../../lib/util";
import { Empty, Err, Loading, Spark, useLoad } from "../common";
import MobilityTable from "../MobilityTable";
import { fmtMins } from "./Activities";

type Lane = "strength" | "range" | "body";
const LANES: Lane[] = ["strength", "range", "body"];

/** One Progress screen, three lanes: Strength, Range, Body & habits. A headline number on each. */
export default function Progress({ me }: { me: Profile }) {
  const { data, error } = useLoad(async () => {
    const since = ymd(addDays(new Date(), -27));
    const [programs, workouts, sessions, settings, checks, checkins, activities, bookings] = await Promise.all([
      store.listPrograms(me.id), store.listWorkouts(me.id), store.listSessions(me.id), store.getSettings(me.id),
      store.listMobilityChecks(me.id).catch(() => [] as MobilityCheck[]),
      store.listCheckins({ clientId: me.id, since: ymd(addDays(new Date(), -365)) }).catch(() => [] as CheckIn[]),
      store.listActivities(me.id, since).catch(() => [] as Activity[]),
      store.listBookings({ clientId: me.id, from: since }).catch(() => [] as Booking[]),
    ]);
    return { programs, workouts, sessions, settings, checks, checkins, activities, bookings };
  }, [me.id]);
  const [params, setParams] = useSearchParams();
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;

  const lane: Lane = LANES.includes(params.get("lane") as Lane) ? params.get("lane") as Lane : "strength";
  const unit = data.settings.units;
  const lifts = liftProgress(data.sessions, data.workouts);
  const done = data.sessions.filter(s => s.done).sort((a, b) => b.date.localeCompare(a.date));
  const program = data.programs[data.programs.length - 1];
  const a = adherence(program, data.workouts, data.sessions, new Date(), data.bookings);
  const sess = sessionStats(data.bookings);
  const body = bodySummary(data.checkins);

  const sH = strengthHeadline(lifts);
  const rH = rangeHeadline(data.checks);
  const bH = body.change != null
    ? { value: `${body.change > 0 ? "+" : body.change < 0 ? "−" : ""}${Math.abs(body.change)} ${unit}`, caption: `body weight since ${fmtDate(fromYmd(body.since!), { month: "short", day: "numeric" })}` }
    : a.pct != null ? { value: `${a.pct}%`, caption: "workouts done, last 4 weeks" } : { value: "–", caption: "fills in as you check in" };

  const tiles: { k: Lane; label: string; h: { value: string; caption: string } }[] = [
    { k: "strength", label: "Strength", h: sH },
    { k: "range", label: "Range", h: rH },
    { k: "body", label: "Body & habits", h: bH },
  ];

  return (
    <div>
      <div className="hero">
        <Link to="/" className="link">← Back</Link>
        <h1 style={{ marginTop: 12 }}>Progress</h1>
        <p className="mute" style={{ margin: "4px 0 0" }}>{done.length} workout{done.length === 1 ? "" : "s"} done</p>
      </div>

      <div className="lanes" role="tablist" aria-label="Progress">
        {tiles.map(t => (
          <button key={t.k} role="tab" id={`lane-${t.k}`} aria-selected={lane === t.k} aria-controls="lane-panel" className="lane"
            onClick={() => setParams(t.k === "strength" ? {} : { lane: t.k }, { replace: true })}>
            <span className="lane-l">{t.label}</span>
            <b>{t.h.value}</b>
            <span className="lane-c">{t.h.caption}</span>
          </button>
        ))}
      </div>

      <div id="lane-panel" role="tabpanel" aria-labelledby={`lane-${lane}`} style={{ marginTop: 16 }}>
        {lane === "strength" && <StrengthLane lifts={lifts} done={done} workouts={data.workouts} unit={unit} />}
        {lane === "range" && <RangeLane checks={data.checks} settings={data.settings} />}
        {lane === "body" && <BodyLane settings={data.settings} body={body} a={a} hasProgram={!!program} activities={data.activities} checkins={data.checkins} sess={sess} />}
      </div>
    </div>
  );
}

function StrengthLane({ lifts, done, workouts, unit }: { lifts: LiftProgress[]; done: Session[]; workouts: Workout[]; unit: string }) {
  const wById = new Map(workouts.map(w => [w.id, w]));
  return (
    <div className="stack">
      {lifts.length === 0 ? <Empty>Log a few sets and your strength shows up here.</Empty> : (
        <>
          <p className="small mute" style={{ margin: 0 }}>“Est. max” is what you could likely lift once, worked out from your best set. It goes up when you add weight or reps. Reps with the range cut short don't count toward records.</p>
          {lifts.map(l => (
            <div key={l.name} className="card flat">
              <div className="row">
                <h3 className="grow">{l.name}</h3>
                {l.prThisWeek && <span className="tag ok">PR</span>}
              </div>
              <div className="stat3">
                <div><b>{l.heaviest} {unit}</b><span>Heaviest</span></div>
                <div><b>{l.best ?? "—"}{l.best ? " " + unit : ""}</b><span>Est. max</span></div>
                <div><b>{l.pct != null ? `${l.pct >= 0 ? "+" : ""}${l.pct}%` : "—"}</b><span>Since start</span></div>
              </div>
              <Spark values={l.byWeek} />
            </div>
          ))}
        </>
      )}
      {done.length > 0 && (
        <>
          <h2 style={{ marginTop: 16 }}>Recent workouts</h2>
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
        </>
      )}
    </div>
  );
}

function RangeLane({ checks, settings }: { checks: MobilityCheck[]; settings: ClientSettings }) {
  const st = checkState(checks, settings);
  if (!checks.length) {
    if (st.state === "off") return <Empty>Euro hasn't switched on the mobility check for you.</Empty>;
    return (
      <Link to="/mobility" className="card flat tap row">
        <div className="grow"><h3>Take your first mobility check</h3><div className="small mute">5 quick tests, about 5 minutes. Every 8 weeks you'll see your range change here.</div></div>
        <span className="btn small">Start</span>
      </Link>
    );
  }
  return (
    <div className="card flat">
      <MobilityTable checks={checks} units={settings.units} />
      <div className="row" style={{ marginTop: 10 }}>
        <span className="grow small mute">{st.state === "ok" ? `Next check: ${fmtDate(st.next, { month: "short", day: "numeric" })}` : st.state === "due" ? "Your 8-week check is due." : ""}</span>
        {st.state === "due" && <Link to="/mobility" className="btn small">Do it now</Link>}
      </div>
    </div>
  );
}

function BodyLane({ settings, body, a, hasProgram, activities, checkins, sess }: {
  settings: ClientSettings; body: ReturnType<typeof bodySummary>; a: ReturnType<typeof adherence>; hasProgram: boolean; activities: Activity[]; checkins: CheckIn[];
  sess: { due: number; attended: number };
}) {
  const unit = settings.units;
  const streak = warmupStreak();
  const wk = new Set(Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), -i))));
  const warm7 = warmupDays().filter(d => wk.has(d)).length;
  const outside = activities.reduce((n, x) => n + x.minutes, 0);
  const goal = settings.weightGoal ? { lose: "Goal: lose", gain: "Goal: gain", maintain: "Goal: hold steady" }[settings.weightGoal] : null;
  return (
    <div className="stack">
      <div className="card flat">
        <h3>Showing up</h3>
        <div className="stat3">
          <div><b>{hasProgram ? `${a.weekDone}/${a.weekTotal}` : "–"}</b><span>Workouts this week</span></div>
          <div><b>{a.pct == null ? "—" : a.pct + "%"}</b><span>Last 4 weeks</span></div>
          <div><b>{streak > 1 ? streak : warm7}</b><span>{streak > 1 ? "Warm-up days in a row" : "Warm-ups, last 7 days"}</span></div>
        </div>
        {sess.due > 0 && <p className="small" style={{ margin: "8px 0 0" }}><b>{sess.attended} of {sess.due}</b> sessions with Euro attended in the last 4 weeks (counted in the 4-week number).</p>}
        {outside > 0 && <p className="small mute" style={{ margin: "8px 0 0" }}>Plus {fmtMins(outside)} outside the gym in the last 4 weeks.</p>}
      </div>

      <div className="card flat">
        <div className="row"><h3 className="grow">Body weight</h3>{goal && <span className="tag">{goal}</span>}</div>
        {body.lastWeight != null ? (
          <>
            <div className="stat3">
              <div><b>{body.lastWeight} {unit}</b><span>Latest</span></div>
              <div><b>{body.change != null ? `${body.change > 0 ? "+" : body.change < 0 ? "−" : ""}${Math.abs(body.change)}` : "—"}</b><span>Since {fmtDate(fromYmd(body.since!), { month: "short", day: "numeric" })}</span></div>
              <div><b>{body.weights.filter(w => w != null).length}</b><span>Weigh-ins</span></div>
            </div>
            <Spark values={body.weights} />
          </>
        ) : <p className="small mute" style={{ margin: "6px 0 0" }}>Add your weight in the weekly check-in and the trend shows here. Same day, same time, each week.</p>}
      </div>

      <div className="card flat">
        <h3>Habits</h3>
        {checkins.length ? (
          <div className="stat3">
            <div><b>{body.proteinAvg ?? "—"}<small style={{ fontSize: 12 }}>/7</small></b><span>Protein days{(() => { const g = proteinGoal(settings, checkins); return g ? ` (${g.grams} g)` : ""; })()}, avg</span></div>
            <div><b>{body.sleepAvg ?? "—"}<small style={{ fontSize: 12 }}>/5</small></b><span>Sleep, avg</span></div>
            <div><b>{body.energyAvg ?? "—"}<small style={{ fontSize: 12 }}>/5</small></b><span>Energy, avg</span></div>
          </div>
        ) : <p className="small mute" style={{ margin: "6px 0 0" }}>Your weekly check-in fills this in: protein, sleep and energy, averaged over the last 4 weeks.</p>}
      </div>
    </div>
  );
}
