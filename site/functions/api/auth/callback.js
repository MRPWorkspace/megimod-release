import {
  SESSION_COOKIE,
  STATE_COOKIE,
  cookieHeader,
  parseCookies,
  sealToken,
  timingSafeEqual,
} from "../_shared.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origin = url.origin;

  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return Response.redirect(`${origin}/?auth_error=oauth_unconfigured`, 302);
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookies = parseCookies(request);
  const expectedState = cookies.get(STATE_COOKIE);

  if (!code || !state || !expectedState || !timingSafeEqual(state, expectedState)) {
    return Response.redirect(`${origin}/?auth_error=invalid_state`, 302);
  }

  const tokenResp = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "MegiModpackBuilder",
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${origin}/api/auth/callback`,
    }),
  });

  if (!tokenResp.ok) {
    return Response.redirect(`${origin}/?auth_error=token_exchange_failed`, 302);
  }

  const data = await tokenResp.json();
  if (!data.access_token) {
    return Response.redirect(`${origin}/?auth_error=no_access_token`, 302);
  }

  const sealed = await sealToken(data.access_token, env.GITHUB_CLIENT_SECRET);
  const headers = new Headers({
    Location: `${origin}/?auth=ok`,
    "Cache-Control": "no-store",
  });
  headers.append("Set-Cookie", cookieHeader(SESSION_COOKIE, sealed, 60 * 60 * 24 * 7));
  headers.append("Set-Cookie", cookieHeader(STATE_COOKIE, "", 0));

  return new Response(null, { status: 302, headers });
}
