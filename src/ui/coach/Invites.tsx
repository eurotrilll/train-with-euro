import { useState } from "react";
import type { ClientSettings, Invite } from "../../lib/types";
import { inviteLink, store } from "../../lib/store";
import { nextMonday, parseProgram } from "../../lib/library";
import { fmtDate, fromYmd } from "../../lib/util";
import { useLoad } from "../common";
import { programStats, useLibrary } from "./Programs";

/** Clients page: "+ Invite client", the share card for a fresh invite, and the pending list. */
export default function Invites() {
  const { data, reload } = useLoad(() => store.listInvites(), []);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<Invite | null>(null);
  const pending = (data || []).filter(i => i.status === "pending");
  const joined = (data || []).filter(i => i.status === "accepted").slice(0, 3);
  return (
    <div className="stack">
      {!open && !fresh && <button className="btn block" onClick={() => setOpen(true)}>+ Invite client</button>}
      {open && <InviteForm onCancel={() => setOpen(false)} onCreated={inv => { setOpen(false); setFresh(inv); reload(); }} />}
      {fresh && <ShareInvite inv={fresh} onDone={() => setFresh(null)} />}
      {pending.length > 0 && (
        <div className="card flat">
          <h3>Waiting to join ({pending.length})</h3>
          <ul className="invlist">
            {pending.map(i => <PendingRow key={i.id} inv={i} onChange={reload} />)}
          </ul>
        </div>
      )}
      {joined.length > 0 && <p className="small mute" style={{ margin: 0 }}>Recently joined: {joined.map(i => `${i.name || i.email} (${fmtDate(new Date(i.acceptedAt!), { month: "short", day: "numeric" })})`).join(", ")}</p>}
    </div>
  );
}

function InviteForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (i: Invite) => void }) {
  const { data: lib } = useLibrary();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [tags, setTags] = useState("");
  const [slug, setSlug] = useState("");
  const [start, setStart] = useState(nextMonday());
  const [units, setUnits] = useState<"kg" | "lb">("lb");
  const [track, setTrack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const picked = lib?.find(x => x.slug === slug)?.p;
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const settings: Partial<ClientSettings> = {
        units: picked?.units || units,
        tags: [...new Set(tags.split(",").map(t => t.trim()).filter(Boolean))],
        ...(track ? { trackActivities: true } : {}),
      };
      let program: Invite["program"];
      if (picked) {
        const p = parseProgram(picked);
        program = { title: p.title, startDate: start, weeks: p.weeks, workouts: p.workouts };
      }
      const inv = await store.createInvite({ name: name.trim(), email: email.trim() || undefined, settings, program });
      if (inv.email && store.mode === "cloud") {
        try { await store.emailInvite(inv); (inv as Invite & { emailed?: boolean }).emailed = true; }
        catch (x: any) { (inv as Invite & { emailError?: string }).emailError = x?.message || String(x); }
      }
      onCreated(inv);
    } catch (x: any) { setErr(x?.message || String(x)); } finally { setBusy(false); }
  };
  return (
    <form className="card stack" onSubmit={go}>
      <h3>Invite a client</h3>
      <label className="f">Name <input type="text" required value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Jony Ceesay" autoComplete="off" /></label>
      <label className="f">Email <span className="small mute">(optional: we'll email them the sign-in link)</span>
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="them@email.com" autoComplete="off" />
      </label>
      <label className="f">Tags <input type="text" value={tags} onChange={e => setTags(e.target.value)} placeholder="e.g. 1:1, 3-Day" /></label>
      <label className="f">Program <span className="small mute">(optional: ready the moment they join)</span>
        <select value={slug} onChange={e => setSlug(e.target.value)}>
          <option value="">No program yet</option>
          {lib?.map(({ slug: s, p }) => { const st = programStats(p); return <option key={s} value={s}>{p.title} · {st.weeks} wk · {st.perWeek}/wk</option>; })}
        </select>
      </label>
      {picked && <label className="f">Starts <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>}
      {!picked && <label className="f">Units <select value={units} onChange={e => setUnits(e.target.value as "kg" | "lb")}><option value="lb">lb</option><option value="kg">kg</option></select></label>}
      <label className="switch"><input type="checkbox" checked={track} onChange={e => setTrack(e.target.checked)} /> Track activity outside the gym</label>
      {err && <p className="small" style={{ color: "var(--warn)", margin: 0 }}>{err}</p>}
      <div className="row">
        <button className="btn small" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create invite"}</button>
        <button type="button" className="link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

const shareText = (inv: Invite) => `${inv.name ? `Hey ${inv.name.split(" ")[0]}! ` : ""}Here's your invite to Train With Euro: ${inviteLink(inv.code)} (code ${inv.code})`;

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function ShareInvite({ inv, onDone }: { inv: Invite & { emailed?: boolean; emailError?: string }; onDone: () => void }) {
  const [msg, setMsg] = useState<string | null>(inv.emailed ? `Sign-in email sent to ${inv.email}.` : inv.emailError ? `Couldn't send the email: ${inv.emailError}` : null);
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  return (
    <div className="card stack">
      <div className="eyebrow">Invite ready</div>
      <h3>{inv.name || inv.email}</h3>
      <div className="invcode" aria-label="Invite code">{inv.code}</div>
      <input type="text" readOnly value={inviteLink(inv.code)} aria-label="Invite link" onFocus={e => e.target.select()} />
      <div className="row">
        {canShare && <button className="btn small" onClick={() => navigator.share({ title: "Train With Euro", text: shareText(inv) }).catch(() => {})}>Share…</button>}
        <button className={`btn small${canShare ? " ghost" : ""}`} onClick={async () => setMsg((await copy(shareText(inv))) ? "Copied. Paste it in a text or DM." : "Couldn't copy: select the link above instead.")}>Copy message</button>
        {inv.email && store.mode === "cloud" && !inv.emailed && <button className="btn ghost small" onClick={async () => { try { await store.emailInvite(inv); setMsg(`Sign-in email sent to ${inv.email}.`); } catch (x: any) { setMsg(x?.message || String(x)); } }}>Email it</button>}
      </div>
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
      <p className="small mute" style={{ margin: 0 }}>They open the link, enter their email and tap the sign-in link. {inv.program ? `${inv.program.title} starts ${fmtDate(fromYmd(inv.program.startDate))} and will be waiting.` : "Add their program any time after."}</p>
      <button className="link" style={{ alignSelf: "flex-start" }} onClick={onDone}>Done</button>
    </div>
  );
}

function PendingRow({ inv, onChange }: { inv: Invite; onChange: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <li>
      <div className="row">
        <div className="grow">
          <b>{inv.name || inv.email}</b>
          <div className="small mute">{[inv.email, inv.program?.title, `sent ${fmtDate(new Date(inv.createdAt), { month: "short", day: "numeric" })}`].filter(Boolean).join(" · ")}</div>
        </div>
        <span className="invcode sm">{inv.code}</span>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <button className="link small" onClick={async () => setMsg((await copy(shareText(inv))) ? "Copied" : inviteLink(inv.code))}>Copy link</button>
        {inv.email && store.mode === "cloud" && <button className="link small" onClick={async () => { try { await store.emailInvite(inv); setMsg("Email sent"); } catch (x: any) { setMsg(x?.message || String(x)); } }}>Resend email</button>}
        <button className="link small" onClick={async () => { if (!confirm(`Cancel the invite for ${inv.name || inv.email}? The link stops working.`)) return; await store.cancelInvite(inv.id); onChange(); }}>Cancel invite</button>
        {msg && <span className="small" role="status">{msg}</span>}
      </div>
    </li>
  );
}
