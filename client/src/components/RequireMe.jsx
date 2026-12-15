import { Navigate, useLocation } from "react-router";
import { signInHref, useMe } from "../lib/me.js";

export default function RequireMe({ children }) {
  const { state } = useMe();
  const loc = useLocation();
  if (state.status === "loading") return <p>Loading</p>;
  if (state.status === "out") return <Navigate to={signInHref(loc.pathname, loc.search)} replace />;
  return <>{children(state.me)}</>;
}
