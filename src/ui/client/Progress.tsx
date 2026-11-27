import { Link } from "react-router-dom";
import type { Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { Empty, Err, Loading, Spark, useLoad } from "../common";

export default function Progress({ me }: { me: Profile }) {
  const { data, error } = useLoad(async () => {
    const [workouts, sessions, settings] = await Promise.all([store.listWorkouts(me.id), store.listSessions(me.id), store.getSettings(me.id)]);
    return { workouts, sessions, settings };
  }, [me.id]);
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;

  const weeks = Math.max(0, ...data.workouts.map(w => w.week));
  // best weight per exercise per week (by exercise name, so swaps and new weeks line up)
  const best = new Map<string, (number | null)[]>();
  const reps = new Map<string, number>();
  for (const s of data.sessions) {
    const w = data.workouts.find(x => x.id === s.workoutId);
    if (!w) continue;
    for (const rx of s.blocks.flatMap(b => b.items)) {
      if (rx.warmup) continue;
      const top = Math.max(...(s.logs[rx.id] || []).map(l => l?.weight ?? -1));
      if (top < 0) continue;
      const arr = best.get(rx.name) || Array(weeks).fill(null);
      arr[w.week - 1] = Math.max(arr[w.week - 1] ?? 0, top);
      best.set(rx.name, arr);
      reps.set(rx.name, (reps.get(rx.name) || 0) + (s.logs[rx.id] || []).filter(l => l?.reps != null).length);
    }
  }
  const done = data.sessions.filter(s => s.done).length;

  return (
    <div>
      <div className="hero">
        <Link to="/" className="link">← Back</Link>
        <h1 style={{ marginTop: 12 }}>Progress</h1>
        <p className="mute">{done} workout{done === 1 ? "" : "s"} done</p>
      </div>
      {best.size === 0 ? <Empty>Log a few sets and your progress shows up here.</Empty> : (
        <div className="stack">
          {[...best.entries()].map(([name, arr]) => {
            const vals = arr.filter((v): v is number => v != null);
            const first = vals[0], last = vals[vals.length - 1];
            return (
              <div key={name} className="card flat">
                <div className="row">
                  <h3 className="grow">{name}</h3>
                  <b>{last} {data.settings.units}</b>
                </div>
                <p className="small mute" style={{ margin: "2px 0 6px" }}>
                  {vals.length > 1 ? `${first} → ${last} ${data.settings.units} · ` : ""}{reps.get(name)} sets logged
                </p>
                <Spark values={arr} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
