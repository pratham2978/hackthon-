async function get(path) {
  const res = await fetch(path, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(res.status === 404 ? "not found" : "request failed");
  return res.json();
}

export function fetchEvents(q) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v !== undefined && v !== "") sp.set(k, String(v));
  }
  return get(`/api/events?${sp}`);
}

export const fetchEvent = (id) => get(`/api/events/${encodeURIComponent(id)}`);
export const fetchPlaces = () => get("/api/places");

export const fetchBusy = () => get("/api/me/busy");
export const fetchPicks = () => get("/api/me/picks");

async function post(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 404 ? "not found" : "request failed");
  return res.json();
}

async function patch_(path, body) {
  const res = await fetch(path, {
    method: "PATCH",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 404 ? "not found" : "request failed");
  return res.json();
}

async function del(path) {
  const res = await fetch(path, { method: "DELETE", headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(res.status === 404 ? "not found" : "request failed");
  return res.json();
}

export const fetchMyEvents = () => get("/api/me/events");
export const saveEvent = (id) => post(`/api/me/events/${encodeURIComponent(id)}`, {});
export const updateEventStatus = (id, patch) =>
  patch_(`/api/me/events/${encodeURIComponent(id)}`, patch);
export const unsaveEvent = (id) => del(`/api/me/events/${encodeURIComponent(id)}`);
export const fetchCalToken = () => get("/api/me/calendar-token");
