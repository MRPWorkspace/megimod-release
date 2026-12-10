import { REPO_NAME, REPO_OWNER, getSessionToken, json } from "./_shared.js";

function validateModlist(raw) {
  if (!Array.isArray(raw)) {
    throw new Error("modlist는 배열이어야 합니다.");
  }
  return raw.map((item, idx) => {
    if (!item || typeof item.name !== "string" || typeof item.code !== "string") {
      throw new Error(`${idx + 1}번째 항목에 name 또는 code가 없습니다.`);
    }
    const name = item.name.trim();
    const code = item.code.trim();
    if (!name || !code || /[/\\]|\.\./.test(name) || /[/\\]|\.\./.test(code)) {
      throw new Error(`${idx + 1}번째 항목의 name/code가 올바르지 않습니다.`);
    }
    return { name, code };
  });
}

export async function onRequestPut({ request, env }) {
  const origin = new URL(request.url).origin;
  const reqOrigin = request.headers.get("Origin");
  if (!reqOrigin || reqOrigin !== origin) {
    return json({ error: "허용되지 않은 Origin 요청입니다." }, 403);
  }

  const token = await getSessionToken(request, env);
  if (!token) {
    return json({ error: "GitHub 로그인이 필요합니다." }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "잘못된 JSON 요청입니다." }, 400);
  }

  let cleanModlist;
  try {
    cleanModlist = validateModlist(body?.modlist);
  } catch (err) {
    return json({ error: err.message }, 400);
  }

  const formatted = `${JSON.stringify(cleanModlist, null, 2)}\n`;
  if (formatted.length > 512 * 1024) {
    return json({ error: "modlist.json 크기가 너무 큽니다." }, 413);
  }

  const message =
    typeof body?.message === "string" && body.message.trim()
      ? body.message.trim().slice(0, 200)
      : "chore: update modlist.json";

  const apiUrl = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/modlist.json`;
  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "MegiModpackBuilder",
  };

  let sha;
  const getResp = await fetch(apiUrl, { headers: ghHeaders });
  if (getResp.ok) {
    const existing = await getResp.json();
    sha = existing.sha;
  } else if (getResp.status !== 404) {
    return json({ error: `기존 파일 조회 실패 (HTTP ${getResp.status})` }, getResp.status);
  }

  const bytes = new TextEncoder().encode(formatted);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const contentB64 = btoa(binary);

  const putResp = await fetch(apiUrl, {
    method: "PUT",
    headers: ghHeaders,
    body: JSON.stringify({
      message,
      content: contentB64,
      branch: "main",
      ...(sha ? { sha } : {}),
    }),
  });

  if (!putResp.ok) {
    const errData = await putResp.json().catch(() => ({}));
    return json(
      { error: errData.message || `GitHub 커밋 실패 (HTTP ${putResp.status})` },
      putResp.status
    );
  }

  const resData = await putResp.json();
  return json({
    ok: true,
    sha: resData.commit?.sha || "",
    html_url: resData.commit?.html_url || "",
  });
}
