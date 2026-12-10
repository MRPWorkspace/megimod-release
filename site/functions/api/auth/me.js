import {
  REPO_NAME,
  REPO_OWNER,
  SESSION_COOKIE,
  cookieHeader,
  getSessionToken,
  json,
} from "../_shared.js";

export async function onRequestGet({ request, env }) {
  const oauthConfigured = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
  const token = await getSessionToken(request, env);
  if (!token) {
    return json({ authenticated: false, oauth_configured: oauthConfigured });
  }

  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "MegiModpackBuilder",
  };

  const userResp = await fetch("https://api.github.com/user", { headers: ghHeaders });
  if (!userResp.ok) {
    return json(
      { authenticated: false, oauth_configured: oauthConfigured },
      200,
      { "Set-Cookie": cookieHeader(SESSION_COOKIE, "", 0) }
    );
  }

  const user = await userResp.json();
  let canPush = false;
  const repoResp = await fetch(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}`,
    { headers: ghHeaders }
  );
  if (repoResp.ok) {
    const repo = await repoResp.json();
    canPush = Boolean(repo.permissions?.push || repo.permissions?.admin);
  }

  return json({
    authenticated: true,
    oauth_configured: oauthConfigured,
    login: user.login,
    avatar_url: user.avatar_url,
    can_push: canPush,
  });
}
