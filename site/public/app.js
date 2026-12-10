// Conditionally load Popover polyfill only when native Popover API is absent.
if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
  import("https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js");
}

const REPO_OWNER = "MRPWorkspace";
const REPO_NAME = "megimod-release";
const RAW_BASE = `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/main`;
const MODLIST_RAW_URL = `${RAW_BASE}/modlist.json`;
const MODS_INDEX_RAW_URL = `${RAW_BASE}/mods-index.json`;
const MODS_API_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/mods`;
const MODRINTH_API = "https://api.modrinth.com/v2";

const state = {
  modlist: [],
  customMods: [],
  searchHits: [],
  versionCache: new Map(), // projectId/slug -> Modrinth versions[]
  versionMetaByCode: new Map(), // code -> { project_id, version_number, name, slug }
  updateMap: new Map(), // code -> latest version object
  openSearchPickerId: null,
  openPackPickerIndex: null,
  pendingDeps: [],
  activeTab: "modrinth",
  packFilter: "",
  auth: { authenticated: false, oauth_configured: false, login: null, avatar_url: null, can_push: false },
};

const els = {
  syncStatus: document.getElementById("sync-status"),
  filterMcVersion: document.getElementById("filter-mc-version"),
  filterLoader: document.getElementById("filter-loader"),
  filterSort: document.getElementById("filter-sort"),
  searchForm: document.getElementById("search-form"),
  searchInput: document.getElementById("search-input"),
  searchResults: document.getElementById("search-results"),
  quickAddForm: document.getElementById("quick-add-form"),
  quickName: document.getElementById("quick-name"),
  quickCode: document.getElementById("quick-code"),
  depBanner: document.getElementById("dep-banner"),
  depBannerText: document.getElementById("dep-banner-text"),
  btnAddDeps: document.getElementById("btn-add-deps"),
  btnDismissDeps: document.getElementById("btn-dismiss-deps"),
  countModrinth: document.getElementById("count-modrinth"),
  countCustom: document.getElementById("count-custom"),
  packFilter: document.getElementById("pack-filter"),
  btnCheckUpdates: document.getElementById("btn-check-updates"),
  modpackList: document.getElementById("modpack-list"),
  customModsList: document.getElementById("custom-mods-list"),
  jsonPreview: document.getElementById("json-preview"),
  btnReloadRemote: document.getElementById("btn-reload-remote"),
  btnCopyJson: document.getElementById("btn-copy-json"),
  btnDownloadJson: document.getElementById("btn-download-json"),
  btnOpenImport: document.getElementById("btn-open-import"),
  btnOpenCommit: document.getElementById("btn-open-commit"),
  importDialog: document.getElementById("import-dialog"),
  importForm: document.getElementById("import-form"),
  importFile: document.getElementById("import-file"),
  importTextarea: document.getElementById("import-textarea"),
  commitDialog: document.getElementById("commit-dialog"),
  commitForm: document.getElementById("commit-form"),
  commitToken: document.getElementById("commit-token"),
  commitMessage: document.getElementById("commit-message"),
  commitRemember: document.getElementById("commit-remember"),
  commitError: document.getElementById("commit-error"),
  btnConfirmCommit: document.getElementById("btn-confirm-commit"),
  authSlot: document.getElementById("auth-slot"),
  commitOauthConnected: document.getElementById("commit-oauth-connected"),
  commitOauthDisconnected: document.getElementById("commit-oauth-disconnected"),
  commitOauthUser: document.getElementById("commit-oauth-user"),
  commitOauthHint: document.getElementById("commit-oauth-hint"),
  btnModalGhLogin: document.getElementById("btn-modal-gh-login"),
  commitPatDetails: document.getElementById("commit-pat-details"),
  toastRegion: document.getElementById("toast-region"),
  srLive: document.getElementById("sr-live"),
};

// Light-dismiss fallback for browsers without native <dialog closedby="any"> (Safari)
for (const dialog of document.querySelectorAll("dialog[closedby='any']")) {
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }
}

for (const btn of document.querySelectorAll("[data-close-dialog]")) {
  btn.addEventListener("click", () => {
    const id = btn.getAttribute("data-close-dialog");
    document.getElementById(id)?.close();
  });
}

function showToast(message) {
  if (typeof document.ariaNotify === "function") {
    document.ariaNotify(message);
  } else {
    els.srLive.textContent = message;
  }

  const toast = document.createElement("div");
  toast.setAttribute("popover", "manual");
  toast.className = "toast";

  const span = document.createElement("span");
  span.textContent = message;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn btn-ghost btn-sm";
  closeBtn.textContent = "닫기";
  closeBtn.addEventListener("click", () => dismissToast(toast));

  toast.append(span, closeBtn);
  els.toastRegion.append(toast);

  try {
    toast.showPopover();
  } catch {
    toast.classList.add(":popover-open");
  }

  let timer = setTimeout(() => dismissToast(toast), 3200);
  toast.addEventListener("focusin", () => clearTimeout(timer));
  toast.addEventListener("focusout", () => {
    timer = setTimeout(() => dismissToast(toast), 1800);
  });
}

function dismissToast(toast) {
  try {
    if (toast.matches(":popover-open")) toast.hidePopover();
  } catch {
    toast.classList.remove(":popover-open");
  }
  setTimeout(() => toast.remove(), 220);
}

function formatModlistJson() {
  const clean = state.modlist.map((m) => ({
    name: m.name.trim(),
    code: m.code.trim(),
  }));
  return `${JSON.stringify(clean, null, 2)}\n`;
}

function formatNumber(n) {
  return new Intl.NumberFormat("ko-KR").format(n);
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

function safeHttpsUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function normalizeModlistEntries(raw) {
  if (!Array.isArray(raw)) {
    throw new Error("modlist.json 최상위는 배열이어야 합니다.");
  }
  return raw.map((item, idx) => {
    if (!item || typeof item.name !== "string" || typeof item.code !== "string") {
      throw new Error(`${idx + 1}번째 항목에 name 또는 code가 없습니다.`);
    }
    const name = item.name.trim();
    const code = item.code.trim();
    if (!name || !code || /[/\\]|\.\./.test(name) || /[/\\]|\.\./.test(code)) {
      throw new Error(`${idx + 1}번째 항목의 name/code 형식이 올바르지 않습니다.`);
    }
    return { name, code };
  });
}

async function loadRemoteRepoState() {
  els.syncStatus.textContent = "GitHub에서 최신 목록 불러오는 중...";
  const cacheBust = `t=${Date.now()}`;

  const [modlistRes, customRes] = await Promise.allSettled([
    fetch(`${MODLIST_RAW_URL}?${cacheBust}`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }),
    fetchCustomModsList(cacheBust),
  ]);

  if (modlistRes.status === "fulfilled") {
    state.modlist = normalizeModlistEntries(modlistRes.value);
    els.syncStatus.textContent = `${REPO_OWNER}/${REPO_NAME} 동기화됨`;
    hydrateVersionMetadata();
  } else {
    els.syncStatus.textContent = "GitHub modlist.json 불러오기 실패";
    showToast(`modlist.json 로드 실패: ${modlistRes.reason?.message || modlistRes.reason}`);
  }

  if (customRes.status === "fulfilled") {
    state.customMods = customRes.value;
  } else {
    state.customMods = [];
  }

  renderAll();
}

async function fetchCustomModsList(cacheBust) {
  try {
    const resp = await fetch(`${MODS_INDEX_RAW_URL}?${cacheBust}`);
    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data.mods)) {
        return data.mods;
      }
    }
  } catch {
    // Fall through to GitHub Contents API
  }
  const apiResp = await fetch(MODS_API_URL);
  if (!apiResp.ok) throw new Error(`HTTP ${apiResp.status}`);
  const items = await apiResp.json();
  return items
    .filter((i) => i.type === "file" && i.name.toLowerCase().endsWith(".jar"))
    .map((i) => ({
      filename: i.name,
      size: i.size || 0,
      url: i.download_url,
    }));
}

async function hydrateVersionMetadata() {
  const codes = [...new Set(state.modlist.map((m) => m.code).filter(Boolean))];
  const missing = codes.filter((c) => !state.versionMetaByCode.has(c));
  if (missing.length === 0) return;

  try {
    const url = `${MODRINTH_API}/versions?ids=${encodeURIComponent(JSON.stringify(missing))}`;
    const resp = await fetch(url);
    if (!resp.ok) return;
    const versions = await resp.json();
    for (const v of versions) {
      state.versionMetaByCode.set(v.id, {
        project_id: v.project_id,
        version_number: v.version_number,
        name: v.name,
        version_type: v.version_type,
      });
    }
    renderModpackList();
  } catch {
    // Metadata enrichment is optional
  }
}

async function searchModrinth(query = "") {
  const mcVer = els.filterMcVersion.value;
  const loader = els.filterLoader.value;
  const sort = els.filterSort.value;
  const facets = JSON.stringify([
    [`categories:${loader}`],
    [`versions:${mcVer}`],
    ["project_type:mod"],
  ]);
  const params = new URLSearchParams({
    query: query.trim(),
    facets,
    index: sort,
    limit: "20",
  });

  els.searchResults.replaceChildren(makeEmptyState("Modrinth 검색 중..."));
  try {
    const resp = await fetch(`${MODRINTH_API}/search?${params}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    state.searchHits = data.hits || [];
    state.openSearchPickerId = null;
    renderSearchResults();
  } catch (err) {
    els.searchResults.replaceChildren(
      makeEmptyState(`Modrinth 검색 오류: ${err.message}`)
    );
  }
}

async function fetchProjectVersions(projectIdOrSlug) {
  const mcVer = els.filterMcVersion.value;
  const loader = els.filterLoader.value;
  const cacheKey = `${projectIdOrSlug}::${loader}::${mcVer}`;
  if (state.versionCache.has(cacheKey)) {
    return state.versionCache.get(cacheKey);
  }
  const params = new URLSearchParams({
    loaders: JSON.stringify([loader]),
    game_versions: JSON.stringify([mcVer]),
  });
  const resp = await fetch(
    `${MODRINTH_API}/project/${encodeURIComponent(projectIdOrSlug)}/version?${params}`
  );
  if (!resp.ok) throw new Error(`버전 조회 실패 (HTTP ${resp.status})`);
  const versions = await resp.json();
  state.versionCache.set(cacheKey, versions);
  return versions;
}

function makeEmptyState(text) {
  const p = document.createElement("p");
  p.className = "empty-state";
  p.textContent = text;
  return p;
}

function findExistingIndexBySlugOrProject(slug, projectId) {
  const lowerSlug = slug.toLowerCase();
  return state.modlist.findIndex((entry) => {
    if (entry.name.toLowerCase() === lowerSlug) return true;
    const meta = state.versionMetaByCode.get(entry.code);
    return meta && meta.project_id === projectId;
  });
}

function renderSearchResults() {
  if (state.searchHits.length === 0) {
    els.searchResults.replaceChildren(makeEmptyState("조건에 맞는 Modrinth 모드가 없습니다."));
    return;
  }

  const frag = document.createDocumentFragment();
  for (const hit of state.searchHits) {
    const item = document.createElement("article");
    item.className = "result-item";

    const main = document.createElement("div");
    main.className = "result-main";

    const iconUrl = safeHttpsUrl(hit.icon_url);
    if (iconUrl) {
      const img = document.createElement("img");
      img.className = "mod-icon";
      img.src = iconUrl;
      img.alt = "";
      img.loading = "lazy";
      main.append(img);
    } else {
      const fb = document.createElement("div");
      fb.className = "mod-icon-fallback";
      fb.textContent = (hit.title || "?").slice(0, 1).toUpperCase();
      main.append(fb);
    }

    const info = document.createElement("div");
    info.className = "result-info";

    const titleLine = document.createElement("div");
    titleLine.className = "result-title-line";

    const titleLink = document.createElement("a");
    titleLink.className = "result-title";
    titleLink.href = `https://modrinth.com/mod/${encodeURIComponent(hit.slug)}`;
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.textContent = hit.title;

    const slugSpan = document.createElement("span");
    slugSpan.className = "result-slug mono";
    slugSpan.textContent = hit.slug;

    titleLine.append(titleLink, slugSpan);

    const desc = document.createElement("p");
    desc.className = "result-desc";
    desc.textContent = hit.description || "";

    const meta = document.createElement("div");
    meta.className = "result-meta";
    meta.textContent = `다운로드 ${formatNumber(hit.downloads || 0)} · 작성자 ${hit.author || "-"}`;

    info.append(titleLine, desc, meta);

    const existingIdx = findExistingIndexBySlugOrProject(hit.slug, hit.project_id);
    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = existingIdx >= 0 ? "btn btn-ghost btn-sm" : "btn btn-secondary btn-sm";
    pickBtn.textContent =
      state.openSearchPickerId === hit.project_id
        ? "닫기"
        : existingIdx >= 0
          ? "추가됨 · 변경"
          : "버전 선택";
    pickBtn.addEventListener("click", () => toggleSearchPicker(hit));

    main.append(info, pickBtn);
    item.append(main);

    if (state.openSearchPickerId === hit.project_id) {
      item.append(buildSearchVersionPicker(hit, existingIdx));
    }

    frag.append(item);
  }

  els.searchResults.replaceChildren(frag);
}

async function toggleSearchPicker(hit) {
  if (state.openSearchPickerId === hit.project_id) {
    state.openSearchPickerId = null;
    renderSearchResults();
    return;
  }
  state.openSearchPickerId = hit.project_id;
  renderSearchResults();
  try {
    await fetchProjectVersions(hit.project_id);
    renderSearchResults();
  } catch (err) {
    showToast(err.message);
  }
}

function buildSearchVersionPicker(hit, existingIdx) {
  const box = document.createElement("div");
  box.className = "version-picker";

  const cacheKey = `${hit.project_id}::${els.filterLoader.value}::${els.filterMcVersion.value}`;
  const versions = state.versionCache.get(cacheKey);
  if (!versions) {
    const msg = document.createElement("span");
    msg.className = "result-meta";
    msg.textContent = "호환 버전 목록 불러오는 중...";
    box.append(msg);
    return box;
  }

  if (versions.length === 0) {
    const msg = document.createElement("span");
    msg.className = "result-meta";
    msg.textContent = `${els.filterLoader.value} ${els.filterMcVersion.value} 호환 버전이 없습니다.`;
    box.append(msg);
    return box;
  }

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "input";
  nameInput.value = existingIdx >= 0 ? state.modlist[existingIdx].name : hit.slug;
  nameInput.setAttribute("aria-label", "저장 파일 이름");

  const verSelect = document.createElement("select");
  verSelect.className = "select mono";
  verSelect.setAttribute("aria-label", "버전 선택");
  for (const v of versions) {
    const opt = document.createElement("option");
    opt.value = v.id;
    const typeLabel = v.version_type === "release" ? "" : ` [${v.version_type}]`;
    opt.textContent = `${v.version_number}${typeLabel} (${v.id})`;
    verSelect.append(opt);
  }

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "btn btn-primary btn-sm";
  addBtn.textContent = existingIdx >= 0 ? "버전 교체" : "목록에 추가";
  addBtn.addEventListener("click", async () => {
    const cleanName = nameInput.value.trim();
    const selectedId = verSelect.value;
    if (!cleanName || /[/\\]|\.\./.test(cleanName)) {
      showToast("올바른 모드 파일 이름을 입력하세요.");
      return;
    }
    const chosen = versions.find((v) => v.id === selectedId);
    if (existingIdx >= 0) {
      state.modlist[existingIdx] = { name: cleanName, code: selectedId };
      showToast(`${cleanName} 버전을 ${chosen?.version_number || selectedId}로 변경했습니다.`);
    } else {
      state.modlist.push({ name: cleanName, code: selectedId });
      showToast(`${cleanName} (${chosen?.version_number || selectedId}) 추가됨.`);
    }
    if (chosen) {
      state.versionMetaByCode.set(chosen.id, {
        project_id: chosen.project_id,
        version_number: chosen.version_number,
        name: chosen.name,
        version_type: chosen.version_type,
      });
      await checkRequiredDependencies(chosen);
    }
    state.openSearchPickerId = null;
    renderAll();
  });

  box.append(nameInput, verSelect, addBtn);
  return box;
}

async function checkRequiredDependencies(versionObj) {
  const reqDeps = (versionObj.dependencies || []).filter(
    (d) => d.dependency_type === "required" && (d.project_id || d.version_id)
  );
  if (reqDeps.length === 0) return;

  const missing = [];
  for (const dep of reqDeps) {
    const already = state.modlist.some((entry) => {
      if (dep.version_id && entry.code === dep.version_id) return true;
      const meta = state.versionMetaByCode.get(entry.code);
      return dep.project_id && meta?.project_id === dep.project_id;
    });
    if (!already && dep.project_id) {
      missing.push(dep.project_id);
    }
  }
  if (missing.length === 0) return;

  try {
    const resp = await fetch(
      `${MODRINTH_API}/projects?ids=${encodeURIComponent(JSON.stringify(missing))}`
    );
    if (!resp.ok) return;
    const projects = await resp.json();
    const resolved = [];
    for (const p of projects) {
      if (findExistingIndexBySlugOrProject(p.slug, p.id) >= 0) continue;
      const vers = await fetchProjectVersions(p.id);
      if (vers.length > 0) {
        resolved.push({ name: p.slug, title: p.title, version: vers[0] });
      }
    }
    if (resolved.length > 0) {
      state.pendingDeps = resolved;
      const names = resolved.map((r) => r.title).join(", ");
      els.depBannerText.textContent = `필수 의존성 미포함: ${names}`;
      els.depBanner.hidden = false;
    }
  } catch {
    // Non-critical convenience check
  }
}

function renderModpackList() {
  els.countModrinth.textContent = String(state.modlist.length);
  const q = state.packFilter.trim().toLowerCase();
  const indexed = state.modlist
    .map((entry, idx) => ({ entry, idx }))
    .filter(({ entry }) => {
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.code.toLowerCase().includes(q)
      );
    });

  if (indexed.length === 0) {
    els.modpackList.replaceChildren(
      makeEmptyState(q ? "일치하는 모드가 없습니다." : "아직 등록된 Modrinth 모드가 없습니다.")
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const { entry, idx } of indexed) {
    const row = document.createElement("div");
    row.className = "pack-row";

    const fields = document.createElement("div");
    fields.className = "pack-row-fields";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "input";
    nameInput.value = entry.name;
    nameInput.setAttribute("aria-label", `${entry.name} 이름`);
    nameInput.addEventListener("change", () => {
      const next = nameInput.value.trim();
      if (!next || /[/\\]|\.\./.test(next)) {
        nameInput.value = entry.name;
        showToast("허용되지 않은 모드 이름입니다.");
        return;
      }
      state.modlist[idx].name = next;
      renderJsonPreview();
    });

    const codeInput = document.createElement("input");
    codeInput.type = "text";
    codeInput.className = "input mono";
    codeInput.value = entry.code;
    codeInput.setAttribute("aria-label", `${entry.name} 버전 코드`);
    codeInput.addEventListener("change", () => {
      const next = codeInput.value.trim();
      if (!next || /[/\\]|\.\./.test(next)) {
        codeInput.value = entry.code;
        showToast("허용되지 않은 버전 코드입니다.");
        return;
      }
      state.modlist[idx].code = next;
      renderJsonPreview();
      hydrateVersionMetadata();
    });

    fields.append(nameInput, codeInput);

    const actions = document.createElement("div");
    actions.className = "pack-row-actions";

    const verBtn = document.createElement("button");
    verBtn.type = "button";
    verBtn.className = "btn btn-ghost btn-sm";
    verBtn.textContent = state.openPackPickerIndex === idx ? "닫기" : "버전";
    verBtn.addEventListener("click", () => togglePackVersionPicker(idx));

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "btn btn-ghost btn-sm";
    upBtn.textContent = "↑";
    upBtn.title = "위로 이동";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => moveMod(idx, -1));

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "btn btn-ghost btn-sm";
    downBtn.textContent = "↓";
    downBtn.title = "아래로 이동";
    downBtn.disabled = idx === state.modlist.length - 1;
    downBtn.addEventListener("click", () => moveMod(idx, 1));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger btn-sm";
    delBtn.textContent = "삭제";
    delBtn.addEventListener("click", () => {
      const removed = state.modlist.splice(idx, 1)[0];
      if (state.openPackPickerIndex === idx) state.openPackPickerIndex = null;
      showToast(`${removed.name} 제거됨.`);
      renderAll();
    });

    actions.append(verBtn, upBtn, downBtn, delBtn);

    const sub = document.createElement("div");
    sub.className = "pack-row-sub";
    const meta = state.versionMetaByCode.get(entry.code);
    const verLabel = document.createElement("span");
    verLabel.textContent = meta
      ? `버전 ${meta.version_number} · ${entry.name}.jar`
      : `${entry.name}.jar`;
    sub.append(verLabel);

    const newer = state.updateMap.get(entry.code);
    if (newer && newer.id !== entry.code) {
      const updBtn = document.createElement("button");
      updBtn.type = "button";
      updBtn.className = "update-action";
      updBtn.textContent = `최신 ${newer.version_number} 적용`;
      updBtn.addEventListener("click", () => {
        state.modlist[idx].code = newer.id;
        state.versionMetaByCode.set(newer.id, {
          project_id: newer.project_id,
          version_number: newer.version_number,
          name: newer.name,
          version_type: newer.version_type,
        });
        state.updateMap.delete(entry.code);
        showToast(`${entry.name} -> ${newer.version_number} 업데이트됨.`);
        renderAll();
      });
      sub.append(updBtn);
    }

    row.append(fields, actions, sub);

    if (state.openPackPickerIndex === idx) {
      row.append(buildPackVersionDrawer(idx, entry));
    }

    frag.append(row);
  }

  els.modpackList.replaceChildren(frag);
}

async function togglePackVersionPicker(idx) {
  if (state.openPackPickerIndex === idx) {
    state.openPackPickerIndex = null;
    renderModpackList();
    return;
  }
  state.openPackPickerIndex = idx;
  renderModpackList();

  const entry = state.modlist[idx];
  const meta = state.versionMetaByCode.get(entry.code);
  const projectKey = meta?.project_id || entry.name;
  try {
    await fetchProjectVersions(projectKey);
    renderModpackList();
  } catch (err) {
    showToast(`${entry.name} 버전 조회 실패: ${err.message}`);
  }
}

function buildPackVersionDrawer(idx, entry) {
  const drawer = document.createElement("div");
  drawer.className = "pack-version-drawer";

  const meta = state.versionMetaByCode.get(entry.code);
  const projectKey = meta?.project_id || entry.name;
  const cacheKey = `${projectKey}::${els.filterLoader.value}::${els.filterMcVersion.value}`;
  const versions = state.versionCache.get(cacheKey);

  if (!versions) {
    const loading = document.createElement("span");
    loading.className = "result-meta";
    loading.textContent = "Modrinth 버전 불러오는 중...";
    drawer.append(loading);
    return drawer;
  }

  if (versions.length === 0) {
    const empty = document.createElement("span");
    empty.className = "result-meta";
    empty.textContent = "호환 버전을 찾지 못했습니다. 코드를 직접 입력할 수 있습니다.";
    drawer.append(empty);
    return drawer;
  }

  const select = document.createElement("select");
  select.className = "select mono";
  for (const v of versions) {
    const opt = document.createElement("option");
    opt.value = v.id;
    opt.selected = v.id === entry.code;
    opt.textContent = `${v.version_number} (${v.id})`;
    select.append(opt);
  }

  const applyBtn = document.createElement("button");
  applyBtn.type = "button";
  applyBtn.className = "btn btn-primary btn-sm";
  applyBtn.textContent = "적용";
  applyBtn.addEventListener("click", () => {
    const chosen = versions.find((v) => v.id === select.value);
    state.modlist[idx].code = select.value;
    if (chosen) {
      state.versionMetaByCode.set(chosen.id, {
        project_id: chosen.project_id,
        version_number: chosen.version_number,
        name: chosen.name,
        version_type: chosen.version_type,
      });
    }
    state.openPackPickerIndex = null;
    showToast(`${entry.name} 버전 변경됨.`);
    renderAll();
  });

  drawer.append(select, applyBtn);
  return drawer;
}

function moveMod(idx, delta) {
  const target = idx + delta;
  if (target < 0 || target >= state.modlist.length) return;
  const [item] = state.modlist.splice(idx, 1);
  state.modlist.splice(target, 0, item);
  state.openPackPickerIndex = null;
  renderAll();
}

async function checkAllUpdates() {
  els.btnCheckUpdates.disabled = true;
  els.btnCheckUpdates.textContent = "확인 중...";
  await hydrateVersionMetadata();

  let found = 0;
  for (const entry of state.modlist) {
    const meta = state.versionMetaByCode.get(entry.code);
    const key = meta?.project_id || entry.name;
    try {
      const versions = await fetchProjectVersions(key);
      if (versions.length > 0 && versions[0].id !== entry.code) {
        state.updateMap.set(entry.code, versions[0]);
        found++;
      }
    } catch {
      // Skip unresolved custom slugs
    }
  }

  els.btnCheckUpdates.disabled = false;
  els.btnCheckUpdates.textContent = "최신 버전 확인";
  renderModpackList();
  showToast(
    found > 0
      ? `업데이트 가능한 모드 ${found}개를 찾았습니다.`
      : "모든 모드가 최신 호환 버전입니다."
  );
}

function renderCustomMods() {
  els.countCustom.textContent = String(state.customMods.length);
  if (state.customMods.length === 0) {
    els.customModsList.replaceChildren(
      makeEmptyState("GitHub mods/ 폴더에 등록된 .jar 파일이 없습니다.")
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const mod of state.customMods) {
    const row = document.createElement("div");
    row.className = "custom-row";

    const left = document.createElement("div");
    const name = document.createElement("div");
    name.className = "custom-name mono";
    name.textContent = mod.filename;
    const size = document.createElement("div");
    size.className = "custom-size";
    size.textContent = formatBytes(mod.size);
    left.append(name, size);

    const safeUrl = safeHttpsUrl(mod.url);
    if (safeUrl) {
      const link = document.createElement("a");
      link.className = "btn btn-ghost btn-sm";
      link.href = safeUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "다운로드";
      row.append(left, link);
    } else {
      row.append(left);
    }

    frag.append(row);
  }
  els.customModsList.replaceChildren(frag);
}

function renderJsonPreview() {
  els.jsonPreview.textContent = formatModlistJson();
}

function renderAll() {
  renderSearchResults();
  renderModpackList();
  renderCustomMods();
  renderJsonPreview();
}

function switchTab(tabName) {
  state.activeTab = tabName;
  for (const btn of document.querySelectorAll("[role='tab']")) {
    btn.setAttribute("aria-selected", String(btn.dataset.tab === tabName));
  }
  document.getElementById("panel-modrinth").hidden = tabName !== "modrinth";
  document.getElementById("panel-custom").hidden = tabName !== "custom";
  document.getElementById("panel-json").hidden = tabName !== "json";
}

function parseQuickCode(input) {
  const trimmed = input.trim();
  const verMatch = trimmed.match(/modrinth\.com\/(?:mod|plugin|datapack)\/([^/]+)\/version\/([A-Za-z0-9]+)/i);
  if (verMatch) {
    return { slugHint: verMatch[1], code: verMatch[2] };
  }
  return { slugHint: "", code: trimmed };
}

async function commitToGitHub(token, message) {
  const apiUrl = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/modlist.json`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };

  let sha;
  const getResp = await fetch(apiUrl, { headers });
  if (getResp.ok) {
    const existing = await getResp.json();
    sha = existing.sha;
  } else if (getResp.status !== 404) {
    const errText = await getResp.text();
    throw new Error(`기존 파일 조회 실패 (HTTP ${getResp.status}): ${errText}`);
  }

  const contentBytes = new TextEncoder().encode(formatModlistJson());
  let binary = "";
  for (const b of contentBytes) binary += String.fromCharCode(b);
  const contentB64 = btoa(binary);

  const putResp = await fetch(apiUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      message: message.trim() || "chore: update modlist.json",
      content: contentB64,
      branch: "main",
      ...(sha ? { sha } : {}),
    }),
  });
  if (!putResp.ok) {
    const errData = await putResp.json().catch(() => ({}));
    throw new Error(errData.message || `커밋 실패 (HTTP ${putResp.status})`);
  }
  return putResp.json();
}

// Event bindings
els.searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  searchModrinth(els.searchInput.value);
});

let searchDebounce = null;
els.searchInput.addEventListener("input", () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => searchModrinth(els.searchInput.value), 320);
});

for (const sel of [els.filterMcVersion, els.filterLoader, els.filterSort]) {
  sel.addEventListener("change", () => {
    state.openSearchPickerId = null;
    state.openPackPickerIndex = null;
    searchModrinth(els.searchInput.value);
  });
}

els.quickAddForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { slugHint, code } = parseQuickCode(els.quickCode.value);
  const name = els.quickName.value.trim() || slugHint;
  if (!name || !code || /[/\\]|\.\./.test(name) || /[/\\]|\.\./.test(code)) {
    showToast("모드 이름과 버전 코드를 올바르게 입력하세요.");
    return;
  }
  const existingIdx = state.modlist.findIndex(
    (m) => m.name.toLowerCase() === name.toLowerCase()
  );
  if (existingIdx >= 0) {
    state.modlist[existingIdx].code = code;
    showToast(`${name} 버전 코드를 ${code}로 교체했습니다.`);
  } else {
    state.modlist.push({ name, code });
    showToast(`${name} (${code}) 추가됨.`);
  }
  els.quickName.value = "";
  els.quickCode.value = "";
  renderAll();
  hydrateVersionMetadata();
});

els.btnAddDeps.addEventListener("click", () => {
  for (const dep of state.pendingDeps) {
    if (!state.modlist.some((m) => m.name.toLowerCase() === dep.name.toLowerCase())) {
      state.modlist.push({ name: dep.name, code: dep.version.id });
      state.versionMetaByCode.set(dep.version.id, {
        project_id: dep.version.project_id,
        version_number: dep.version.version_number,
        name: dep.version.name,
        version_type: dep.version.version_type,
      });
    }
  }
  state.pendingDeps = [];
  els.depBanner.hidden = true;
  showToast("필수 의존성 모드가 추가되었습니다.");
  renderAll();
});

els.btnDismissDeps.addEventListener("click", () => {
  state.pendingDeps = [];
  els.depBanner.hidden = true;
});

for (const btn of document.querySelectorAll("[role='tab']")) {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
}

els.packFilter.addEventListener("input", () => {
  state.packFilter = els.packFilter.value;
  renderModpackList();
});

els.btnCheckUpdates.addEventListener("click", checkAllUpdates);
els.btnReloadRemote.addEventListener("click", loadRemoteRepoState);

els.btnCopyJson.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(formatModlistJson());
    showToast(`modlist.json (${state.modlist.length}개 모드) 복사됨.`);
  } catch {
    switchTab("json");
    showToast("클립보드 권한이 없어 JSON 탭을 열었습니다.");
  }
});

els.btnDownloadJson.addEventListener("click", () => {
  const blob = new Blob([formatModlistJson()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "modlist.json";
  a.click();
  URL.revokeObjectURL(url);
  showToast("modlist.json 다운로드 완료.");
});

els.btnOpenImport.addEventListener("click", () => {
  els.importTextarea.value = formatModlistJson();
  els.importDialog.showModal();
});

els.importFile.addEventListener("change", async () => {
  const file = els.importFile.files?.[0];
  if (!file) return;
  els.importTextarea.value = await file.text();
});

els.importForm.addEventListener("submit", (e) => {
  e.preventDefault();
  try {
    const parsed = JSON.parse(els.importTextarea.value);
    state.modlist = normalizeModlistEntries(parsed);
    els.importDialog.close();
    showToast(`${state.modlist.length}개 모드를 불러왔습니다.`);
    renderAll();
    hydrateVersionMetadata();
  } catch (err) {
    showToast(`JSON 오류: ${err.message}`);
  }
});

async function loadAuthSession() {
  try {
    const resp = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (resp.ok) {
      state.auth = await resp.json();
    }
  } catch {
    state.auth = { authenticated: false, oauth_configured: false, login: null, avatar_url: null, can_push: false };
  }
  renderAuthSlot();

  const url = new URL(window.location.href);
  if (url.searchParams.get("auth") === "ok" && state.auth.authenticated) {
    showToast(`GitHub 계정 @${state.auth.login} 로그인 완료.`);
    url.searchParams.delete("auth");
    history.replaceState(null, "", url.pathname);
  } else if (url.searchParams.has("auth_error")) {
    const code = url.searchParams.get("auth_error");
    showToast(`GitHub 로그인 실패: ${code}`);
    url.searchParams.delete("auth_error");
    history.replaceState(null, "", url.pathname);
  }
}

function renderAuthSlot() {
  if (state.auth.authenticated) {
    const wrap = document.createElement("span");
    wrap.className = "auth-user";
    const avatarUrl = safeHttpsUrl(state.auth.avatar_url);
    if (avatarUrl) {
      const img = document.createElement("img");
      img.className = "auth-avatar";
      img.src = avatarUrl;
      img.alt = "";
      wrap.append(img);
    }
    const name = document.createElement("span");
    name.textContent = `@${state.auth.login}`;
    wrap.append(name);

    const logoutBtn = document.createElement("button");
    logoutBtn.type = "button";
    logoutBtn.className = "btn btn-ghost btn-sm";
    logoutBtn.textContent = "로그아웃";
    logoutBtn.addEventListener("click", async () => {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
      state.auth = { ...state.auth, authenticated: false, login: null, avatar_url: null, can_push: false };
      renderAuthSlot();
      showToast("GitHub 로그아웃됨.");
    });
    els.authSlot.replaceChildren(wrap, logoutBtn);
  } else {
    const loginLink = document.createElement("a");
    loginLink.className = "btn btn-secondary";
    loginLink.href = "/api/auth/login";
    loginLink.textContent = "GitHub 로그인";
    if (!state.auth.oauth_configured) {
      loginLink.addEventListener("click", (e) => {
        e.preventDefault();
        openCommitModal();
      });
    }
    els.authSlot.replaceChildren(loginLink);
  }
}

function openCommitModal() {
  const saved = sessionStorage.getItem("megi_gh_token");
  if (saved) {
    els.commitToken.value = saved;
    els.commitRemember.checked = true;
  }
  els.commitError.hidden = true;

  if (state.auth.authenticated) {
    els.commitOauthConnected.hidden = false;
    els.commitOauthDisconnected.hidden = true;
    els.commitPatDetails.open = false;
    els.commitOauthUser.textContent = state.auth.can_push
      ? `로그인됨: @${state.auth.login} (쓰기 권한 확인됨)`
      : `로그인됨: @${state.auth.login} (MRPWorkspace/megimod-release 쓰기 권한 없음)`;
  } else {
    els.commitOauthConnected.hidden = true;
    els.commitOauthDisconnected.hidden = false;
    if (state.auth.oauth_configured) {
      els.commitOauthHint.textContent =
        "GitHub OAuth로 로그인하면 토큰 입력 없이 바로 MRPWorkspace/megimod-release에 커밋할 수 있습니다.";
      els.btnModalGhLogin.hidden = false;
      els.commitPatDetails.open = false;
    } else {
      els.commitOauthHint.textContent =
        "GitHub OAuth Secret(GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET)이 Cloudflare Pages에 아직 미설정 상태입니다. 설정 전에는 아래 PAT으로 커밋할 수 있습니다.";
      els.btnModalGhLogin.hidden = true;
      els.commitPatDetails.open = true;
    }
  }
  els.commitDialog.showModal();
}

async function commitViaOAuth(message) {
  const resp = await fetch("/api/commit-modlist", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      modlist: state.modlist.map((m) => ({ name: m.name.trim(), code: m.code.trim() })),
      message: message.trim() || "chore: update modlist.json",
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `커밋 실패 (HTTP ${resp.status})`);
  }
  return data;
}

els.btnOpenCommit.addEventListener("click", openCommitModal);

els.commitForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const pat = els.commitToken.value.trim();
  const usePat = Boolean(pat) || !state.auth.authenticated;

  if (usePat && !pat) {
    els.commitError.textContent = "GitHub 로그인을 하거나 Token을 입력하세요.";
    els.commitError.hidden = false;
    return;
  }
  if (pat && els.commitRemember.checked) {
    sessionStorage.setItem("megi_gh_token", pat);
  } else if (pat) {
    sessionStorage.removeItem("megi_gh_token");
  }

  els.commitError.hidden = true;
  els.btnConfirmCommit.disabled = true;
  els.btnConfirmCommit.textContent = "커밋 중...";
  try {
    let shortSha = "";
    if (usePat) {
      const res = await commitToGitHub(pat, els.commitMessage.value);
      shortSha = res.commit?.sha?.slice(0, 7) || "";
    } else {
      const res = await commitViaOAuth(els.commitMessage.value);
      shortSha = (res.sha || "").slice(0, 7);
    }
    els.commitDialog.close();
    showToast(`MRPWorkspace/megimod-release 커밋 완료 (${shortSha})`);
    els.syncStatus.textContent = `${REPO_OWNER}/${REPO_NAME} 반영됨 (${shortSha})`;
  } catch (err) {
    els.commitError.textContent = err.message;
    els.commitError.hidden = false;
  } finally {
    els.btnConfirmCommit.disabled = false;
    els.btnConfirmCommit.textContent = "커밋 & 푸시";
  }
});

// Boot
loadAuthSession();
loadRemoteRepoState();
searchModrinth("");
