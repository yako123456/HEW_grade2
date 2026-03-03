async function fetchJson(url) {
  const res = await fetch(url, { headers: { "Accept": "application/json" } });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { ok: res.ok, status: res.status, data };
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function fillList(listEl, users) {
  listEl.innerHTML = "";
  if (!users || users.length === 0) {
    const li = document.createElement("li");
    li.textContent = "(なし)";
    li.style.opacity = "0.7";
    listEl.appendChild(li);
    return;
  }
  users.forEach(u => {
    const li = document.createElement("li");
    const name = u.username ?? "";
    const uid = u.user_id ?? "";
    li.textContent = `${name} (user_id=${uid})`;
    listEl.appendChild(li);
  });
}
async function loadMe() {
  setText("meStatus", "loading...");
  const me = await fetchJson("/api/follow/me");
  if (!me.ok) {
    setText("meStatus", `API error (${me.status}). ログインしてる？`);
    return;
  }
  setText("meStatus", "OK");
  setText("meUserId", me.data.user_id);
  setText("meFollowing", me.data.following_count);
  setText("meFollowers", me.data.follower_count);

  const following = await fetchJson("/api/follow/me/following");
  const followers = await fetchJson("/api/follow/me/followers");

  fillList(document.getElementById("meFollowingList"), following.ok ? following.data.users : []);
  fillList(document.getElementById("meFollowersList"), followers.ok ? followers.data.users : []);
}

async function loadTarget(userId) {
  setText("rawJson", "loading...");
  const r = await fetchJson(`/api/follow/${encodeURIComponent(userId)}`);
  if (!r.ok) {
    setText("rawJson", `API error (${r.status})`);
    setText("targetId", "-");
    setText("targetFollowing", "-");
    setText("targetFollowers", "-");
    return;
  }
  setText("targetId", r.data.user_id);
  setText("targetFollowing", r.data.following_count);
  setText("targetFollowers", r.data.follower_count);
  setText("rawJson", JSON.stringify(r.data, null, 2));
}

function wire() {
  const reload = document.getElementById("btnReload");
  if (reload) reload.addEventListener("click", loadMe);

  const btn = document.getElementById("btnLoadTarget");
  const input = document.getElementById("targetUserId");
  const followLink = document.getElementById("btnFollowLink");

  function updateFollowLink() {
    const id = (input?.value ?? "").trim();
    if (!id) {
      followLink.setAttribute("href", "#");
      followLink.style.pointerEvents = "none";
      followLink.style.opacity = "0.6";
      return;
    }
    followLink.setAttribute("href", `/follow/${encodeURIComponent(id)}`);
    followLink.style.pointerEvents = "auto";
    followLink.style.opacity = "1";
  }

  if (input) input.addEventListener("input", updateFollowLink);
  updateFollowLink();

  if (btn) btn.addEventListener("click", () => {
    const id = (input?.value ?? "").trim();
    if (!id) return;
    loadTarget(id);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  wire();
  loadMe();
});
