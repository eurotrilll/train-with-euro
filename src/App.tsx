import { useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Profile } from "./lib/types";
import { resetDemo, store } from "./lib/store";
import { Loading, Top } from "./ui/common";
import Login from "./ui/Login";
import Join, { forgetInvite, pendingInvite } from "./ui/Join";
import ClientHome from "./ui/client/ClientHome";
import WorkoutPage from "./ui/client/WorkoutPage";
import Progress from "./ui/client/Progress";
import CoachHome from "./ui/coach/CoachHome";
import ClientDetail from "./ui/coach/ClientDetail";
import CoachShell from "./ui/coach/CoachShell";
import Settings from "./ui/Settings";
import DailyWarmup from "./ui/client/DailyWarmup";
import MobilityCheckPage from "./ui/client/MobilityCheck";

export default function App() {
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  useEffect(() => {
    const load = () => store.me().then(setMe).catch(() => setMe(null));
    load();
    return store.onAuthChange(load);
  }, []);

  const loc = useLocation();
  const [joined, setJoined] = useState<string | null>(null);
  const tried = useRef(false);
  // A client signing in picks up their invite: the code from the link (or saved on this phone),
  // or any pending invite sent to their email.
  useEffect(() => {
    if (!me || me.role !== "client" || tried.current) return;
    tried.current = true;
    const code = new URLSearchParams(loc.search).get("code") || pendingInvite() || undefined;
    store.claimInvite(code).then(async name => {
      if (code) forgetInvite();
      if (name) { setJoined(name); setMe(await store.me()); }
    }).catch(() => { /* not fatal: they can still use the app */ });
  }, [me, loc.search]);

  if (me === undefined) return <Loading />;
  if (!me) return loc.pathname === "/join" ? <Join /> : <Login />;

  const signOut = () => store.signOut();
  const demoNote = store.mode === "demo" && (
    <p className="center small mute" style={{ marginTop: 40 }}>
      Demo mode: everything is saved on this device only.{" "}
      <button className="link" onClick={() => { resetDemo(); location.href = "/"; }}>Reset demo</button>
    </p>
  );

  if (me.role === "coach") {
    return (
      <CoachShell me={me} onSignOut={signOut}>
        <Routes>
          <Route path="/" element={<CoachHome />} />
          <Route path="/coach/settings" element={<Settings me={me} onSignOut={signOut} onRenamed={setMe} />} />
          <Route path="/coach/:tab" element={<CoachHome />} />
          <Route path="/client/:id" element={<ClientDetail />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        {demoNote}
      </CoachShell>
    );
  }

  return (
    <>
      <Top me={me} />
      <main className="wrap">
        {joined && (
          <div className="banner" role="status" style={{ marginTop: 16 }}>
            <b>Welcome to Train With Euro{joined !== "ok" ? `, ${joined.split(" ")[0]}` : ""}!</b>
            <div className="small">Euro set you up. <button className="link" onClick={() => setJoined(null)}>OK</button></div>
          </div>
        )}
        <Routes>
          <Route path="/" element={<ClientHome key={joined ?? "home"} me={me} />} />
          <Route path="/w/:id" element={<WorkoutPage me={me} />} />
          <Route path="/progress" element={<Progress me={me} />} />
          <Route path="/settings" element={<Settings me={me} onSignOut={signOut} onRenamed={setMe} />} />
          <Route path="/warmup" element={<DailyWarmup me={me} />} />
          <Route path="/mobility" element={<MobilityCheckPage me={me} />} />
          <Route path="/join" element={<Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        {demoNote}
      </main>
    </>
  );
}
