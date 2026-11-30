import { useState } from "react";
import type { AppError, Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { Empty, Loading, useLoad } from "../common";
import { refreshCounts } from "./CoachShell";

/** "iPhone · Safari" from a browser's user agent */
export function deviceName(ua = ""): string {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Other";
  const br = /CriOS|Chrome\//.test(ua) && !/Edg\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Edg\//.test(ua) ? "Edge" : /Safari\//.test(ua) ? "Safari" : "app";
  return `${os} · ${br}`;
}

export interface ProblemGroup { message: string; items: AppError[]; last: string; people: string[] }

/** Same message = same problem: grouped, newest first. */
export function groupProblems(errors: AppError[], name: (id?: string) => string): ProblemGroup[] {
  const by = new Map<string, AppError[]>();
  for (const e of errors) by.set(e.message, [...(by.get(e.message) || []), e]);
  return [...by.entries()].map(([message, items]) => ({
    message, items, last: items.reduce((a, b) => (b.at > a ? b.at : a), ""),
    people: [...new Set(items.map(i => name(i.userId)))],
  })).sort((a, b) => b.last.localeCompare(a.last));
}

/** Coach → Problems: what broke on people's phones, so it can be fixed before anyone has to say. */
export default function Problems({ clients, me }: { clients: Profile[]; me?: Profile }) {
  const { data, reload } = useLoad(() => store.listErrors(), []);
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <Loading />;
  const name = (id?: string) => !id ? "Signed out" : id === me?.id ? "You" : clients.find(c => c.id === id)?.name || "Someone";
  const groups = groupProblems(data, name);
  if (!groups.length) return <Empty>Nothing's broken. When something goes wrong on someone's phone, it shows up here with the page, the phone and the error, so it can be fixed.</Empty>;
  const clear = async (ids: string[]) => { await store.clearErrors(ids); reload(); refreshCounts(); };
  return (
    <div className="stack">
      <div className="row">
        <p className="small mute grow" style={{ margin: 0 }}>{data.length} report{data.length === 1 ? "" : "s"}, {groups.length} problem{groups.length === 1 ? "" : "s"}. Send these to Claude to fix; clear them once they're fixed.</p>
        <button className="btn ghost small" onClick={() => clear(data.map(e => e.id))}>Clear all</button>
      </div>
      {groups.map(g => {
        const e = g.items.find(i => i.at === g.last) || g.items[0];
        const isOpen = open === g.message;
        return (
          <div key={g.message} className="card flat">
            <div className="row">
              <span className="tag warn">{g.items.length}×</span>
              <b className="grow" style={{ wordBreak: "break-word" }}>{g.message}</b>
            </div>
            <p className="small mute" style={{ margin: "6px 0 0" }}>
              Last {new Date(g.last).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              {" · "}{g.people.join(", ")}{e.page ? ` · on ${e.page}` : ""}{e.device ? ` · ${deviceName(e.device)}` : ""}{e.version ? ` · version ${e.version}` : ""}
            </p>
            <div className="row" style={{ marginTop: 8 }}>
              {e.stack && <button className="link small" onClick={() => setOpen(isOpen ? null : g.message)}>{isOpen ? "Hide details" : "Details"}</button>}
              <button className="link small" onClick={() => clear(g.items.map(i => i.id))}>Mark fixed</button>
            </div>
            {isOpen && e.stack && <pre className="small" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", margin: "8px 0 0", maxHeight: 240, overflow: "auto" }}>{e.stack}</pre>}
          </div>
        );
      })}
    </div>
  );
}
