import type { Balance } from "../../lib/balance";

/** Clients table: one glance. */
export function BalanceTag({ b }: { b: Balance | null }) {
  if (!b) return <span className="mute">–</span>;
  if (!b.flags.length) return <span className="tag ok">Balanced</span>;
  return <span className="tag" title={b.flags.map(f => f.text).join("\n")}>{b.flags.length} to check</span>;
}

function Pair({ label, a, b, aName, bName }: { label: string; a: number; b: number; aName: string; bName: string }) {
  const tot = a + b || 1;
  return (
    <div className="balrow">
      <span><b>{label}</b></span>
      <div>
        <div className="balbar" aria-hidden="true"><i className="a" style={{ width: (a / tot) * 100 + "%" }} /><i className="b" style={{ width: (b / tot) * 100 + "%" }} /></div>
        <div className="small mute" style={{ marginTop: 3 }}>{aName} {a} · {bName} {b} sets</div>
      </div>
    </div>
  );
}

/** Client page: the week's working sets by movement pattern, and what's light. */
export function BalancePanel({ b }: { b: Balance | null }) {
  if (!b) return null;
  const c = b.counts;
  return (
    <div className="card flat" style={{ marginBottom: 16 }}>
      <div className="row">
        <h3 className="grow">Balance · week {b.week}</h3>
        <BalanceTag b={b} />
      </div>
      <p className="small mute" style={{ margin: "4px 0 0" }}>Working sets across {b.workouts} workout{b.workouts === 1 ? "" : "s"}, by movement. Warm-ups and runs don't count.</p>
      <div className="bal">
        <Pair label="Push / pull" a={c.push} b={c.pull} aName="Push" bName="Pull" />
        <Pair label="Quads / hamstrings" a={c.quads} b={c.posterior} aName="Squat & lunge" bName="Hinge & curl" />
        <div className="balrow"><span><b>Also</b></span><span className="small">Single-leg {c.singleLeg} · side-to-side {c.sideToSide} · rotation {c.rotation} · hamstring curls {c.curls} sets</span></div>
      </div>
      {b.flags.length > 0 && (
        <ul className="balflags">
          {b.flags.map(f => <li key={f.key}><b>{f.text}</b><span>{f.fix}</span></li>)}
        </ul>
      )}
    </div>
  );
}
