import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import Icon from "./Icon.jsx";

const MIN_PASSWORD = 8;

export default function PasswordSignIn({
  next,
  onFocusEmail,
  onFocusPassword,
  onBlur,
}) {
  const [sp] = useSearchParams();
  const initialResetToken = sp.get("reset_token");

  const [mode, setMode] = useState(initialResetToken ? "newpassword" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [recoveryToken, setRecoveryToken] = useState(initialResetToken);

  const land = () =>
    window.location.assign(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
  const failed = (text) => setNote({ kind: "err", text });

  useEffect(() => {
    if (initialResetToken) {
      setRecoveryToken(initialResetToken);
      setMode("newpassword");
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [initialResetToken]);

  async function submit(e) {
    e.preventDefault();
    setNote(null);
    if ((mode === "signup" || mode === "newpassword") && password.length < MIN_PASSWORD) {
      return failed(`Use at least ${MIN_PASSWORD} characters for the password.`);
    }
    setBusy(true);
    try {
      if (mode === "signin") {
        const res = await fetch("/api/auth/password/signin", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          return failed(
            body.error || "That email and password do not match, or the email is not confirmed yet.",
          );
        }
        land();
      } else if (mode === "signup") {
        const res = await fetch("/api/auth/password/signup", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password, name: name.trim() || undefined }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          return failed(body.error || "We could not create that account. Check the email address and try again.");
        }
        if (body.needsVerification) {
          setNote({
            kind: "ok",
            text: "Check your inbox and press the confirm link. Then come back and sign in.",
          });
        } else {
          land();
        }
      } else if (mode === "forgot") {
        await fetch("/api/auth/password/forgot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim() }),
        });
        setNote({
          kind: "ok",
          text: "If that address has an account, a reset link is on its way.",
        });
      } else if (mode === "newpassword" && recoveryToken) {
        const res = await fetch("/api/auth/password/reset", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: recoveryToken, password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          return failed(body.error || "We could not save the new password. Ask for a new reset link.");
        }
        land();
      }
    } catch {
      failed("We could not reach the sign-in service. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const action = {
    signin: "Let me in",
    signup: "Create account",
    forgot: "Send reset link",
    newpassword: "Save password",
  }[mode];

  return (
    <form onSubmit={submit} className="stack" aria-label="Password sign-in">
      {mode === "signup" && (
        <label className="field">
          What should we call you?
          <input
            type="text"
            name="name"
            autoComplete="given-name"
            maxLength={40}
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}

      {mode !== "newpassword" && (
        <label className="field">
          Email
          <input
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@college.edu"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onFocus={onFocusEmail}
            onBlur={onBlur}
          />
        </label>
      )}

      {mode !== "forgot" && (
        <label className="field">
          {mode === "newpassword" ? "New password" : "Password"}
          <input
            type="password"
            name="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            placeholder={mode === "signin" ? "Your password" : `At least ${MIN_PASSWORD} characters`}
            required
            minLength={mode === "signin" ? undefined : MIN_PASSWORD}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onFocus={onFocusPassword}
            onBlur={onBlur}
          />
        </label>
      )}

      <button type="submit" className="btn solid wide" disabled={busy}>
        {action}
        <Icon name="plane" className="plane" />
      </button>

      {note && (
        <p className="notice" role={note.kind === "err" ? "alert" : "status"}>
          {note.text}
        </p>
      )}

      {mode !== "newpassword" && (
        <div className="links">
          {mode !== "signin" && (
            <button
              type="button"
              className="btn ghost"
              style={{ paddingInline: 8, minHeight: 36, border: "none", color: "var(--ink-red)" }}
              onClick={() => {
                setMode("signin");
                setNote(null);
              }}
            >
              Back to sign in
            </button>
          )}
          {mode === "signin" && (
            <>
              <button
                type="button"
                className="btn ghost"
                style={{
                  paddingInline: 8,
                  minHeight: 36,
                  border: "none",
                  color: "var(--ink-red)",
                  cursor: "pointer",
                }}
                onClick={() => {
                  setMode("signup");
                  setNote(null);
                }}
              >
                Create an account
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{
                  paddingInline: 8,
                  minHeight: 36,
                  border: "none",
                  color: "var(--ink-red)",
                  cursor: "pointer",
                }}
                onClick={() => {
                  setMode("forgot");
                  setNote(null);
                }}
              >
                Forgot password?
              </button>
            </>
          )}
        </div>
      )}
    </form>
  );
}
