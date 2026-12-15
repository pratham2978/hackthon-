import { useState } from "react";
import { Link, useParams } from "react-router";
import useSWR from "swr";
import InterestGraph from "../components/InterestGraph.jsx";

async function fetchProfile(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (res.status === 404) {
    const err = new Error("not found");
    err.status = 404;
    throw err;
  }
  if (!res.ok) throw new Error("request failed");
  return res.json();
}

async function fetchOwnProfile(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error("request failed");
  return res.json();
}

async function patchProfile(body) {
  const res = await fetch("/api/me/profile", {
    method: "PATCH",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("request failed");
  return res.json();
}

function getIstToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function isoWeek(dateStr) {
  if (!dateStr) return "";
  const d = new Date(`${dateStr}T00:00:00`);
  const jan4 = new Date(d.getFullYear(), 0, 4);
  const startOfWeek1 = new Date(jan4);
  startOfWeek1.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7));
  const dayDiff = Math.floor((d.getTime() - startOfWeek1.getTime()) / 86400000);
  const weekNum = Math.floor(dayDiff / 7) + 1;
  if (weekNum < 1) {
    return isoWeek(`${d.getFullYear() - 1}-12-28`);
  }
  const dec28 = new Date(d.getFullYear(), 11, 28);
  const totalWeeks = Math.ceil(
    (Math.floor((dec28.getTime() - startOfWeek1.getTime()) / 86400000) + 1) / 7,
  );
  if (weekNum > totalWeeks) {
    return `${d.getFullYear() + 1}-W01`;
  }
  return `${d.getFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

function buildWeekLabels(today) {
  const weeks = [];
  const d = new Date(`${today}T00:00:00`);
  for (let i = 51; i >= 0; i--) {
    const dd = new Date(d);
    dd.setDate(d.getDate() - i * 7);
    const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(dd);
    weeks.push(isoWeek(iso));
  }
  return [...new Set(weeks)];
}

function markSymbol(mark) {
  if (mark === "won") return "★";
  if (mark === "skipped") return "○";
  return "●";
}

function markColor(mark) {
  if (mark === "won") return "var(--coral)";
  if (mark === "skipped") return "var(--mute)";
  return "var(--chalk)";
}

function SkeletonProfile() {
  return (
    <div className="page fade-in" style={{ maxWidth: 860, margin: "0 auto 96px", padding: "0 16px" }}>
      <div style={{ margin: "48px 0 32px" }}>
        <div
          style={{
            width: 200,
            height: 36,
            background: "var(--coal)",
            borderRadius: 8,
            marginBottom: 12,
          }}
        />
        <div style={{ width: 120, height: 20, background: "var(--coal)", borderRadius: 6 }} />
      </div>
      <div style={{ display: "flex", gap: 12, marginBottom: 40 }}>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            style={{ width: 110, height: 40, background: "var(--coal)", borderRadius: 99 }}
          />
        ))}
      </div>
      <div style={{ width: "100%", height: 160, background: "var(--coal)", borderRadius: 12 }} />
    </div>
  );
}

function NotFound({ handle }) {
  return (
    <div style={{ maxWidth: 540, margin: "96px auto", textAlign: "center", padding: "0 16px" }}>
      <p style={{ font: "48px/1 var(--hand)", color: "var(--coral-text)", margin: "0 0 16px" }}>
        ○
      </p>
      <h1 className="h1" style={{ color: "var(--chalk)", margin: "0 0 12px" }}>
        Profile not found
      </h1>
      <p style={{ color: "var(--mute)", marginBottom: 32 }}>
        No profile found for <strong style={{ color: "var(--chalk)" }}>@{handle}</strong>.
      </p>
      <Link to="/" className="btn solid">
        Back to hackathons
      </Link>
    </div>
  );
}

function CountBadge({ label, count }) {
  return (
    <div className="count-badge">
      <strong>{count}</strong>
      <span>{label}</span>
    </div>
  );
}

function ActivityGrid({ activity, isOwn, today }) {
  const weekLabels = buildWeekLabels(today);
  const byWeek = new Map();
  for (const mark of activity) {
    if (!mark.startDate) continue;
    if (!isOwn && mark.mark === "skipped") continue;
    const wk = isoWeek(mark.startDate);
    if (!byWeek.has(wk)) byWeek.set(wk, []);
    byWeek.get(wk).push(mark);
  }

  const hasAny = weekLabels.some((wk) => (byWeek.get(wk)?.length ?? 0) > 0);
  if (!hasAny) {
    return (
      <div className="activity-empty">
        <p style={{ fontSize: 32, margin: "0 0 8px" }}>○</p>
        <p style={{ margin: 0 }}>No activity in the last 52 weeks.</p>
      </div>
    );
  }

  return (
    <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch", paddingBottom: 8 }}>
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          gap: 6,
          minWidth: weekLabels.length * 40,
        }}
      >
        {weekLabels.map((wk) => {
          const marks = byWeek.get(wk) ?? [];
          return (
            <div
              key={wk}
              style={{
                width: 36,
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
                gap: 4,
                alignItems: "center",
              }}
            >
              {marks.length === 0 ? (
                <div className="activity-cell empty" title={wk} />
              ) : (
                marks.map((m) => (
                  <Link
                    key={m.eventId}
                    to={`/events/${m.eventId}`}
                    title={`${m.title} · ${m.mark}`}
                    className={`activity-cell${m.mark === "won" ? " won" : ""}`}
                    style={{ color: markColor(m.mark) }}
                  >
                    {markSymbol(m.mark)}
                  </Link>
                ))
              )}
            </div>
          );
        })}
      </div>
      <div className="activity-legend">
        <span>
          <span style={{ color: "var(--chalk)" }}>●</span> registered / submitted
        </span>
        <span>
          <span style={{ color: "var(--coral)" }}>★</span> won
        </span>
        {isOwn && (
          <span>
            <span style={{ color: "var(--mute)" }}>○</span> skipped
          </span>
        )}
      </div>
    </div>
  );
}

function VisibilityToggle({ handle, initialPublic }) {
  const [isPublic, setIsPublic] = useState(initialPublic);
  const [saving, setSaving] = useState(false);

  async function toggle() {
    setSaving(true);
    try {
      await patchProfile({ profilePublic: !isPublic });
      setIsPublic(!isPublic);
    } catch {
      // ignore
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="profile-visibility">
      <div className="vis-info">
        <p>Profile visibility</p>
        <small>
          {isPublic ? `Anyone can see /u/${handle}` : "Only you can see this profile"}
        </small>
      </div>
      <button
        type="button"
        className={`btn ${isPublic ? "solid" : "ghost"}`}
        disabled={saving}
        onClick={toggle}
      >
        {saving ? "Saving…" : isPublic ? "Public" : "Private"}
      </button>
      <Link to="/settings" className="btn ghost">
        Change handle
      </Link>
    </div>
  );
}

export default function Profile() {
  const { handle } = useParams();
  const safeHandle = handle ?? "";

  const { data, error, isLoading } = useSWR(
    safeHandle ? `/api/profile/${encodeURIComponent(safeHandle)}` : null,
    fetchProfile,
  );

  const { data: ownData, isLoading: ownLoading } = useSWR(
    data?.isOwn ? "/api/me/profile" : null,
    fetchOwnProfile,
  );

  const today = getIstToday();

  if (isLoading) return <SkeletonProfile />;

  const is404 = error && typeof error === "object" && error.status === 404;
  if (is404 || (!data && error)) {
    return <NotFound handle={safeHandle} />;
  }

  if (!data) return null;

  return (
    <div className="page fade-in" style={{ maxWidth: 860, margin: "0 auto 96px", padding: "0 16px" }}>
      <header className="profile-header">
        <h1 className="h1" style={{ color: "var(--chalk)", margin: 0 }}>
          {data.name}
        </h1>
        <p className="handle">@{data.handle}</p>
      </header>

      <div
        style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 40 }}
        aria-label="Participation counts"
      >
        <CountBadge label="registered" count={data.counts.registered} />
        <CountBadge label="submitted" count={data.counts.submitted} />
        <CountBadge label="won" count={data.counts.won} />
      </div>

      {data.isOwn && (
        <div style={{ marginBottom: 32 }}>
          {ownLoading || ownData === undefined ? (
            <div
              style={{
                height: 64,
                borderRadius: 12,
                background: "var(--coal)",
                opacity: 0.4,
              }}
            />
          ) : (
            <VisibilityToggle handle={data.handle} initialPublic={ownData.profilePublic} />
          )}
        </div>
      )}

      <section aria-labelledby="activity-h">
        <h2 className="h3" id="activity-h" style={{ color: "var(--chalk)", margin: "0 0 16px" }}>
          Activity · last 52 weeks
        </h2>
        <ActivityGrid activity={data.activity} isOwn={data.isOwn} today={today} />
      </section>

      {data.graphData.nodes.length > 0 && (
        <section className="profile-graph">
          <h2 className="h3" style={{ color: "var(--chalk)", margin: "0 0 16px" }}>
            Interest graph
          </h2>
          <InterestGraph data={data.graphData} />
        </section>
      )}
    </div>
  );
}
