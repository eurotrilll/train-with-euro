/* ---------- Train With Euro · "download their data" ----------
   Everything the app holds about one client, in one file: for the privacy policy's promise
   (see it, get a copy) and for the coach's own records before deleting someone. */
import { store } from "./store";

export async function exportClientData(clientId: string): Promise<Record<string, unknown>> {
  const soft = <T,>(p: Promise<T>, d: T) => p.catch(() => d);
  const [profiles, settings, programs, workouts, sessions, suggestions, log, formChecks, activities, checkins, mobility] = await Promise.all([
    soft(store.listClients(), []), store.getSettings(clientId), store.listPrograms(clientId), store.listWorkouts(clientId), store.listSessions(clientId),
    soft(store.listSuggestions({ clientId }), []), soft(store.listLog(clientId), []), soft(store.listFormChecks(clientId), []),
    soft(store.listActivities(clientId), []), soft(store.listCheckins({ clientId }), []), soft(store.listMobilityChecks(clientId), []),
  ]);
  const me = await soft(store.me(), null);
  const profile = profiles.find(p => p.id === clientId) || (me?.id === clientId ? me : undefined);
  return {
    exported: new Date().toISOString(),
    app: "Train With Euro (trainwitheuro.app)",
    note: "Everything Train With Euro holds for this person. Weights are in the units under settings.units.",
    profile, settings, programs, workouts, sessions, checkins, activities, mobilityChecks: mobility, suggestions, changeLog: log, formChecks,
  };
}

/** "Train With Euro - Alex Smith - 2026-11-30.json" */
export const exportFileName = (name: string) =>
  `Train With Euro - ${(name || "client").replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "client"} - ${new Date().toISOString().slice(0, 10)}.json`;

/** Save a file on this device (phones open the share sheet or a preview). */
export function downloadJson(fileName: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = fileName; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
