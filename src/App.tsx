import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import type { Profile } from "./lib/types";
import { resetDemo, store } from "./lib/store";
import { Loading, Top } from "./ui/common";
import Login from "./ui/Login";
import ClientHome from "./ui/client/ClientHome";
import WorkoutPage from "./ui/client/WorkoutPage";
import Progress from "./ui/client/Progress";
import CoachHome from "./ui/coach/CoachHome";
import ClientDetail from "./ui/coach/ClientDetail";
import CoachShell from "./ui/coach/CoachShell";

export default function App() {
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  useEffect(() => {
    const load = () => store.me().then(setMe).catch(() => setMe(null));
    load();
    return store.onAuthChange(load);
  }, []);

  if (me === undefined) return <Loading />;
  if (!me) return <Login />;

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
      <Top me={me} onSignOut={signOut} />
      <main className="wrap">
        <Routes>
          <Route path="/" element={<ClientHome me={me} />} />
          <Route path="/w/:id" element={<WorkoutPage me={me} />} />
          <Route path="/progress" element={<Progress me={me} />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        {demoNote}
      </main>
    </>
  );
}
