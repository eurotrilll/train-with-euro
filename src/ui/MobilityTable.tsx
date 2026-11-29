import type { MobilityCheck } from "../lib/types";
import { TESTS, first, fmtChange, fmtResult, keysOf, latest } from "../lib/mobility";
import { fmtDate, fromYmd } from "../lib/util";

/**
 * Each test: where they are now, and how far they've come since the first check
 * (and since the one before, when there are three or more).
 */
export default function MobilityTable({ checks, units }: { checks: MobilityCheck[]; units: "kg" | "lb" }) {
  const now = latest(checks);
  if (!now) return null;
  const base = first(checks);
  const sorted = [...checks].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const prev = sorted[1];
  const showPrev = prev && prev.id !== base.id;
  const hasBase = base.id !== now.id;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="mtable">
        <thead>
          <tr>
            <th>Test</th>
            <th>{fmtDate(fromYmd(now.date), { month: "short", day: "numeric" })}</th>
            {showPrev && <th>Since last</th>}
            {hasBase && <th>Since {fmtDate(fromYmd(base.date), { month: "short", day: "numeric" })}</th>}
          </tr>
        </thead>
        <tbody>
          {TESTS.flatMap(t => keysOf(t).map(k => {
            const side = k.endsWith(".L") ? " · left" : k.endsWith(".R") ? " · right" : "";
            const vs = (c?: MobilityCheck) => fmtChange(t, c?.results[k], now.results[k], units);
            const sincePrev = showPrev ? vs(prev) : null, sinceBase = hasBase ? vs(base) : null;
            return (
              <tr key={k}>
                <th>{t.name}{side}<small>{t.area}</small></th>
                <td>{fmtResult(t, now.results[k], units)}</td>
                {showPrev && <td className={sincePrev?.dir === "up" ? "up" : sincePrev?.dir === "down" ? "down" : ""}>{sincePrev?.text ?? "–"}</td>}
                {hasBase && <td className={sinceBase?.dir === "up" ? "up" : sinceBase?.dir === "down" ? "down" : ""}>{sinceBase?.text ?? "–"}</td>}
              </tr>
            );
          }))}
        </tbody>
      </table>
    </div>
  );
}
