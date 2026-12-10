import { STATE_COOKIE, cookieHeader, json, randomHex } from "../_shared.js";

export async function onRequestGet({ request, env }) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return json(
      {
        error:
          "GitHub OAuth가 아직 설정되지 않았습니다. Cloudflare Pages 환경변수에 GITHUB_CLIENT_ID와 GITHUB_CLIENT_SECRET을 등록하세요.",
      },
      503
    );
  }

  const origin = new URL(request.url).origin;
  const state = randomHex(24);
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: `${origin}/api/auth/callback`,
    scope: "public_repo read:user",
    state,
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://github.com/login/oauth/authorize?${params}`,
      "Set-Cookie": cookieHeader(STATE_COOKIE, state, 600),
      "Cache-Control": "no-store",
    },
  });
}
