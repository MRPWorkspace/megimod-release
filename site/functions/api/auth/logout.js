import { SESSION_COOKIE, cookieHeader, json } from "../_shared.js";

export async function onRequestPost({ request }) {
  const origin = new URL(request.url).origin;
  const reqOrigin = request.headers.get("Origin");
  if (reqOrigin && reqOrigin !== origin) {
    return json({ error: "Invalid origin" }, 403);
  }

  return json(
    { ok: true },
    200,
    { "Set-Cookie": cookieHeader(SESSION_COOKIE, "", 0) }
  );
}
