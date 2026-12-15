import { useCallback, useEffect, useState } from "react";

export function signInHref(pathname, search) {
  const here = pathname + search;
  return here === "/" ? "/signin" : `/signin?next=${encodeURIComponent(here)}`;
}

export function useMe() {
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    let live = true;
    fetch("/api/me", { headers: { accept: "application/json" } })
      .then(async (res) => (res.ok ? res.json() : null))
      .then(
        (me) => live && setState(me ? { status: "in", me } : { status: "out" }),
        () => live && setState({ status: "out" }),
      );
    return () => {
      live = false;
    };
  }, []);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
    } finally {
      setState({ status: "out" });
    }
  }, []);

  return { state, signOut };
}
