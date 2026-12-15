import { Link } from "react-router";
import Landing from "./Landing.jsx";
import Today from "./Today.jsx";

export default function Home({ state }) {
  if (state.status === "loading") {
    return (
      <div style={{ maxWidth: 1120, margin: "60px auto", textAlign: "center" }}>
        <p className="lead dark">Loading HackRadar...</p>
      </div>
    );
  }

  if (state.status === "out") {
    return <Landing />;
  }

  if (!state.me.onboarded) {
    const hello = state.me.name === "Member" ? "Welcome!" : `Welcome, ${state.me.name}!`;
    return (
      <>
        <p
          className="notice"
          role="status"
          style={{ maxWidth: 1120, margin: "16px auto 0", textAlign: "center" }}
        >
          {hello} Pick what you want to hear about and your daily digest starts.{" "}
          <Link to="/welcome">Finish setup</Link>
        </p>
        <Landing />
      </>
    );
  }

  return <Today name={state.me.name} />;
}
