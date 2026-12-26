import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Profile } from "./lib/types";
import { resetDemo, store } from "./lib/store";
import { coachTheme, setCoachTheme, showTheme } from "./lib/theme";
import { Loading, Top } from "./ui/common";
import Apply from "./ui/Apply";
import Login from "./ui/Login";
import NotFound from "./ui/NotFound";
import Join, { forgetInvite, pendingInvite } from "./ui/Join";
import ClientHome from "./ui/client/ClientHome";
import TabBar from "./ui/client/TabBar";

// Each screen downloads when it's first opened: clients never download the coach's screens, and the
// home screen opens without waiting for the workout logger, progress charts or settings.
const WorkoutPage = lazy(() => import("./ui/client/WorkoutPage"));
const Progress = lazy(() => import("./ui/client/Progress"));
const DailyWarmup = lazy(() => import("./ui/client/DailyWarmup"));
const MobilityCheckPage = lazy(() => import("./ui/client/MobilityCheck"));
const Settings = lazy(() => import("./ui/Settings"));
const CoachShell = lazy(() => import("./ui/coach/CoachShell"));
const CoachHome = lazy(() => import("./ui/coach/CoachHome"));
const ClientDetail = lazy(() => import("./ui/coach/ClientDetail"));

export default function App() {
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  useEffect(() => {
    const load = () => store.me().then(setMe).catch(() => setMe(null));
    load();
    return store.onAuthChange(load);
  }, []);

  const role = me === undefined ? undefined : me?.role ?? null;
  useLayoutEffect(() => {
    if (role === "coach") setCoachTheme(coachTheme());
    else if (role !== undefined) showTheme("light");
  }, [role]);

  const loc = useLocation();
  useEffect(() => { if (role === "client") window.scrollTo(0, 0); }, [loc.pathname, role]);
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
  // Signed out: the application form. Only the coach signs in, at /coach (or a link to one of the coach's screens);
  // an invite link still opens its own page.
  // Old links to a client's own screens show the form too; any other address doesn't exist.
  if (!me) {
    if (/^\/join\/?$/.test(loc.pathname)) return <Join />;
    if (/^\/(coach|client)(\/|$)/.test(loc.pathname)) return <Login />;
    return /^\/((index\.html)?|w\/.+|(progress|settings|warmup|mobility)\/?)$/.test(loc.pathname) ? <Apply /> : <NotFound />;
  }

  // Signed in at /coach: on to the home screen before any screen loads (a later redirect would close a menu just opened)
  if (/^\/coach\/?$/.test(loc.pathname)) return <Navigate to="/" replace />;

  const signOut = () => store.signOut();
  const demoNote = store.mode === "demo" && (
    <p className="center small mute" style={{ marginTop: 40 }}>
      Demo mode: everything is saved on this device only.{" "}
      <button className="link" onClick={() => { resetDemo(); location.href = "/"; }}>Reset demo</button>
    </p>
  );

  if (me.role === "coach") {
    return (
      <Suspense fallback={<Loading />}>
      <CoachShell me={me} onSignOut={signOut}>
        <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<CoachHome />} />
          <Route path="/coach/settings" element={<Settings me={me} onSignOut={signOut} onRenamed={setMe} />} />
          <Route path="/coach/:tab" element={<CoachHome />} />
          <Route path="/client/:id" element={<ClientDetail />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        </Suspense>
        {demoNote}
      </CoachShell>
      </Suspense>
    );
  }

  return (
    <>
      <Top />
      <main className="wrap">
        {joined && (
          <div className="banner" role="status" style={{ marginTop: 16 }}>
            <b>Welcome to Train With Euro{joined !== "ok" ? `, ${joined.split(" ")[0]}` : ""}!</b>
            <div className="small">Euro set you up. <button className="link" onClick={() => setJoined(null)}>OK</button></div>
          </div>
        )}
        <Suspense fallback={<Loading />}>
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
        </Suspense>
        {demoNote}
      </main>
      <TabBar />
    </>
  );
}
