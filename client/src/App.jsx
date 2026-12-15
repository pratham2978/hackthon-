import { useEffect } from "react";
import { Link, Route, Routes, useLocation, useNavigate } from "react-router";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import Footer from "./components/Footer.jsx";
import Nav from "./components/Nav.jsx";
import { useMe } from "./lib/me.js";
import Admin from "./pages/Admin.jsx";
import ConfirmSignIn from "./pages/ConfirmSignIn.jsx";
import EventDetail from "./pages/EventDetail.jsx";
import Events from "./pages/Events.jsx";
import Home from "./pages/Home.jsx";
import Leaderboard from "./pages/Leaderboard.jsx";
import MyEvents from "./pages/MyEvents.jsx";
import Onboarding from "./pages/Onboarding.jsx";
import Profile from "./pages/Profile.jsx";
import Settings from "./pages/Settings.jsx";
import SignIn from "./pages/SignIn.jsx";
import Terms from "./pages/Terms.jsx";
import Unsubscribe from "./pages/Unsubscribe.jsx";

const HANDLE_NUDGE_EXEMPT = new Set(["/welcome", "/terms", "/settings", "/signin"]);

export default function App() {
  const { state, signOut } = useMe();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (
      state.status === "in" &&
      !state.me.onboarded &&
      !HANDLE_NUDGE_EXEMPT.has(location.pathname) &&
      !location.pathname.startsWith("/signin") &&
      !location.pathname.startsWith("/unsubscribe") &&
      !location.pathname.startsWith("/u/")
    ) {
      void navigate("/welcome", { replace: false });
    }
  }, [state, location.pathname, navigate]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const lenis = new Lenis({
      duration: 1.4,
      easing: (t) => 1 - Math.pow(1 - t, 3),
      orientation: "vertical",
      smoothWheel: true,
      lerp: 0.08,
    });

    let rafId;
    function raf(time) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  return (
    <div className="hr motion">
      <div className="frame">
        <Nav state={state} signOut={signOut} />

        <main id="main-content">
          <Routes>
            <Route path="/" element={<Home state={state} />} />
            <Route path="/events" element={<Events />} />
            <Route path="/events/:id" element={<EventDetail />} />
            <Route path="/welcome" element={<Onboarding />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/my-events" element={<MyEvents />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/signin" element={<SignIn />} />
            <Route path="/signin/confirm" element={<ConfirmSignIn />} />
            <Route path="/unsubscribe" element={<Unsubscribe />} />
            <Route path="/u/:handle" element={<Profile />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route
              path="*"
              element={
                <div style={{ maxWidth: 600, margin: "64px auto", textAlign: "center" }}>
                  <h1 className="h1" style={{ color: "var(--chalk)" }}>
                    Page not found
                  </h1>
                  <p className="lead dark">The radar couldn't find anything here.</p>
                  <Link to="/" className="btn solid">
                    Back to hackathons
                  </Link>
                </div>
              }
            />
          </Routes>
        </main>

        <Footer />
      </div>
    </div>
  );
}
