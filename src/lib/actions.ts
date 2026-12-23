/* High-level actions that tie the engine to the store. */
import { COMEBACK_DAYS, applyPatch, cardioSuggestions, recoverySuggestion, describePatch, loadCall, planToday, sessionPRs, stallSuggestions, suggestionsFromSession, type PR } from "./engine";
import type { CheckIn, Patch, Readiness, Session, Suggestion, Workout } from "./types";
import { store } from "./store";
import { addDays, fromYmd, uid, workoutDate, ymd } from "./util";
import { levelSuggestions } from "./mobility";

/** Whole days since their last finished workout (not counting this one), or undefined if there's none yet. */
export function daysSinceLastWorkout(sessions: Session[], exceptWorkoutId?: string, today = new Date()): number | undefined {
  const last = sessions.filter(x => x.done && x.workoutId !== exceptWorkoutId).map(x => x.date).sort().pop();
  if (!last) return undefined;
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  return Math.round((t.getTime() - fromYmd(last).getTime()) / 864e5);
}

/** Start (or reopen) today's session for a workout, applying the readiness check. */
export async function startSession(clientId: string, w: Workout, r: Readiness | undefined): Promise<Session> {
  const existing = await store.getSession(clientId, w.id);
  if (existing && (existing.done || existing.readiness)) return existing;
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  const [s, recent, history] = await Promise.all([
    store.getSettings(clientId),
    store.listActivities(clientId, ymd(yesterday)).catch(() => []), // outside activity is optional
    store.listSessions(clientId).catch(() => [] as Session[]),
  ]);
  const daysOff = daysSinceLastWorkout(history, w.id);
  const plan = planToday(w, r, s, recent, daysOff);
  const session: Session = {
    id: existing?.id || uid(), clientId, workoutId: w.id, date: ymd(new Date()),
    readiness: r, mode: plan.mode, blocks: w.blocks, todayChanges: [], logs: existing?.logs || {}, pain: [], done: false,
    startedAt: new Date().toISOString(),
    ...(daysOff != null && daysOff >= COMEBACK_DAYS ? { comeback: daysOff } : {}),
  };
  if (plan.changes.length) {
    if (s.autoApplyToday) {
      session.blocks = plan.blocks;
      session.todayChanges = plan.changes;
      await store.addSuggestions([{
        id: uid(), clientId, createdAt: new Date().toISOString(), kind: "today",
        summary: `Today adjusted (${plan.mode}): ${w.title}`, reason: plan.changes.join("\n"),
        patches: [{ type: "today", sessionId: session.id, mode: plan.mode, blocks: plan.blocks }],
        status: "pending", autoApplied: true,
      }]);
    } else {
      session.todayChanges = plan.changes.map(c => "Asked Euro: " + c);
      await store.addSuggestions([{
        id: uid(), clientId, createdAt: new Date().toISOString(), kind: "today",
        summary: `OK today's changes? ${w.title}`, reason: plan.changes.join("\n"),
        patches: [{ type: "today", sessionId: session.id, mode: plan.mode, blocks: plan.blocks }],
        status: "pending",
      }]);
    }
    await store.addLog({ clientId, by: "engine", text: `Readiness check for ${w.title}: ${plan.changes.join("; ")}` });
  }
  await store.saveSession(session);
  return session;
}

/** Finish a session: save it and file the engine's suggestions for the coach. Returns them plus any new PRs. */
export async function finishSession(session: Session, w: Workout): Promise<{ suggestions: Suggestion[]; prs: PR[] }> {
  session.done = true;
  await store.saveSession(session);
  const [settings, all, history] = await Promise.all([
    store.getSettings(session.clientId), store.listWorkouts(session.clientId), store.listSessions(session.clientId),
  ]);
  const sugs = suggestionsFromSession(session, w, all, settings);
  // a lift that already moves up or down next week isn't also deloaded
  const moving = new Set(session.blocks.flatMap(b => b.items)
    .filter(rx => ["up", "down"].includes(loadCall(rx, session.logs[rx.id], settings, session.range?.[rx.id]).decision)).map(rx => rx.id));
  sugs.push(...stallSuggestions(session, w, all, history, settings, moving));
  sugs.push(...cardioSuggestions(session, w, all));
  // mobility: skip a level change the coach hasn't answered yet
  const waiting = new Set((await store.listSuggestions({ clientId: session.clientId, status: "pending" }).catch(() => [] as Suggestion[]))
    .filter(x => x.kind === "level").map(x => x.summary));
  sugs.push(...levelSuggestions(session, w, all, history).filter(x => !waiting.has(x.summary)));
  await store.addSuggestions(sugs);
  const prs = sessionPRs(session, history.filter(h => h.done), all);
  await store.addLog({
    clientId: session.clientId, by: "client",
    text: `Finished ${w.title} (Week ${w.week})${prs.length ? " · PR: " + prs.map(p => `${p.name} ${p.value}`).join(", ") : ""}${session.note?.trim() ? ` · Note: “${session.note.trim()}”` : ""}`,
  });
  return { suggestions: sugs, prs };
}

/** Coach approves: the patches are written into the program (or today's session). */
export async function approve(sug: Suggestion, patches: Patch[] = sug.patches): Promise<void> {
  const all = await store.listWorkouts(sug.clientId);
  const byId = new Map(all.map(w => [w.id, w]));
  const touched = new Map<string, Workout>();
  const lines: string[] = [];
  for (const p of patches) {
    if (p.type === "today") {
      const sess = (await store.listSessions(sug.clientId)).find(s => s.id === p.sessionId);
      if (sess && !sess.done && !sug.autoApplied) {
        sess.blocks = p.blocks; sess.mode = p.mode;
        sess.todayChanges = sug.reason.split("\n").map(x => "OK'd by Euro: " + x);
        await store.saveSession(sess);
      }
      lines.push(sug.autoApplied ? "Reviewed today's automatic changes" : "Approved today's changes");
      continue;
    }
    const w = touched.get(p.workoutId) || byId.get(p.workoutId);
    if (!w) continue;
    touched.set(w.id, applyPatch(w, p));
    lines.push(describePatch(p, w));
  }
  for (const w of touched.values()) await store.saveWorkout(w);
  await store.updateSuggestion({ ...sug, patches, status: "approved", decidedAt: new Date().toISOString() });
  await store.addLog({ clientId: sug.clientId, by: "coach", text: "Approved · " + (lines.join("; ") || sug.summary) });
}

export async function reject(sug: Suggestion): Promise<void> {
  await store.updateSuggestion({ ...sug, status: "rejected", decidedAt: new Date().toISOString() });
  await store.addLog({ clientId: sug.clientId, by: "coach", text: "Declined · " + sug.summary });
}

/** After a weekly check-in: if the week says "recover", file a lighter-week suggestion for the coach. */
export async function checkinFollowUp(c: CheckIn): Promise<Suggestion | null> {
  const [settings, programs, workouts, acts] = await Promise.all([
    store.getSettings(c.clientId), store.listPrograms(c.clientId), store.listWorkouts(c.clientId),
    store.listActivities(c.clientId, ymd(addDays(fromYmd(c.weekOf), -6))).catch(() => []),
  ]);
  const program = programs[programs.length - 1];
  if (!program) return null;
  const from = fromYmd(c.weekOf), to = addDays(from, 7);
  const upcoming = workouts.filter(w => w.programId === program.id)
    .filter(w => { const d = workoutDate(program.startDate, w.week, w.day); return d > from && d <= to; });
  const sug = recoverySuggestion(c.clientId, c, acts.filter(a => a.date <= c.weekOf), upcoming, settings);
  if (!sug) return null;
  await store.addSuggestions([sug]);
  await store.addLog({ clientId: c.clientId, by: "engine", text: `Check-in ${c.weekOf}: ${sug.summary}` });
  return sug;
}
