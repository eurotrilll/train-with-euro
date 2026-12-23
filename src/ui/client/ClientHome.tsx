import { useState } from "react";
import { Link } from "react-router-dom";
import type { Profile, Session, Workout } from "../../lib/types";
import { store } from "../../lib/store";
import { fmtDate, programPos, workoutDate } from "../../lib/util";
import { Err, Loading, useLoad } from "../common";
import ActivityCard from "./Activities";
import NotifyPrompt from "./NotifyPrompt";
import IntakeCard from "./IntakeCard";
import { WarmupCard } from "./DailyWarmup";
import WeeklyCheckin from "./CheckIn";
import { MobilityCard } from "./MobilityCheck";
import { ClientSessionsCard } from "../Sessions";

export default function ClientHome({ me }: { me: Profile }) {
  const { data, error } = useLoad(async () => {
    const [programs, workouts, sessions, settings] = await Promise.all([
      store.listPrograms(me.id), store.listWorkouts(me.id), store.listSessions(me.id), store.getSettings(me.id),
    ]);
    return { programs, workouts, sessions, settings };
  }, [me.id]);
  const [weekSel, setWeekSel] = useState<number | null>(null);

  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  const program = data.programs[data.programs.length - 1];
  if (!program) return (
    <>
      <div className="hero"><h1>Hi {me.name.split(" ")[0]}</h1></div>
      <IntakeCard me={me} />
      <ClientSessionsCard me={me} settings={data.settings} />
      <MobilityCard me={me} settings={data.settings} />
      <WarmupCard />
      <ActivityCard me={me} settings={data.settings} />
    </>
  );

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const pos = programPos(program.startDate, program.weeks, today);
  const week = weekSel ?? pos?.week ?? (today < workoutDate(program.startDate, 1, 1) ? 1 : program.weeks);
  const ws = data.workouts.filter(w => w.programId === program.id);
  const sessOf = (w: Workout): Session | undefined => data.sessions.find(s => s.workoutId === w.id);
  const thisWeek = ws.filter(w => w.week === week).sort((a, b) => a.day - b.day);
  const next = ws.filter(w => !sessOf(w)?.done && workoutDate(program.startDate, w.week, w.day) >= today)
    .sort((a, b) => a.week - b.week || a.day - b.day)[0];
  const todays = ws.find(w => pos && w.week === pos.week && w.day === pos.day);

  const dueNow = pos ? ws.filter(w => w.week === pos.week) : [];
  const doneNow = dueNow.filter(w => sessOf(w)?.done).length;

  return (
    <div>
      <div className="hero">
        <div className="eyebrow">{program.title}</div>
        <h1>Hi {me.name.split(" ")[0]}</h1>
        <p className="mute" style={{ margin: "6px 0 0" }}>{pos ? `Week ${pos.week} of ${program.weeks}` : today < workoutDate(program.startDate, 1, 1) ? `Starts ${fmtDate(workoutDate(program.startDate, 1, 1))}` : "Program finished"}</p>
        {pos && dueNow.length > 0 && (
          <div className="wkdone">
            <b>{doneNow === dueNow.length ? `All ${doneNow} workout${doneNow === 1 ? "" : "s"} done this week` : `${doneNow} of ${dueNow.length} workout${dueNow.length === 1 ? "" : "s"} done this week`}</b>
            <div className="segs" aria-hidden="true">{dueNow.map((w, i) => <i key={w.id} className={i < doneNow ? "on" : ""} />)}</div>
          </div>
        )}
      </div>

      {(todays || next) && (() => {
        const w = todays && !sessOf(todays)?.done ? todays : next;
        if (!w) return null;
        const isToday = w === todays;
        return (
          <Link to={`/w/${w.id}`} className="card dark tap" style={{ marginTop: 8 }}>
            <div className="eyebrow" style={{ color: "#bdb9b1" }}>{isToday ? "Today" : "Next · " + fmtDate(workoutDate(program.startDate, w.week, w.day))}</div>
            <h2 style={{ marginTop: 6 }}>{w.title}</h2>
            <p className="mute small" style={{ margin: "6px 0 14px" }}>About {w.minutes} min · {(() => {
              const items = w.blocks.flatMap(b => b.items);
              const runs = items.filter(i => i.kind === "cardio").length, lifts = items.filter(i => !i.warmup && i.kind !== "cardio").length;
              return [lifts ? `${lifts} exercise${lifts === 1 ? "" : "s"}` : null, runs ? `${runs} run${runs === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ") || "Mobility and drills";
            })()}</p>
            <span className="btn" style={{ background: "#fff", color: "var(--ink)", borderColor: "#fff" }}>{sessOf(w)?.readiness ? "Continue" : "Start"} →</span>
          </Link>
        );
      })()}

      {(() => {
        // workouts in the 7 days ending today, for the check-in summary
        const wkFrom = new Date(today); wkFrom.setDate(wkFrom.getDate() - 6);
        const inWk = ws.filter(w => { const d = workoutDate(program.startDate, w.week, w.day); return d >= wkFrom && d <= today; });
        return <WeeklyCheckin me={me} settings={data.settings} workoutsDone={inWk.filter(w => sessOf(w)?.done).length} workoutsDue={inWk.length} />;
      })()}
      <ClientSessionsCard me={me} settings={data.settings} />
      <MobilityCard me={me} settings={data.settings} />

      <div className="row" style={{ marginTop: 24 }}>
        <h3 className="grow">Week {week}</h3>
        <button className="btn ghost small" disabled={week <= 1} onClick={() => setWeekSel(week - 1)} aria-label="Previous week">←</button>
        <button className="btn ghost small" disabled={week >= program.weeks} onClick={() => setWeekSel(week + 1)} aria-label="Next week">→</button>
      </div>
      <div className="week" style={{ marginTop: 10 }}>
        {Array.from({ length: 7 }, (_, i) => {
          const d = workoutDate(program.startDate, week, i + 1);
          const w = thisWeek.find(x => x.day === i + 1);
          const done = w && sessOf(w)?.done;
          return (
            <div key={i} className={`d${w ? " has" : ""}${done ? " done" : ""}${d.getTime() === today.getTime() ? " today" : ""}`}>
              {fmtDate(d, { weekday: "narrow" })}<b>{d.getDate()}</b>
            </div>
          );
        })}
      </div>

      <div className="stack" style={{ marginTop: 14 }}>
        {thisWeek.map(w => {
          const s = sessOf(w), d = workoutDate(program.startDate, w.week, w.day);
          const missed = !s?.done && d < today;
          return (
            <Link key={w.id} to={`/w/${w.id}`} className="card flat tap row">
              <div className="grow">
                <div className="eyebrow">{fmtDate(d)}</div>
                <h3 style={{ marginTop: 4 }}>{w.title}</h3>
              </div>
              {s?.done ? <span className="tag dark">Done</span> : missed ? <span className="tag warn">Missed</span> : <span className="tag">To do</span>}
            </Link>
          );
        })}
      </div>

      <WarmupCard />
      <ActivityCard me={me} settings={data.settings} />
      <NotifyPrompt me={me} />
    </div>
  );
}
