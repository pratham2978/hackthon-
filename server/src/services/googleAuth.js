const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const TIMEOUT_MS = 8000;
const MAX_NAME_LEN = 40;

export const GOOGLE_COOKIE_PATH = "/api/auth/google";

export const googleConfigured = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID) && Boolean(process.env.GOOGLE_CLIENT_SECRET);

export function authorizeUrl(state, redirectUri) {
  const u = new URL(AUTHORIZE);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID ?? "");
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("prompt", "select_account");
  return u.toString();
}

const cleanName = (s) =>
  Array.from(String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim())
    .slice(0, MAX_NAME_LEN)
    .join("") || "Member";

export async function exchangeCode(code, redirectUri, fetchImpl = fetch) {
  const fail = () => new Error("google exchange failed");
  try {
    const tokenRes = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID ?? "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!tokenRes.ok) throw fail();
    const token = await tokenRes.json();
    if (typeof token.access_token !== "string" || !token.access_token) throw fail();
    const meRes = await fetchImpl(USERINFO_URL, {
      headers: { authorization: `Bearer ${token.access_token}`, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!meRes.ok) throw fail();
    const me = await meRes.json();
    if (typeof me.email !== "string" || me.email_verified !== true) throw fail();
    return { email: me.email, name: cleanName(typeof me.name === "string" ? me.name : "") };
  } catch {
    throw fail();
  }
}
