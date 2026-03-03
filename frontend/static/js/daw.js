const PIXELS_PER_SECOND = 50;
const TRACK_HEADER_WIDTH = 192;
const MAX_HISTORY_STEPS = 30;

let audioContext = null;
let masterGainNode = null;
let isPlaying = false;
let currentTime = 0;
let startTime = 0;
let animationFrameId = null;

let currentProject = null;
let tracks = [];
let audioBuffers = {};
let scheduledSources = [];

let libraryFiles = [];
let currentFilter = "all";

let draggedAudioId = null;
let draggedAudioSrc = null;
let selectedClipId = null;
let selectedTrackId = null;
let clipClipboard = null;

let historyUndoStack = [];
let historyRedoStack = [];
let applyingHistory = false;

let contextMenuState = { visible: false, clipId: null, trackId: null };
let playheadDragActive = false;
let clipDragInfo = null;

let zoomLevel = 1;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

// ─── Zoom ────────────────────────────────────────────────────────────────────

function setZoom(level) {
  zoomLevel = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, level));
  const el = document.getElementById("zoomLevel");
  if (el) el.textContent = `${Math.round(zoomLevel * 100)}%`;
  renderTracks();
  renderRuler();
}
const zoomIn    = () => setZoom(zoomLevel * 1.25);
const zoomOut   = () => setZoom(zoomLevel / 1.25);
const resetZoom = () => setZoom(1);

// ─── Helpers ─────────────────────────────────────────────────────────────────

const getProjectDuration = () =>
  parseFloat(document.getElementById("projectDuration").value) || 60;

function getClipDuration(clip) {
  const buf = audioBuffers[clip.audio_file_id];
  const real = buf ? buf.duration : (clip.audio_file?.duration || 0);
  const trimEnd = clip.trim_end ?? real;
  return Math.max(0, trimEnd - (clip.trim_start || 0));
}

const findTrack       = id => tracks.find(t => t.id === id) || null;
const findClipInTrack = (track, id) => track?.clips?.find(c => c.id === id) || null;

function findClipById(clipId) {
  for (const track of tracks) {
    const clip = findClipInTrack(track, clipId);
    if (clip) return { track, clip };
  }
  return null;
}

function selectClip(clipId, trackId = null) {
  selectedClipId = clipId;
  selectedTrackId = trackId;
  renderTracks();
}

function cloneClipForCreate(clip) {
  return {
    audio_file_id: clip.audio_file_id,
    start_time:    clip.start_time,
    end_time:      clip.end_time,
    offset:        clip.offset || 0,
    volume:        clip.volume ?? 1,
    fade_in:       clip.fade_in || 0,
    fade_out:      clip.fade_out || 0,
    trim_start:    clip.trim_start || 0,
    trim_end:      clip.trim_end ?? null,
  };
}

function formatTime(s) {
  const m  = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 10);
  return `${m}:${String(ss).padStart(2, "0")}.${ms}`;
}

// ─── History ─────────────────────────────────────────────────────────────────

function pushHistory(action) {
  if (applyingHistory) return;
  historyUndoStack.push(action);
  if (historyUndoStack.length > MAX_HISTORY_STEPS) historyUndoStack.shift();
  historyRedoStack = [];
}

async function applyHistory(direction) {
  const stack = direction === "undo" ? historyUndoStack : historyRedoStack;
  const other = direction === "undo" ? historyRedoStack  : historyUndoStack;
  if (!stack.length) return;
  const action = stack.pop();
  applyingHistory = true;
  try {
    await (direction === "undo" ? action.undo() : action.redo());
  } catch (err) {
    console.error(`History ${direction} failed:`, err);
    showNotification(`${direction === "undo" ? "Undo" : "Redo"} に失敗しました`, "error");
  } finally {
    applyingHistory = false;
  }
  other.push(action);
}

const undoLastAction = () => applyHistory("undo");
const redoLastAction = () => applyHistory("redo");

// ─── Server API ──────────────────────────────────────────────────────────────

async function clipFetch(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} failed`);
  return method === "DELETE" ? null : res.json();
}

const updateClipOnServer = (id, updates) => clipFetch("PUT",    `/api/clips/${id}`, updates);
const deleteClipOnServer = id            => clipFetch("DELETE", `/api/clips/${id}`);

async function createClipOnServer(trackId, data, srcUrl = null) {
  const clip = await clipFetch("POST", `/api/tracks/${trackId}/clips`, data);
  const buf  = await loadAudioBuffer(clip.audio_file_id, srcUrl || `/api/audio/${clip.audio_file_id}`);
  if (buf && clip.audio_file) clip.audio_file.duration = buf.duration;
  return clip;
}

// ─── Local state mutations ────────────────────────────────────────────────────

function applyClipUpdateLocal(clipId, updates) {
  const r = findClipById(clipId);
  if (r) Object.assign(r.clip, updates);
  return r;
}

function removeClipLocal(clipId) {
  for (const track of tracks) {
    const idx = track.clips?.findIndex(c => c.id === clipId) ?? -1;
    if (idx !== -1) {
      const [removed] = track.clips.splice(idx, 1);
      return { track, removed, index: idx };
    }
  }
  return null;
}

function insertClipLocal(trackId, clip, index = null) {
  const track = findTrack(trackId);
  if (!track) return;
  if (!track.clips) track.clips = [];
  (index === null || index < 0 || index > track.clips.length)
    ? track.clips.push(clip)
    : track.clips.splice(index, 0, clip);
}

// ─── Playhead / seek ─────────────────────────────────────────────────────────

function seekToTime(time) {
  currentTime = Math.max(0, Math.min(getProjectDuration(), time));
  updatePlayheadPosition();
  updateTimeDisplay();
  if (isPlaying && audioContext) {
    startTime = audioContext.currentTime - currentTime;
    scheduleAllClips();
  }
}

function updatePlayheadByClientX(clientX) {
  const tc   = document.getElementById("timelineContainer");
  if (!tc) return;
  const rect = tc.getBoundingClientRect();
  const x    = clientX - rect.left + tc.scrollLeft - TRACK_HEADER_WIDTH;
  seekToTime(Math.max(0, x / (PIXELS_PER_SECOND * zoomLevel)));
}

// ─── Context menu ────────────────────────────────────────────────────────────

function showClipContextMenu(x, y, clipId, trackId) {
  const menu = document.getElementById("clipContextMenu");
  if (!menu) return;
  contextMenuState = { visible: true, clipId, trackId };
  menu.style.cssText = `left:${x}px;top:${y}px`;
  menu.classList.remove("hidden");
}

function hideClipContextMenu() {
  contextMenuState.visible = false;
  document.getElementById("clipContextMenu")?.classList.add("hidden");
}

// ─── Audio context ───────────────────────────────────────────────────────────

async function initAudioContext() {
  if (!audioContext) {
    audioContext   = new (window.AudioContext || window.webkitAudioContext)();
    masterGainNode = audioContext.createGain();
    masterGainNode.connect(audioContext.destination);
  }
  if (audioContext.state === "suspended") await audioContext.resume();
}

async function loadAudioBuffer(audioId, url) {
  if (audioBuffers[audioId]) return audioBuffers[audioId];
  try {
    const res    = await fetch(url);
    const arr    = await res.arrayBuffer();
    const buffer = await audioContext.decodeAudioData(arr);
    audioBuffers[audioId] = buffer;
    return buffer;
  } catch (err) {
    console.error(`Error loading buffer ${audioId}:`, err);
    return null;
  }
}

document.addEventListener("click", async () => {
  if (audioContext?.state === "suspended") await audioContext.resume();
});

// ─── Library ─────────────────────────────────────────────────────────────────

async function loadLibrary() {
  try {
    const url = currentFilter === "all" ? "/api/audio" : `/api/audio?category=${currentFilter}`;
    const res = await fetch(url, { credentials: "same-origin" });
    libraryFiles = res.ok ? await res.json() : [];
  } catch { libraryFiles = []; }
  renderLibrary();
}

function renderLibrary() {
  const container = document.getElementById("libraryList");
  const term      = document.getElementById("librarySearch").value.toLowerCase();
  const filtered  = libraryFiles.filter(f =>
    (f.title || "").toLowerCase().includes(term) ||
    (f.original_filename || "").toLowerCase().includes(term)
  );

  if (!filtered.length) {
    container.innerHTML = `<div class="text-center py-8 text-gray-500 text-sm">No audio files found.<br>
      <button onclick="document.getElementById('uploadModal').classList.remove('hidden')" class="text-accent-purple hover:underline mt-2">Upload one</button></div>`;
    return;
  }

  container.innerHTML = filtered.map(file => `
    <div class="library-item bg-dark-700 rounded p-3 cursor-grab hover:bg-dark-600 transition-colors"
         draggable="true" data-audio-id="${file.id}" data-src="/api/audio/${file.id}"
         data-title="${file.title}" data-duration="${file.duration || 0}" data-filename="${file.filename}">
      <div class="flex items-center gap-3">
        <button onclick="previewAudio(${file.id},event)" class="w-8 h-8 bg-dark-600 rounded-full flex items-center justify-center hover:bg-dark-500 flex-shrink-0 preview-btn" data-id="${file.id}">
          <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
        </button>
        <div class="flex-1 min-w-0">
          <div class="text-sm font-medium truncate">${file.title || file.original_filename}</div>
          <div class="text-xs text-gray-500">${file.duration ? file.duration.toFixed(1) + "s" : "--"} · ${file.category}</div>
        </div>
        <button onclick="deleteLibraryAudio(${file.id},event)" class="w-7 h-7 bg-dark-600 rounded flex items-center justify-center hover:bg-red-600/40 flex-shrink-0" title="Delete audio">
          <svg class="w-4 h-4 text-red-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
          </svg>
        </button>
      </div>
    </div>`
  ).join("");

  container.querySelectorAll(".library-item").forEach(item => {
    item.addEventListener("dragstart", handleDragStart);
    item.addEventListener("dragend",   handleDragEnd);
  });
}

async function deleteLibraryAudio(audioId, event) {
  event.stopPropagation();
  if (!confirm("この音源を削除しますか？\nタイムライン上で使用中のクリップも削除されます。")) return;

  try {
    const res  = await fetch(`/api/audio/${audioId}`, { method: "DELETE", credentials: "same-origin" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showNotification(data.error || "音源の削除に失敗しました", "error"); return; }

    if (previewingId === audioId && previewSource) {
      previewSource.stop();
      previewSource = previewingId = null;
    }
    delete audioBuffers[audioId];

    let removed = 0;
    tracks.forEach(t => {
      if (!t.clips) return;
      const before = t.clips.length;
      t.clips = t.clips.filter(c => c.audio_file_id !== audioId);
      removed += before - t.clips.length;
    });
    libraryFiles = libraryFiles.filter(f => f.id !== audioId);
    renderTracks();
    await loadLibrary();
    showNotification(`音源を削除しました${removed > 0 ? `（${removed}クリップも削除）` : ""}`);
  } catch (err) {
    console.error(err);
    showNotification("音源の削除に失敗しました", "error");
  }
}

function filterLibrary(category) {
  currentFilter = category;
  document.querySelectorAll(".lib-filter").forEach(btn => {
    btn.classList.toggle("active",    btn.dataset.filter === category);
    btn.classList.toggle("bg-dark-600", btn.dataset.filter === category);
    btn.classList.toggle("bg-dark-700", btn.dataset.filter !== category);
  });
  loadLibrary();
}

// ─── Preview ──────────────────────────────────────────────────────────────────

let previewSource  = null;
let previewingId   = null;

async function previewAudio(audioId, event) {
  event.stopPropagation();
  await initAudioContext();

  if (previewingId === audioId && previewSource) {
    previewSource.stop();
    previewSource = previewingId = null;
    updatePreviewButton(audioId, false);
    return;
  }
  if (previewSource) { previewSource.stop(); updatePreviewButton(previewingId, false); }

  const buffer = await loadAudioBuffer(audioId, `/api/audio/${audioId}`);
  if (!buffer) return;

  previewSource = audioContext.createBufferSource();
  previewSource.buffer = buffer;
  previewSource.connect(masterGainNode);
  previewSource.start();
  previewingId = audioId;
  updatePreviewButton(audioId, true);
  previewSource.onended = () => {
    updatePreviewButton(audioId, false);
    previewSource = previewingId = null;
  };
}

function updatePreviewButton(audioId, playing) {
  const btn = document.querySelector(`.preview-btn[data-id="${audioId}"]`);
  if (!btn) return;
  btn.innerHTML = playing
    ? '<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>'
    : '<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
}

// ─── Projects ────────────────────────────────────────────────────────────────

async function loadProjects() {
  try {
    const res = await fetch("/api/projects");
    if (!res.ok) return;
    const projects = await res.json();
    document.getElementById("projectSelect").innerHTML =
      '<option value="">New Project</option>' +
      projects.map(p => `<option value="${p.id}">${p.name}</option>`).join("");
  } catch (err) { console.error(err); }
}

async function loadProject(projectId) {
  if (!projectId) {
    currentProject = null;
    tracks = [];
    historyUndoStack = historyRedoStack = [];
    selectedClipId = selectedTrackId = clipClipboard = null;
    seekToTime(0);
    document.getElementById("projectName").value = "Untitled Project";
    const bpm = document.getElementById("projectBpm");
    if (bpm) bpm.value = 120;
    document.getElementById("projectDuration").value = 60;
    renderTracks(); renderRuler();
    return;
  }

  try {
    const res = await fetch(`/api/projects/${projectId}`);
    if (!res.ok) { showNotification("プロジェクトの読み込みに失敗しました", "error"); return; }
    currentProject = await res.json();

    document.getElementById("projectName").value = currentProject.name;
    const bpmEl = document.getElementById("projectBpm");
    if (bpmEl && currentProject.bpm !== undefined) bpmEl.value = currentProject.bpm;
    document.getElementById("projectDuration").value = currentProject.duration;

    tracks = currentProject.tracks;
    historyUndoStack = historyRedoStack = [];
    selectedClipId = selectedTrackId = clipClipboard = null;
    seekToTime(0);

    await initAudioContext();

    const ids = new Set(tracks.flatMap(t => (t.clips || []).map(c => c.audio_file_id)));
    await Promise.all([...ids].map(id => loadAudioBuffer(id, `/api/audio/${id}`)));

    for (const track of tracks)
      for (const clip of track.clips || []) {
        const buf = audioBuffers[clip.audio_file_id];
        if (buf && clip.audio_file) clip.audio_file.duration = buf.duration;
      }

    renderTracks(); renderRuler(); updateTotalTime();
  } catch (err) {
    console.error(err);
    showNotification("Error loading project data", "error");
  }
}

async function saveProject() {
  const name     = document.getElementById("projectName").value;
  const bpmEl    = document.getElementById("projectBpm");
  const bpm      = bpmEl ? parseInt(bpmEl.value) : 120;
  const duration = parseFloat(document.getElementById("projectDuration").value);

  try {
    if (currentProject) {
      const res = await fetch(`/api/projects/${currentProject.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, bpm, duration }),
      });
      if (!res.ok) throw new Error("Save failed");
      Object.assign(currentProject, { name, bpm, duration });
    } else {
      const res = await fetch("/api/projects", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, bpm, duration }),
      });
      if (!res.ok) throw new Error("Save failed");
      currentProject = await res.json();
      await loadProjects();
      document.getElementById("projectSelect").value = currentProject.id;
    }
    showNotification("Project saved!");
  } catch (err) {
    console.error(err);
    showNotification("Error saving project", "error");
  }
}

async function deleteCurrentProject() {
  if (!currentProject) { showNotification("削除するプロジェクトがありません", "error"); return; }
  if (!confirm(`プロジェクト「${currentProject.name}」を削除しますか？`)) return;
  try {
    const res = await fetch(`/api/projects/${currentProject.id}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Delete failed");
    historyUndoStack = historyRedoStack = [];
    clipClipboard = null;
    await loadProjects();
    document.getElementById("projectSelect").value = "";
    await loadProject(null);
    showNotification("プロジェクトを削除しました");
  } catch (err) {
    console.error(err);
    showNotification("プロジェクト削除に失敗しました", "error");
  }
}

// ─── Tracks ──────────────────────────────────────────────────────────────────

async function addTrack() {
  if (!currentProject) await saveProject();
  try {
    const res   = await fetch(`/api/projects/${currentProject.id}/tracks`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: `Track ${tracks.length + 1}` }),
    });
    tracks.push(await res.json());
    renderTracks();
  } catch (err) { console.error(err); }
}

async function deleteTrack(trackId) {
  try {
    await fetch(`/api/tracks/${trackId}`, { method: "DELETE" });
    tracks = tracks.filter(t => t.id !== trackId);
    renderTracks();
  } catch (err) { console.error(err); }
}

async function updateTrack(trackId, updates) {
  try {
    await fetch(`/api/tracks/${trackId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    const t = tracks.find(t => t.id === trackId);
    if (t) Object.assign(t, updates);
  } catch (err) { console.error(err); }
}

function toggleTrackFlag(trackId, flag) {
  const track = tracks.find(t => t.id === trackId);
  if (!track) return;
  track[flag] = !track[flag];
  updateTrack(trackId, { [flag]: track[flag] });
  renderTracks();
}
const toggleMute = id => toggleTrackFlag(id, "is_muted");
const toggleSolo = id => toggleTrackFlag(id, "is_solo");

// ─── Render ───────────────────────────────────────────────────────────────────

function renderTracks() {
  const container = document.getElementById("tracksContainer");
  const playhead  = document.getElementById("playhead");
  const duration  = getProjectDuration();
  const timelineW = duration * PIXELS_PER_SECOND * zoomLevel;

  if (!tracks.length) {
    container.innerHTML = `${playhead.outerHTML}
      <div class="flex items-center justify-center h-64 text-gray-500">
        <div class="text-center"><p class="mb-4">No tracks yet</p>
          <button onclick="addTrack()" class="text-accent-purple hover:underline">Add your first track</button>
        </div></div>`;
    return;
  }

  container.innerHTML = `${playhead.outerHTML}
    ${tracks.map(track => `
      <div class="track-row flex border-b border-dark-700" data-track-id="${track.id}">
        <div class="w-48 flex-shrink-0 bg-dark-800 border-r border-dark-600 p-3">
          <div class="flex items-center justify-between mb-2">
            <input type="text" value="${track.name}" onchange="updateTrack(${track.id},{name:this.value})"
              class="bg-transparent text-sm font-medium w-24 focus:outline-none focus:bg-dark-700 px-1 rounded">
            <button onclick="deleteTrack(${track.id})" class="text-gray-500 hover:text-red-400">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
              </svg>
            </button>
          </div>
          <div class="flex items-center gap-2 mb-2">
            <button onclick="toggleMute(${track.id})" class="px-2 py-1 text-xs rounded ${track.is_muted ? "bg-red-500/30 text-red-400" : "bg-dark-600 text-gray-400 hover:bg-dark-500"}">M</button>
            <button onclick="toggleSolo(${track.id})" class="px-2 py-1 text-xs rounded ${track.is_solo ? "bg-yellow-500/30 text-yellow-400" : "bg-dark-600 text-gray-400 hover:bg-dark-500"}">S</button>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-xs text-gray-500">Vol</span>
            <input type="range" min="0" max="1" step="0.01" value="${track.volume}"
              onchange="updateTrack(${track.id},{volume:parseFloat(this.value)})" class="flex-1">
          </div>
        </div>
        <div class="track-timeline flex-1 h-24 bg-dark-900 relative timeline-grid"
             style="min-width:${timelineW}px" data-track-id="${track.id}">
          ${renderClips(track)}
        </div>
      </div>`
    ).join("")}`;

  container.querySelectorAll(".track-timeline").forEach(el => {
    el.addEventListener("dragover",  handleDragOver);
    el.addEventListener("dragleave", handleDragLeave);
    el.addEventListener("drop",      handleDrop);
  });

  container.querySelectorAll(".audio-clip").forEach(el => {
    el.addEventListener("mousedown",   handleClipMouseDown);
    el.addEventListener("click",       handleClipClick);
    el.addEventListener("contextmenu", handleClipContextMenu);
  });

  document.getElementById("playhead")?.addEventListener("mousedown", handlePlayheadMouseDown);
}

function renderClips(track) {
  if (!track.clips?.length) return "";
  const colors = ["#7c3aed","#3b82f6","#06b6d4","#10b981","#f59e0b","#ef4444"];

  return track.clips.map((clip, i) => {
    const buf      = audioBuffers[clip.audio_file_id];
    const real     = buf ? buf.duration : (clip.audio_file.duration || 0);
    const trimSt   = clip.trim_start || 0;
    const trimEn   = clip.trim_end ?? real;
    const dur      = Math.max(0.5, trimEn - trimSt);
    const left     = clip.start_time * PIXELS_PER_SECOND * zoomLevel;
    const width    = dur * PIXELS_PER_SECOND * zoomLevel;
    const color    = colors[i % colors.length];
    const wave     = generateWaveformFromBuffer(clip.audio_file_id);
    const selected = selectedClipId === clip.id;
    const shadow   = selected ? "0 0 0 2px #c084fc, 0 4px 10px rgba(124,58,237,0.4)" : `0 2px 8px ${color}20`;

    const fades = `
      ${clip.fade_in  > 0 ? `<div class="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-black/60 to-transparent" style="width:${Math.min((clip.fade_in / dur)*100,50)}%"></div>` : ""}
      ${clip.fade_out > 0 ? `<div class="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-black/60 to-transparent" style="width:${Math.min((clip.fade_out/dur)*100,50)}%"></div>` : ""}`;

    return `
      <div class="audio-clip absolute top-2 bottom-2 rounded overflow-hidden cursor-move"
           style="left:${left}px;width:${width}px;background:linear-gradient(135deg,${color}40,${color}20);border:1px solid ${color}60;box-shadow:${shadow}"
           data-clip-id="${clip.id}" data-track-id="${track.id}" data-start-time="${clip.start_time}"
           ondblclick="openClipEditor(${track.id},${clip.id})">
        <div class="h-full w-full relative">
          ${fades}
          <div class="absolute inset-0 flex items-center justify-center">
            <svg class="w-full h-full" viewBox="0 0 100 20" preserveAspectRatio="none">
              <defs><linearGradient id="wg${clip.id}" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%"   style="stop-color:${color};stop-opacity:.8"/>
                <stop offset="50%"  style="stop-color:${color};stop-opacity:1"/>
                <stop offset="100%" style="stop-color:${color};stop-opacity:.8"/>
              </linearGradient></defs>
              <path d="${wave}" stroke="url(#wg${clip.id})" fill="none" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="absolute top-1 left-2 text-xs font-medium truncate pr-8 bg-black/40 px-1 rounded" style="max-width:${Math.max(width-40,60)}px">
            ${clip.audio_file.title || "Audio"}
          </div>
          <button onclick="deleteClip(${clip.id},event)" class="absolute top-1 right-1 w-5 h-5 bg-black/50 rounded flex items-center justify-center hover:bg-black/80 transition-colors">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>
        </div>
      </div>`;
  }).join("");
}

let waveformCache = {};

function generateWaveformFromBuffer(audioId) {
  if (waveformCache[audioId]) return waveformCache[audioId];

  const buffer = audioBuffers[audioId];
  if (!buffer) {
    let p = "";
    for (let i = 0; i <= 100; i += 2) p += `L${i},${10 + (Math.random()*8-4)*Math.sin(i*0.3)} `;
    return p;
  }

  const raw    = buffer.getChannelData(0);
  const n      = 100;
  const block  = Math.floor(raw.length / n);
  if (!block) return "";

  const data   = Array.from({ length: n }, (_, i) => {
    let sum = 0;
    for (let j = 0; j < block; j++) sum += Math.abs(raw[i * block + j]);
    return sum / block;
  });
  const max    = Math.max(...data);
  const scale  = max > 0 ? 8 / max : 1;
  const path   = data.map((v, i) => {
    const x = (i / n) * 100;
    const a = v * scale;
    return `M${x},${10-a} L${x},${10+a}`;
  }).join(" ");

  waveformCache[audioId] = path;
  return path;
}

function renderRuler() {
  const ruler    = document.getElementById("timelineRuler");
  const duration = getProjectDuration();
  ruler.style.minWidth = `${duration * PIXELS_PER_SECOND * zoomLevel}px`;

  const step = zoomLevel >= 2 ? 0.5 : zoomLevel >= 1 ? 1 : zoomLevel >= 0.5 ? 2 : 5;
  let html = "";
  for (let i = 0; i <= duration; i += step) {
    const left = i * PIXELS_PER_SECOND * zoomLevel;
    const m    = Math.floor(i / 60);
    const s    = i % 60;
    const lbl  = step < 1
      ? `${m}:${String(s).padStart(2,"0")}.${((i%1)*10).toFixed(0)}`
      : `${m}:${String(s).padStart(2,"0")}`;
    html += `<div class="absolute text-xs text-gray-500" style="left:${left}px;top:50%;transform:translateY(-50%)">${lbl}</div>`;
  }
  ruler.innerHTML = html;
}

// ─── Drag & Drop (library → timeline) ───────────────────────────────────────

function handleDragStart(e) {
  draggedAudioId  = parseInt(e.currentTarget.dataset.audioId);
  draggedAudioSrc = e.currentTarget.dataset.src;
  e.currentTarget.classList.add("dragging");
  e.dataTransfer.effectAllowed = "copy";
  e.dataTransfer.setData("text/plain", draggedAudioId);
}

function handleDragEnd(e) {
  e.target.classList.remove("dragging");
  draggedAudioId = draggedAudioSrc = null;
}

function handleDragOver(e)  { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; e.currentTarget.classList.add("drag-over"); }
function handleDragLeave(e) { e.currentTarget.classList.remove("drag-over"); }

async function handleDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.remove("drag-over");
  await initAudioContext();

  const trackId   = parseInt(e.currentTarget.dataset.trackId);
  const rect      = e.currentTarget.getBoundingClientRect();
  const startTime = Math.max(0, (e.clientX - rect.left) / (PIXELS_PER_SECOND * zoomLevel));

  let audioId = draggedAudioId || parseInt(e.dataTransfer.getData("text/plain"));
  if (!audioId) return;

  if (!draggedAudioSrc) {
    const f = libraryFiles.find(f => f.id === audioId);
    if (f) draggedAudioSrc = `/api/audio/${f.id}`;
  }
  await addClipToTrack(trackId, audioId, startTime, draggedAudioSrc);
}

async function addClipToTrack(trackId, audioFileId, startTime, srcUrl = null) {
  try {
    const payload = { audio_file_id: audioFileId, start_time: startTime };
    const newClip = await createClipOnServer(trackId, payload, srcUrl);
    insertClipLocal(trackId, newClip);
    selectedClipId  = newClip.id;
    selectedTrackId = trackId;
    let activeId = newClip.id;

    pushHistory({
      label: "add clip",
      undo: async () => {
        await deleteClipOnServer(activeId); removeClipLocal(activeId);
        if (selectedClipId === activeId) selectedClipId = selectedTrackId = null;
        renderTracks();
      },
      redo: async () => {
        const r = await createClipOnServer(trackId, payload, srcUrl);
        activeId = r.id; insertClipLocal(trackId, r);
        selectedClipId = activeId; selectedTrackId = trackId;
        renderTracks();
      },
    });
    renderTracks();
  } catch (err) { console.error(err); showNotification("Failed to add clip", "error"); }
}

// ─── Clip operations ─────────────────────────────────────────────────────────

async function deleteClip(clipId, event) {
  event.stopPropagation();
  await deleteClipById(clipId);
  renderTracks();
}

function handleClipClick(e) {
  e.stopPropagation();
  selectClip(parseInt(e.currentTarget.dataset.clipId, 10), parseInt(e.currentTarget.dataset.trackId, 10));
}

function handleClipContextMenu(e) {
  e.preventDefault(); e.stopPropagation();
  const clipId  = parseInt(e.currentTarget.dataset.clipId, 10);
  const trackId = parseInt(e.currentTarget.dataset.trackId, 10);
  selectClip(clipId, trackId);
  showClipContextMenu(e.pageX, e.pageY, clipId, trackId);
}

async function deleteClipById(clipId) {
  const found = findClipById(clipId);
  if (!found) return;
  const { track, clip } = found;
  const snap    = structuredClone(clip);
  const idx     = track.clips.findIndex(c => c.id === clipId);
  let activeId  = clipId;

  await deleteClipOnServer(activeId);
  removeClipLocal(activeId);
  if (selectedClipId === activeId) selectedClipId = selectedTrackId = null;

  pushHistory({
    label: "delete clip",
    undo: async () => {
      const r = await createClipOnServer(track.id, cloneClipForCreate(snap));
      activeId = r.id; insertClipLocal(track.id, r, idx);
      selectedClipId = activeId; selectedTrackId = track.id;
      renderTracks();
    },
    redo: async () => {
      await deleteClipOnServer(activeId); removeClipLocal(activeId);
      if (selectedClipId === activeId) selectedClipId = selectedTrackId = null;
      renderTracks();
    },
  });
}

async function duplicateClipAtTime(clipId, targetTime) {
  const found = findClipById(clipId);
  if (!found) return;
  const { clip, track } = found;
  const payload = { ...cloneClipForCreate(clip), start_time: Math.max(0, targetTime) };
  const created = await createClipOnServer(track.id, payload, clip.audio_file?.src);
  insertClipLocal(track.id, created);
  selectedClipId = created.id; selectedTrackId = track.id;
  let activeId = created.id;

  pushHistory({
    label: "duplicate clip",
    undo: async () => {
      await deleteClipOnServer(activeId); removeClipLocal(activeId);
      if (selectedClipId === activeId) { selectedClipId = clipId; selectedTrackId = track.id; }
      renderTracks();
    },
    redo: async () => {
      const r = await createClipOnServer(track.id, payload, clip.audio_file?.src);
      activeId = r.id; insertClipLocal(track.id, r);
      selectedClipId = activeId; selectedTrackId = track.id;
      renderTracks();
    },
  });
}

async function splitClipAtPlayhead(clipId) {
  const found = findClipById(clipId);
  if (!found) return;
  const { track, clip }  = found;
  const orig             = structuredClone(clip);
  const splitOffset      = currentTime - clip.start_time;
  const totalDur         = getClipDuration(clip);

  if (splitOffset <= 0 || splitOffset >= totalDur) {
    showNotification("再生位置がクリップ範囲外です", "error"); return;
  }

  const rightTrimSt  = (clip.trim_start || 0) + splitOffset;
  const leftUpdates  = { trim_end: rightTrimSt };
  await updateClipOnServer(clip.id, leftUpdates);
  applyClipUpdateLocal(clip.id, leftUpdates);

  const rightPayload = { ...cloneClipForCreate(clip), start_time: currentTime, trim_start: rightTrimSt, trim_end: orig.trim_end ?? null };
  const right        = await createClipOnServer(track.id, rightPayload, clip.audio_file?.src);
  insertClipLocal(track.id, right);
  selectedClipId = right.id; selectedTrackId = track.id;
  let rightId = right.id;

  pushHistory({
    label: "split clip",
    undo: async () => {
      await updateClipOnServer(orig.id, { trim_start: orig.trim_start || 0, trim_end: orig.trim_end ?? null, start_time: orig.start_time });
      applyClipUpdateLocal(orig.id, { trim_start: orig.trim_start || 0, trim_end: orig.trim_end ?? null, start_time: orig.start_time });
      await deleteClipOnServer(rightId); removeClipLocal(rightId);
      selectedClipId = orig.id; selectedTrackId = track.id;
      renderTracks();
    },
    redo: async () => {
      await updateClipOnServer(orig.id, leftUpdates);
      applyClipUpdateLocal(orig.id, leftUpdates);
      const r = await createClipOnServer(track.id, rightPayload, clip.audio_file?.src);
      rightId = r.id; insertClipLocal(track.id, r);
      selectedClipId = rightId; selectedTrackId = track.id;
      renderTracks();
    },
  });
}

function copySelectedClip() {
  if (!selectedClipId) return;
  const found = findClipById(selectedClipId);
  if (!found) return;
  clipClipboard = { trackId: found.track.id, clip: structuredClone(found.clip) };
  showNotification("クリップをコピーしました");
}

async function pasteClipAtPlayhead() {
  if (!clipClipboard) return;
  const track   = findTrack(clipClipboard.trackId) || tracks[0];
  if (!track) return;
  const payload = { ...cloneClipForCreate(clipClipboard.clip), start_time: currentTime };
  const created = await createClipOnServer(track.id, payload, clipClipboard.clip.audio_file?.src);
  insertClipLocal(track.id, created);
  selectedClipId = created.id; selectedTrackId = track.id;
  let activeId = created.id;

  pushHistory({
    label: "paste clip",
    undo: async () => {
      await deleteClipOnServer(activeId); removeClipLocal(activeId);
      if (selectedClipId === activeId) selectedClipId = selectedTrackId = null;
      renderTracks();
    },
    redo: async () => {
      const r = await createClipOnServer(track.id, payload, clipClipboard.clip.audio_file?.src);
      activeId = r.id; insertClipLocal(track.id, r);
      selectedClipId = activeId; selectedTrackId = track.id;
      renderTracks();
    },
  });
}

// ─── Clip drag (timeline) ────────────────────────────────────────────────────

function handleClipMouseDown(e) {
  if (e.target.tagName === "BUTTON" || e.target.closest("button") || e.button !== 0) return;
  const el        = e.currentTarget;
  const clipId    = parseInt(el.dataset.clipId);
  const trackId   = parseInt(el.dataset.trackId, 10);
  const startTime = parseFloat(el.dataset.startTime);
  const offsetX   = e.clientX - el.getBoundingClientRect().left;

  selectedClipId = clipId; selectedTrackId = trackId;
  hideClipContextMenu();
  clipDragInfo = { clipId, trackId, startTime, offsetX, element: el };
  el.classList.add("dragging");

  document.addEventListener("mousemove", handleClipDrag);
  document.addEventListener("mouseup",   handleClipDragEnd);
}

function handleClipDrag(e) {
  if (!clipDragInfo) return;
  const rect    = clipDragInfo.element.parentElement.getBoundingClientRect();
  const newTime = Math.max(0, (e.clientX - rect.left - clipDragInfo.offsetX) / (PIXELS_PER_SECOND * zoomLevel));
  clipDragInfo.element.style.left  = `${newTime * PIXELS_PER_SECOND * zoomLevel}px`;
  clipDragInfo.newStartTime = newTime;
}

async function handleClipDragEnd() {
  if (!clipDragInfo) return;
  clipDragInfo.element.classList.remove("dragging");

  const { clipId, startTime: prev, newStartTime: next } = clipDragInfo;
  if (next !== undefined && next !== prev) {
    try {
      await updateClipOnServer(clipId, { start_time: next });
      applyClipUpdateLocal(clipId, { start_time: next });
      pushHistory({
        label: "move clip",
        undo: async () => { await updateClipOnServer(clipId, { start_time: prev }); applyClipUpdateLocal(clipId, { start_time: prev }); renderTracks(); },
        redo: async () => { await updateClipOnServer(clipId, { start_time: next }); applyClipUpdateLocal(clipId, { start_time: next }); renderTracks(); },
      });
    } catch (err) { console.error(err); renderTracks(); }
  }

  clipDragInfo = null;
  document.removeEventListener("mousemove", handleClipDrag);
  document.removeEventListener("mouseup",   handleClipDragEnd);
}

// ─── Playhead drag ───────────────────────────────────────────────────────────

function handlePlayheadMouseDown(e) {
  e.preventDefault(); e.stopPropagation();
  playheadDragActive = true;
  updatePlayheadByClientX(e.clientX);
  document.addEventListener("mousemove", handlePlayheadDragMove);
  document.addEventListener("mouseup",   handlePlayheadDragEnd);
}

function handlePlayheadDragMove(e) { if (playheadDragActive) updatePlayheadByClientX(e.clientX); }
function handlePlayheadDragEnd()   {
  playheadDragActive = false;
  document.removeEventListener("mousemove", handlePlayheadDragMove);
  document.removeEventListener("mouseup",   handlePlayheadDragEnd);
}

// ─── Playback ────────────────────────────────────────────────────────────────

async function togglePlayback() {
  await initAudioContext();
  isPlaying ? pausePlayback() : startPlayback();
}

function startPlayback() {
  if (!tracks.length) return;
  isPlaying = true;
  startTime = audioContext.currentTime - currentTime;
  document.getElementById("playIcon").classList.add("hidden");
  document.getElementById("pauseIcon").classList.remove("hidden");
  scheduleAllClips();
  updatePlayhead();
}

function pausePlayback() {
  isPlaying = false;
  document.getElementById("playIcon").classList.remove("hidden");
  document.getElementById("pauseIcon").classList.add("hidden");
  stopAllScheduledSources();
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
}

function stopPlayback() {
  pausePlayback();
  currentTime = 0;
  updatePlayheadPosition();
  updateTimeDisplay();
}

function scheduleAllClips() {
  stopAllScheduledSources();
  const hasSolo = tracks.some(t => t.is_solo);

  for (const track of tracks) {
    if (track.is_muted || (hasSolo && !track.is_solo)) continue;

    for (const clip of track.clips) {
      const buffer = audioBuffers[clip.audio_file_id];
      if (!buffer) continue;

      const trimSt    = clip.trim_start || 0;
      const trimEn    = clip.trim_end ?? buffer.duration;
      const trimDur   = Math.max(0, trimEn - trimSt);
      const clipEnd   = clip.start_time + trimDur;
      if (clipEnd < currentTime) continue;

      const source    = audioContext.createBufferSource();
      source.buffer   = buffer;
      const clipGain  = audioContext.createGain();
      const trackGain = audioContext.createGain();
      source.connect(clipGain); clipGain.connect(trackGain); trackGain.connect(masterGainNode);

      const vol       = clip.volume ?? 1;
      trackGain.gain.setValueAtTime(track.volume ?? 1, audioContext.currentTime);

      let when       = audioContext.currentTime;
      let playOffset = 0;
      if (clip.start_time > currentTime) {
        when = audioContext.currentTime + (clip.start_time - currentTime);
      } else {
        playOffset = currentTime - clip.start_time;
      }
      if (playOffset >= trimDur) continue;

      const playDur  = Math.max(0, trimDur - playOffset);
      const fadeIn   = clip.fade_in  || 0;
      const fadeOut  = clip.fade_out || 0;

      clipGain.gain.cancelScheduledValues(audioContext.currentTime);
      if (fadeIn > 0 && playOffset < fadeIn) {
        clipGain.gain.setValueAtTime(playOffset > 0 ? (playOffset / fadeIn) * vol : 0, when);
        clipGain.gain.linearRampToValueAtTime(vol, when + (fadeIn - playOffset));
      } else {
        clipGain.gain.setValueAtTime(vol, when);
      }
      if (fadeOut > 0) {
        const foStart = trimDur - fadeOut;
        if (playOffset < foStart) {
          clipGain.gain.setValueAtTime(vol, when + (foStart - playOffset));
          clipGain.gain.linearRampToValueAtTime(0, when + (foStart - playOffset) + fadeOut);
        } else {
          const rem = trimDur - playOffset;
          clipGain.gain.setValueAtTime((rem / fadeOut) * vol, when);
          clipGain.gain.linearRampToValueAtTime(0, when + rem);
        }
      }

      source.start(when, trimSt + playOffset, playDur);
      scheduledSources.push({ source, gainNode: clipGain, trackGain });
    }
  }
}

function stopAllScheduledSources() {
  for (const { source, gainNode, trackGain } of scheduledSources) {
    try { source?.stop(); source?.disconnect(); gainNode?.disconnect(); trackGain?.disconnect(); }
    catch {}
  }
  scheduledSources = [];
}

function updatePlayhead() {
  if (!isPlaying) return;
  currentTime = audioContext.currentTime - startTime;
  if (currentTime >= getProjectDuration()) { stopPlayback(); return; }
  updatePlayheadPosition();
  updateTimeDisplay();
  animationFrameId = requestAnimationFrame(updatePlayhead);
}

function updatePlayheadPosition() {
  const ph = document.getElementById("playhead");
  if (ph) ph.style.left = `${TRACK_HEADER_WIDTH + currentTime * PIXELS_PER_SECOND * zoomLevel}px`;
  const pf = document.getElementById("progressFill");
  if (pf) pf.style.width = `${(currentTime / getProjectDuration()) * 100}%`;
}

const updateTimeDisplay = () => { document.getElementById("currentTime").textContent = formatTime(currentTime); };
const updateTotalTime   = () => { document.getElementById("totalTime").textContent   = formatTime(getProjectDuration()); };

// ─── Export ───────────────────────────────────────────────────────────────────

function audioBufferToWavBlob(buffer) {
  const nCh  = buffer.numberOfChannels;
  const sr   = buffer.sampleRate;
  const len  = buffer.length * nCh * 2;
  const ab   = new ArrayBuffer(44 + len);
  const view = new DataView(ab);
  const chs  = Array.from({ length: nCh }, (_, c) => buffer.getChannelData(c));

  const w  = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  const u32= (o, v) => view.setUint32(o, v, true);
  const u16= (o, v) => view.setUint16(o, v, true);

  w(0,"RIFF"); u32(4,36+len); w(8,"WAVE"); w(12,"fmt "); u32(16,16);
  u16(20,1); u16(22,nCh); u32(24,sr); u32(28,sr*nCh*2); u16(32,nCh*2); u16(34,16);
  w(36,"data"); u32(40,len);

  let off = 44;
  for (let i = 0; i < buffer.length; i++)
    for (let c = 0; c < nCh; c++) {
      const s = Math.max(-1, Math.min(1, chs[c][i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  return new Blob([ab], { type: "audio/wav" });
}

async function exportProjectToBlob() {
  await initAudioContext();
  const duration = getProjectDuration();
  if (duration <= 0 || !tracks.length) return null;

  const sampleRate = audioContext.sampleRate;
  const offline    = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  const master     = offline.createGain();
  master.gain.value = parseFloat(document.getElementById("masterVolume")?.value ?? 1);
  master.connect(offline.destination);

  const hasSolo = tracks.some(t => t.is_solo);
  for (const track of tracks) {
    if (track.is_muted || (hasSolo && !track.is_solo)) continue;
    const tg = offline.createGain();
    tg.gain.value = track.volume ?? 1;
    tg.connect(master);

    for (const clip of track.clips) {
      const buf = audioBuffers[clip.audio_file_id];
      if (!buf) continue;
      const trimSt  = clip.trim_start || 0;
      const trimEn  = clip.trim_end ?? buf.duration;
      const dur     = Math.max(0, trimEn - trimSt);
      const vol     = clip.volume ?? 1;
      const fadeIn  = clip.fade_in  || 0;
      const fadeOut = clip.fade_out || 0;
      const when    = clip.start_time;

      const src = offline.createBufferSource();
      src.buffer = buf;
      const cg = offline.createGain();
      src.connect(cg); cg.connect(tg);
      src.start(when, trimSt, dur);

      if (fadeIn > 0) { cg.gain.setValueAtTime(0, when); cg.gain.linearRampToValueAtTime(vol, when + fadeIn); }
      else              cg.gain.setValueAtTime(vol, when);
      if (fadeOut > 0) {
        cg.gain.setValueAtTime(vol, when + dur - fadeOut);
        cg.gain.linearRampToValueAtTime(0, when + dur);
      }
    }
  }

  return audioBufferToWavBlob(await offline.startRendering());
}

async function exportProject() {
  if (!currentProject) await saveProject();
  if (!currentProject) { showNotification("先にプロジェクトを保存してください", "error"); return; }

  const btns = [...document.querySelectorAll('button[onclick="exportProject()"]')];
  btns.forEach(b => { b.disabled = true; b.classList.add("opacity-60","cursor-not-allowed"); });
  showNotification("書き出しを開始します...", "info");

  try {
    const blob = await exportProjectToBlob();
    if (!blob) throw new Error("トラックまたはクリップがありません");
    const name = (currentProject.name || "export").replace(/[^\w\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]+/g, "_") + ".wav";
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification("書き出し完了。ダウンロードを開始しました。");
  } catch (err) {
    console.error(err);
    showNotification(err.message || "書き出しに失敗しました", "error");
  } finally {
    btns.forEach(b => { b.disabled = false; b.classList.remove("opacity-60","cursor-not-allowed"); });
  }
}

// ─── Publish ─────────────────────────────────────────────────────────────────

function openPublishModal() {
  if (!currentProject) { showNotification("先にプロジェクトを保存してください。", "error"); return; }
  const ti = document.getElementById("publishTitle");
  if (ti) ti.value = currentProject.name || document.getElementById("projectName").value || "";
  document.getElementById("publishModal")?.classList.remove("hidden");
}

const closePublishModal = () => document.getElementById("publishModal")?.classList.add("hidden");

async function publishProject(event) {
  event?.preventDefault();
  if (!currentProject) { showNotification("先にプロジェクトを保存してください。", "error"); return; }

  const title       = document.getElementById("publishTitle")?.value.trim()       || currentProject.name || "Untitled Project";
  const description = document.getElementById("publishDescription")?.value.trim() || "";
  const price       = Number(document.getElementById("publishPrice")?.value || 0);
  const thumb       = document.getElementById("publishThumbnail")?.files?.[0] || null;

  showNotification("音源を書き出しています...", "info");
  try {
    const blob = await exportProjectToBlob();
    if (!blob) { showNotification("トラックにクリップを配置してから投稿してください。", "error"); return; }
    showNotification("サイトに投稿しています...", "info");

    const fd = new FormData();
    fd.append("title", title); fd.append("description", description); fd.append("price", String(price));
    fd.append("audio", blob, (currentProject.name || "track").replace(/[^\w\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]+/g,"_") + ".wav");
    if (thumb) fd.append("thumbnail", thumb);

    const res = await fetch(`/api/projects/${currentProject.id}/publish`, { method: "POST", body: fd });
    if (!res.ok) { showNotification((await res.json().catch(()=>({}))).error || "投稿に失敗しました。", "error"); return; }
    const data = await res.json();
    closePublishModal();
    showNotification("投稿が完了しました！商品ページへ移動します。");
    if (data.product_url) window.location.href = data.product_url;
  } catch (err) {
    console.error(err);
    showNotification("投稿に失敗しました。もう一度お試しください。", "error");
  }
}

// ─── Notifications ───────────────────────────────────────────────────────────

function showNotification(message, type = "success") {
  document.querySelector(".notification")?.remove();
  const el = document.createElement("div");
  const cls = type === "error" ? "bg-red-500/20 border-red-500/50 text-red-400"
            : type === "info"  ? "bg-blue-500/20 border-blue-500/50 text-blue-400"
            :                    "bg-green-500/20 border-green-500/50 text-green-400";
  el.className  = `notification fixed top-20 right-4 px-6 py-3 rounded-lg z-50 border ${cls}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ─── Clip editor modal ───────────────────────────────────────────────────────

let editingClip = null, editingTrackId = null;

function openClipEditor(trackId, clipId) {
  const track = tracks.find(t => t.id === trackId);
  const clip  = track?.clips.find(c => c.id === clipId);
  if (!clip) return;

  editingClip = clip; editingTrackId = trackId;
  document.getElementById("clipEditTitle").textContent   = clip.audio_file?.title || "Audio Clip";
  document.getElementById("clipEditDuration").textContent = `Duration: ${clip.audio_file?.duration?.toFixed(1) || 0}s`;

  const dur = clip.audio_file?.duration || 999;
  document.getElementById("clipVolume").value    = clip.volume   || 1;
  document.getElementById("clipVolumeValue").textContent = `${Math.round((clip.volume || 1) * 100)}%`;
  document.getElementById("clipFadeIn").value    = clip.fade_in  || 0;
  document.getElementById("clipFadeOut").value   = clip.fade_out || 0;
  document.getElementById("clipTrimStart").value = clip.trim_start || 0;
  document.getElementById("clipTrimEnd").value   = clip.trim_end  || dur;
  document.getElementById("clipTrimEnd").max     = dur;
  document.getElementById("clipTrimStart").max   = dur;
  document.getElementById("clipEditModal").classList.remove("hidden");
}

function closeClipEditor() {
  document.getElementById("clipEditModal").classList.add("hidden");
  editingClip = editingTrackId = null;
}

async function saveClipEdits() {
  if (!editingClip) return;
  const before  = structuredClone(editingClip);
  const updates = {
    volume:     parseFloat(document.getElementById("clipVolume").value),
    fade_in:    parseFloat(document.getElementById("clipFadeIn").value)    || 0,
    fade_out:   parseFloat(document.getElementById("clipFadeOut").value)   || 0,
    trim_start: parseFloat(document.getElementById("clipTrimStart").value) || 0,
    trim_end:   parseFloat(document.getElementById("clipTrimEnd").value)   || null,
  };

  try {
    const updated = await updateClipOnServer(editingClip.id, updates);
    const track   = tracks.find(t => t.id === editingTrackId);
    if (track) {
      const idx = track.clips.findIndex(c => c.id === editingClip.id);
      if (idx !== -1) Object.assign(track.clips[idx], updated);
    }

    const makeRevert = vals => async () => {
      await updateClipOnServer(before.id, vals);
      applyClipUpdateLocal(before.id, vals);
      renderTracks();
    };
    pushHistory({
      label: "edit clip",
      undo: makeRevert({ volume: before.volume ?? 1, fade_in: before.fade_in||0, fade_out: before.fade_out||0, trim_start: before.trim_start||0, trim_end: before.trim_end ?? null }),
      redo: makeRevert(updates),
    });

    renderTracks(); closeClipEditor(); showNotification("Clip updated!");
  } catch (err) { console.error(err); showNotification("Failed to update clip", "error"); }
}

async function deleteSelectedClip() {
  if (!editingClip) return;
  await deleteClipById(editingClip.id);
  renderTracks(); closeClipEditor(); showNotification("Clip deleted!");
}

// ─── Init ─────────────────────────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", async () => {
  await ensureDefaultSamples();
  loadLibrary(); loadProjects(); renderRuler(); updateTotalTime();

  document.getElementById("progressBar")?.addEventListener("click", function(e) {
    seekToTime((e.clientX - this.getBoundingClientRect().left) / this.offsetWidth * getProjectDuration());
  });

  document.getElementById("timelineRuler")?.addEventListener("click", e => {
    const rect = document.getElementById("timelineRuler").getBoundingClientRect();
    seekToTime(Math.max(0, (e.clientX - rect.left) / (PIXELS_PER_SECOND * zoomLevel)));
  });

  document.getElementById("masterVolume")?.addEventListener("input", function() {
    if (masterGainNode) masterGainNode.gain.value = this.value;
  });

  document.getElementById("projectDuration")?.addEventListener("change", () => { renderTracks(); renderRuler(); updateTotalTime(); });
  document.getElementById("projectSelect")?.addEventListener("change",  function() { loadProject(this.value || null); });
  document.getElementById("deleteProjectBtn")?.addEventListener("click", deleteCurrentProject);

  document.addEventListener("keydown", async e => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "z") { e.preventDefault(); await undoLastAction(); renderTracks(); return; }
    if ((e.ctrlKey && e.key.toLowerCase() === "y") || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "z")) { e.preventDefault(); await redoLastAction(); renderTracks(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === "c") { e.preventDefault(); copySelectedClip(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === "v") { e.preventDefault(); await pasteClipAtPlayhead(); renderTracks(); return; }
  });

  document.addEventListener("click", hideClipContextMenu);

  document.getElementById("clipContextMenu")?.addEventListener("click", async e => {
    e.stopPropagation();
    const action  = e.target.closest("[data-action]")?.dataset.action;
    const { clipId, trackId } = contextMenuState;
    hideClipContextMenu();
    if (!action || !clipId) return;
    try {
      if      (action === "edit")      openClipEditor(trackId, clipId);
      else if (action === "duplicate") { await duplicateClipAtTime(clipId, currentTime); renderTracks(); }
      else if (action === "split")     { await splitClipAtPlayhead(clipId); renderTracks(); }
      else if (action === "delete")    { await deleteClipById(clipId); renderTracks(); }
    } catch (err) { console.error(err); showNotification("操作に失敗しました", "error"); }
  });

  const dropZone  = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const selFile   = document.getElementById("selectedFile");

  if (dropZone && fileInput) {
    dropZone.addEventListener("click",     () => fileInput.click());
    dropZone.addEventListener("dragover",  e  => { e.preventDefault(); dropZone.classList.add("border-accent-purple"); });
    dropZone.addEventListener("dragleave", ()  => dropZone.classList.remove("border-accent-purple"));
    dropZone.addEventListener("drop",      e  => {
      e.preventDefault(); dropZone.classList.remove("border-accent-purple");
      if (e.dataTransfer.files.length) {
        fileInput.files = e.dataTransfer.files;
        if (selFile) { selFile.textContent = e.dataTransfer.files[0].name; selFile.classList.remove("hidden"); }
      }
    });
    fileInput.addEventListener("change", () => {
      if (fileInput.files.length && selFile) { selFile.textContent = fileInput.files[0].name; selFile.classList.remove("hidden"); }
    });
  }

  document.getElementById("uploadForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    try {
      const res = await fetch("/api/audio/upload", { method: "POST", credentials: "same-origin", body: new FormData(e.target) });
      if (res.ok) {
        document.getElementById("uploadModal")?.classList.add("hidden");
        e.target.reset();
        if (selFile) selFile.classList.add("hidden");
        document.getElementById("librarySearch").value = "";
        loadLibrary(); showNotification("Audio uploaded successfully!");
      } else {
        const text = await res.text();
        let msg = "Upload failed";
        try { msg = JSON.parse(text).error || msg; } catch { if (text) msg = text.slice(0,80); }
        showNotification(msg, "error");
      }
    } catch (err) { showNotification("Upload failed: " + (err.message||""), "error"); }
  });

  document.getElementById("librarySearch")?.addEventListener("input", renderLibrary);

  document.getElementById("clipVolume")?.addEventListener("input", e => {
    document.getElementById("clipVolumeValue").textContent = `${Math.round(e.target.value * 100)}%`;
  });

  renderTracks(); updateTimeDisplay();
});

// ─── Default samples ─────────────────────────────────────────────────────────

const DEFAULT_SAMPLES = [
  { id: "drum1",  name: "Standard Drum", src: "/static/samples/dram.wav",     category: "drums"  },
  { id: "piano1", name: "Grand Piano",   src: "/static/samples/track_02.wav", category: "melody" },
  { id: "synth1", name: "Synth Lead",    src: "/static/samples/track_03.wav", category: "melody" },
  { id: "bass1",  name: "Bass Guitar",   src: "/static/samples/track_04.wav", category: "bass"   },
  { id: "fx1",    name: "FX Sweep",      src: "/static/samples/track_05.wav", category: "fx"     },
];

async function ensureDefaultSamples() {
  try {
    const res = await fetch("/api/audio/defaults", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ defaults: DEFAULT_SAMPLES }),
    });
    if (!res.ok) console.warn("Failed to check default samples:", res.status);
  } catch (e) { console.error("Error ensuring default samples:", e); }
}

// ─── Global exports ───────────────────────────────────────────────────────────

Object.assign(window, {
  filterLibrary, deleteLibraryAudio, previewAudio,
  addTrack, deleteTrack, updateTrack, toggleMute, toggleSolo,
  deleteClip, togglePlayback, stopPlayback, saveProject, deleteCurrentProject,
  exportProject, openClipEditor, closeClipEditor, saveClipEdits, deleteSelectedClip,
  zoomIn, zoomOut, resetZoom,
  openPublishModal, closePublishModal, publishProject, seekToTime,
});