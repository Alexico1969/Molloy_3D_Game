import * as THREE from 'three';
import './style.css';
import { layoutRooms, buildLevel, yawOf, TERRACE_SIZE } from './level.js';
import { Student } from './character.js';
import { initPython, runPython } from './python.js';
import { isCorrect, hintsOf } from './answers.js';
import { WALK_SPEED } from './config.js';
import { Fireworks } from './fireworks.js';
import { submitScore, fetchLeaderboard } from './leaderboard.js';

// Every image in the assets/ folder is hung on a wall. The file name (without extension) is the caption,
// so "Joe Touzin.png" gets the plate "Joe Touzin". Add, remove or rename files there to change the pictures.
const PICTURES = Object.entries(
  import.meta.glob('../assets/*.{png,jpg,jpeg,webp,PNG,JPG,JPEG,WEBP}', { eager: true, query: '?url', import: 'default' }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, url]) => ({ url, caption: path.split('/').pop().replace(/.[^.]+$/, '') }));

const $ = (id) => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------
// Renderer, scene, lights

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03215f);
scene.fog = new THREE.Fog(0x03215f, 35, 80);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.25, 200);

scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x3a4a6b, 1.1));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
const sunCenter = V(1e9, 0, 0); // where the shadow area is centred; moved in jumps, not every frame
scene.add(sun, sun.target);

// ---------------------------------------------------------------------------
// Game state

const game = {
  mode: 'menu', // menu | walking | console | unlocking | finished
  rooms: [],
  level: null,
  index: 0,
  path: null,
  pathIdx: 0,
  onArrive: null,
  yaw: 0,
  viewDir: V(0, 0, -1),
  viewTarget: V(0, 0, -1),
  attempts: [],
  hintsShown: 0,
  startTime: 0,
  typingUntil: 0,
  expected: [],
  look: 'female',
  name: '',
  viewShift: 0,
};

const student = new Student(game.look);
const fireworks = new Fireworks(scene);
scene.add(student.root);

// Handy for debugging in the browser console while running `npm run dev`.
if (import.meta.env.DEV) window.__game = { game, student, camera, scene };

const camPos = V(0, 5, 8);
const camLook = V();

// ---------------------------------------------------------------------------
// Look around: drag to orbit the camera around the student, scroll or pinch to zoom.
// Walking stays automatic; the view eases back to the automatic camera after a few idle seconds.

const ORBIT_RETURN_AFTER = 3000; // ms without input before the view eases back
const orbit = { yaw: 0, pitch: 0, zoom: 1, lastInput: -Infinity, pointers: new Map(), pinch: 0 };
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

function pinchDistance() {
  const [a, b] = [...orbit.pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function zoomBy(factor) {
  orbit.zoom = Math.min(1.8, Math.max(0.45, orbit.zoom * factor));
  orbit.lastInput = performance.now();
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  orbit.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (orbit.pointers.size === 2) orbit.pinch = pinchDistance();
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', (e) => {
  const p = orbit.pointers.get(e.pointerId);
  if (!p) return;
  if (orbit.pointers.size === 1) {
    orbit.yaw -= (e.clientX - p.x) * 0.006;
    orbit.pitch = Math.min(0.9, Math.max(-0.9, orbit.pitch - (e.clientY - p.y) * 0.004));
    orbit.lastInput = performance.now();
  }
  p.x = e.clientX; p.y = e.clientY;
  if (orbit.pointers.size === 2) {
    const d = pinchDistance();
    if (orbit.pinch > 0) zoomBy(orbit.pinch / d);
    orbit.pinch = d;
  }
});
function endPointer(e) {
  orbit.pointers.delete(e.pointerId);
  orbit.pinch = 0;
  if (orbit.pointers.size === 0) {
    canvas.classList.remove('dragging');
    if (game.mode === 'console') $('answer').focus({ preventScroll: true }); // keep typing after looking around
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.001)); }, { passive: false });

/** Applies the player's look-around offset to the automatic camera position. */
function applyOrbit(desired, look, dt) {
  const active = orbit.pointers.size > 0 || performance.now() - orbit.lastInput < ORBIT_RETURN_AFTER;
  if (!active) {
    orbit.yaw = Math.atan2(Math.sin(orbit.yaw), Math.cos(orbit.yaw)); // shortest way back
    const k = 1 - Math.exp(-dt * 1.5);
    orbit.yaw -= orbit.yaw * k;
    orbit.pitch -= orbit.pitch * k;
    orbit.zoom += (1 - orbit.zoom) * k;
  }
  const off = desired.clone().sub(look);
  const r = off.length() * orbit.zoom;
  const theta = Math.atan2(off.x, off.z) + orbit.yaw;
  const phi = Math.min(1.45, Math.max(0.15, Math.acos(off.y / off.length()) + orbit.pitch));
  desired.set(
    look.x + r * Math.sin(phi) * Math.sin(theta),
    look.y + r * Math.cos(phi),
    look.z + r * Math.sin(phi) * Math.cos(theta),
  );
  return orbit.pointers.size > 0; // dragging: follow the pointer more tightly
}

// ---------------------------------------------------------------------------
// Python: work out the true output of every question in the background

function setPyStatus(status) {
  const el = $('hud-py');
  el.classList.remove('ok', 'bad');
  if (status === 'ready') { el.textContent = 'Python ready'; el.classList.add('ok'); }
  else if (status === 'error') { el.textContent = 'Python offline: using answer key'; el.classList.add('bad'); }
  else el.textContent = 'Python: loading…';
}

function computeExpected(i) {
  const q = game.rooms[i].def.question;
  return runPython(q.code)
    .then((out) => {
      if (q.answer != null && out.trim() !== String(q.answer).trim()) {
        console.warn(`Room ${i + 1}: answer key says ${JSON.stringify(q.answer)}, but Python prints ${JSON.stringify(out.trim())}. Using Python's output.`);
      }
      return out;
    })
    .catch((err) => {
      console.warn(`Room ${i + 1}: could not run the code with Python (${err.message}). Falling back to the answer key.`);
      return q.answer ?? null;
    });
}

// ---------------------------------------------------------------------------
// Movement

function walk(points, onArrive) {
  game.path = points;
  game.pathIdx = 0;
  game.onArrive = onArrive;
  student.state = 'walk';
}

function updateWalk(dt) {
  let remaining = WALK_SPEED * dt;
  const pos = student.root.position;
  while (remaining > 0 && game.path) {
    const wp = game.path[game.pathIdx];
    const diff = wp.pos.clone().sub(pos);
    const dist = diff.length();
    if (Math.hypot(diff.x, diff.z) > 0.01) game.yaw = Math.atan2(diff.x, diff.z);
    if (dist <= remaining) {
      pos.copy(wp.pos);
      remaining -= dist;
      if (wp.view) game.viewTarget.copy(wp.view);
      if (++game.pathIdx >= game.path.length) {
        const cb = game.onArrive;
        game.path = null;
        student.state = 'idle';
        cb?.();
      }
    } else {
      pos.addScaledVector(diff, remaining / dist);
      remaining = 0;
    }
  }
}

function turnTowards(yaw, dt) {
  let cur = student.root.rotation.y;
  let delta = ((yaw - cur + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  student.root.rotation.y = cur + delta * (1 - Math.exp(-dt * 10));
}

/** Waypoints from room i's console, through its door, to the next room's console (or out the exit). */
function pathOutOf(i) {
  const r = game.rooms[i];
  const next = game.rooms[i + 1];
  const pts = [
    { pos: r.doorPos.clone().addScaledVector(r.dir, -0.9) },
    { pos: r.doorPos.clone() },
    { pos: r.connector.end.clone() },
  ];
  if (next) {
    pts.push({ pos: next.entryPos.clone().addScaledVector(r.dir, 1.2), view: next.dir });
    pts.push({ pos: next.standPos.clone(), view: next.dir });
  } else {
    pts.push({ pos: r.connector.end.clone().addScaledVector(r.dir, TERRACE_SIZE / 2) }); // out onto the terrace
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Flow

function startGame() {
  game.name = $('name').value.trim();
  if (!game.name) {
    $('name-error').classList.remove('hidden');
    const input = $('name');
    input.classList.remove('shake');
    void input.offsetWidth; // restart the CSS animation
    input.classList.add('shake');
    input.focus();
    return;
  }
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  game.startTime = performance.now();
  game.attempts = game.rooms.map(() => 0);
  game.times = game.rooms.map(() => null); // ms spent at each room's console

  const r = game.rooms[game.index];
  student.root.position.copy(r.center).addScaledVector(r.dir, -2);
  game.viewDir.copy(r.dir);
  game.viewTarget.copy(r.dir);
  game.mode = 'walking';
  walk([{ pos: r.standPos.clone() }], arriveAtConsole);
  updateHud();
}

function arriveAtConsole() {
  const r = game.rooms[game.index];
  game.mode = 'console';
  game.yaw = yawOf(r.dir);
  student.state = 'read';
  game.hintsShown = 0;
  game.roomStart = performance.now();
  $('give-up').classList.toggle('hidden', game.index === 0); // not offered in the first room
  showQuestion(r);
  updateHud();
}

function showQuestion(r) {
  const q = r.def.question;
  $('q-room').textContent = r.def.title || `Room ${r.index + 1}`;
  $('q-prompt').textContent = q.prompt || 'What will be printed?';
  $('q-code').innerHTML = highlightPython(q.code);
  $('hints').innerHTML = '';
  $('feedback').textContent = '';
  $('feedback').className = '';
  $('answer').value = '';
  $('q-attempts').textContent = '';
  $('panel').classList.remove('hidden');
  setTimeout(() => $('answer').focus(), 50);
}

async function submit() {
  if (game.mode !== 'console') return;
  const i = game.index;
  const q = game.rooms[i].def.question;
  const typed = $('answer').value;
  if (!typed.trim()) return;

  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = 'Checking…';
  const expected = await game.expected[i];
  btn.disabled = false;
  btn.textContent = 'Unlock door';
  if (game.mode !== 'console' || game.index !== i) return;

  game.attempts[i]++;
  $('q-attempts').textContent = `Attempts: ${game.attempts[i]}`;
  const handle = game.level.rooms[i];

  if (expected == null) {
    $('feedback').textContent = 'This question has no answer yet (Python offline and no "answer" in rooms.json).';
    $('feedback').className = 'bad';
    return;
  }

  if (isCorrect(typed, expected, q)) {
    game.times[i] = performance.now() - game.roomStart;
    $('feedback').textContent = 'Correct!';
    $('feedback').className = 'ok';
    handle.open();
    game.mode = 'unlocking';
    student.state = 'cheer';
    setTimeout(() => {
      $('panel').classList.add('hidden');
      student.state = 'idle';
      setTimeout(leaveRoom, 500);
    }, 1100);
  } else {
    handle.deny();
    $('feedback').textContent = 'Access denied. Try again.';
    $('feedback').className = 'bad';
    const panel = $('panel');
    panel.classList.remove('shake');
    void panel.offsetWidth; // restart the CSS animation
    panel.classList.add('shake');
    const hints = hintsOf(q);
    if (game.hintsShown < hints.length) {
      const li = document.createElement('li');
      li.textContent = hints[game.hintsShown++];
      $('hints').appendChild(li);
    }
    $('answer').select();
  }
}

function leaveRoom() {
  const i = game.index;
  game.mode = 'walking';
  walk(pathOutOf(i), () => {
    if (i + 1 < game.rooms.length) {
      game.index = i + 1;
      arriveAtConsole();
    } else {
      finish();
    }
  });
}

const CELEBRATE_SECONDS = 7; // jumping and fireworks before the report appears

function finish() {
  game.mode = 'celebrate';
  student.state = 'celebrate';
  $('hud').classList.add('hidden');
  fireworks.start(student.root.position);
  // Counted in game time (see frame()), so a slow computer still shows the whole celebration.
  // The fireworks keep going behind the report.
  game.celebrateLeft = CELEBRATE_SECONDS;
}

// ---------------------------------------------------------------------------
// Giving up, and the progress report

function askGiveUp() {
  if (game.mode !== 'console') return;
  const done = game.index - game.firstIndex;
  $('confirm-text').textContent =
    `The game will end here, in Room ${game.index + 1}. You will get a report of the ${done} room${done === 1 ? '' : 's'} you completed.`;
  $('confirm').classList.remove('hidden');
  $('confirm-no').focus();
}

function closeConfirm() {
  $('confirm').classList.add('hidden');
  if (game.mode === 'console') $('answer').focus();
}

function giveUp() {
  if (game.mode !== 'console') return;
  game.times[game.index] = performance.now() - game.roomStart;
  $('confirm').classList.add('hidden');
  $('panel').classList.add('hidden');
  $('hud').classList.add('hidden');
  game.mode = 'finished';
  student.state = 'idle';
  showReport(game.index);
}

const formatTime = (ms) => {
  const s = Math.round((ms ?? 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const topicOf = (r) => (r.def.title || '').replace(/^Room\s+\d+\s*·\s*/, '') || '—';

/**
 * Fills in and shows the report. lastIndex = the last room played; gaveUp = whether the player
 * gave up in that room (otherwise they finished every room).
 */
function showReport(lastIndex, gaveUp = true) {
  const now = new Date();
  const rooms = game.rooms.slice(game.firstIndex, lastIndex + 1);
  const isDone = (r) => !gaveUp || r.index < lastIndex;
  const completed = rooms.filter(isDone);
  const sum = (list) => list.reduce((t, r) => t + (game.times[r.index] || 0), 0);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const code = Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0');

  $('report-id').textContent = `Report no. CR-${stamp}-${code}`;
  $('report-student').textContent = game.name;
  $('report-date').textContent = now.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
  $('report-result').textContent = gaveUp
    ? `Stopped in Room ${lastIndex + 1} (gave up)`
    : game.firstIndex === 0
      ? `Completed all ${game.rooms.length} rooms`
      : game.firstIndex === lastIndex
        ? `Completed room ${lastIndex + 1}`
        : `Completed rooms ${game.firstIndex + 1}–${game.rooms.length}`;
  $('report-completed').textContent = `${completed.length} of ${game.rooms.length}`;
  $('report-level-time').textContent = formatTime(sum(completed));
  $('report-total-time').textContent = formatTime(performance.now() - game.startTime);
  $('report-rows').innerHTML = rooms.map((r) => {
    const done = isDone(r);
    return `<tr class="${done ? '' : 'stopped'}">
      <td>${r.index + 1}</td><td>${escapeHtml(topicOf(r))}</td><td>${r.floor}</td>
      <td>${game.attempts[r.index]}</td><td class="num">${formatTime(game.times[r.index])}</td>
      <td><span class="status ${done ? 'ok' : 'bad'}">${done ? 'Completed' : 'Gave up'}</span></td></tr>`;
  }).join('');
  // The sticker is only for a full run: every room, starting from room 1.
  $('report-sticker').classList.toggle('hidden', gaveUp || game.firstIndex !== 0);
  $('report').classList.remove('hidden');
  $('report').scrollTop = 0;
  saveScore(completed.length, sum(completed), !gaveUp);
}

// ---------------------------------------------------------------------------
// Leader board

/** Sends this run to the shared leader board (only full runs from room 1, with at least one room done). */
async function saveScore(roomsCompleted, totalMs, finished) {
  const status = $('report-board-status');
  if (game.scoreSaved) return;
  if (game.firstIndex !== 0 || roomsCompleted === 0) {
    status.textContent = game.firstIndex !== 0 ? 'Not saved to the leader board (did not start in Room 1).' : '';
    return;
  }
  game.scoreSaved = true;
  status.textContent = 'Saving to the leader board…';
  try {
    await submitScore({ name: game.name, roomsCompleted, totalRooms: game.rooms.length, totalMs, finished });
    status.textContent = 'Saved to the leader board.';
  } catch (err) {
    console.warn(err);
    game.scoreSaved = false;
    status.textContent = 'Could not reach the leader board, so this score was not saved.';
  }
}

let boardPausedAt = null;

async function openBoard() {
  // Don't let the room timer run while the board is open.
  if (game.mode === 'console') boardPausedAt = performance.now();
  $('board').classList.remove('hidden');
  $('board-close').focus();
  const body = $('board-rows');
  body.innerHTML = '<tr><td colspan="4" class="board-msg">Loading…</td></tr>';
  try {
    const rows = await fetchLeaderboard(15);
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="4" class="board-msg">No scores yet. Be the first!</td></tr>';
      return;
    }
    const me = game.name.trim().toLowerCase();
    body.innerHTML = rows.map((r, i) => `<tr class="${me && r.name.toLowerCase() === me ? 'me' : ''}">
      <td><span class="rank rank-${i + 1}">${i + 1}</span></td>
      <td>${escapeHtml(r.name)}${r.finished ? ' <span class="done-tag">ALL DONE</span>' : ''}</td>
      <td class="num">${r.rooms_completed}</td>
      <td class="num">${formatTime(r.total_ms)}</td></tr>`).join('');
  } catch (err) {
    console.warn(err);
    body.innerHTML = '<tr><td colspan="4" class="board-msg">Could not load the leader board. Check the internet connection and try again.</td></tr>';
  }
}

function closeBoard() {
  $('board').classList.add('hidden');
  if (boardPausedAt != null) {
    game.roomStart += performance.now() - boardPausedAt;
    boardPausedAt = null;
  }
  if (game.mode === 'console') $('answer').focus();
}

function updateHud() {
  const r = game.rooms[game.index];
  $('hud-room').textContent = `${game.name} · Room ${game.index + 1} of ${game.rooms.length} · Floor ${r.floor}`;
}

// ---------------------------------------------------------------------------
// Camera

function updateCamera(dt, t) {
  const pos = student.root.position;
  const k = 1 - Math.exp(-dt * 6);
  game.viewDir.lerp(game.viewTarget, k).normalize();

  let desired, look;
  if (game.mode === 'menu' || game.mode === 'finished' || game.mode === 'celebrate') {
    const a = t * 0.3;
    // [orbit radius, camera height, height looked at]; the celebration looks up at the fireworks.
    const [radius, height, lookY] = { menu: [3.8, 2.1, 1.1], finished: [6, 5, 1.1], celebrate: [10, 3, 5] }[game.mode];
    desired = pos.clone().add(V(Math.sin(a) * radius, height, Math.cos(a) * radius));
    look = pos.clone().add(V(0, lookY, 0));
  } else if (game.mode === 'console' || game.mode === 'unlocking') {
    const r = game.rooms[game.index];
    desired = pos.clone().add(V(0, 2.4, 0)).addScaledVector(r.dir, -3).addScaledVector(r.right, -1.6);
    look = pos.clone().add(V(0, 1.3, 0)).lerp(r.consolePos.clone().add(V(0, 1.0, 0)), 0.5);
  } else {
    desired = pos.clone().add(V(0, 7, 0)).addScaledVector(game.viewDir, -6);
    look = pos.clone().add(V(0, 1.2, 0));
  }
  const dragging = applyOrbit(desired, look, dt);
  camPos.lerp(desired, 1 - Math.exp(-dt * (dragging ? 10 : 2.5)));
  camLook.lerp(look, 1 - Math.exp(-dt * 4));
  camera.position.copy(camPos);
  camera.lookAt(camLook);

  // Slide the 3D view sideways so the student is not hidden behind the UI.
  const wide = window.innerWidth > 760;
  let shift = 0;
  if (wide && game.mode === 'menu') shift = -0.18;
  if (wide && (game.mode === 'console' || game.mode === 'unlocking')) shift = 0.17;
  game.viewShift += (shift - game.viewShift) * (1 - Math.exp(-dt * 4));
  const w = window.innerWidth, h = window.innerHeight;
  camera.setViewOffset(w, h, game.viewShift * w, 0, w, h);

  // Moving the shadow area every frame makes shadow edges shimmer, so only re-centre it
  // when the student gets near its edge, snapped to whole metres.
  if (Math.hypot(pos.x - sunCenter.x, pos.z - sunCenter.z) > 6 || Math.abs(pos.y - sunCenter.y) > 1) {
    sunCenter.set(Math.round(pos.x), Math.round(pos.y), Math.round(pos.z));
    sun.position.copy(sunCenter).add(V(8, 14, 6));
    sun.target.position.copy(sunCenter);
  }
}

// Fade out any wall between the camera and the student.
const ray = new THREE.Raycaster();
function fadeOccluders(dt) {
  const occ = game.level.occluders;
  const blocking = new Set();
  for (const h of [0.4, 1.0, 1.7]) {
    const target = student.root.position.clone().add(V(0, h, 0));
    const dir = target.clone().sub(camera.position);
    const dist = dir.length();
    ray.set(camera.position, dir.normalize());
    ray.far = dist - 0.3;
    for (const hit of ray.intersectObjects(occ, false)) blocking.add(hit.object);
  }
  const k = 1 - Math.exp(-dt * 10);
  for (const m of occ) {
    const goal = blocking.has(m) ? 0.18 : 1;
    m.userData.fade += (goal - m.userData.fade) * k;
    const faded = m.userData.fade < 0.98;
    if (m.material.transparent !== faded) {
      m.material.transparent = faded;
      m.material.needsUpdate = true; // three.js bakes "opaque" into the shader, so it must be rebuilt
    }
    m.material.opacity = faded ? m.userData.fade : 1;
    m.material.depthWrite = !faded;
  }
}

// ---------------------------------------------------------------------------
// Helpers

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const PY_TOKENS = /(#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(\d+(?:\.\d+)?)\b|\b(def|return|if|elif|else|for|while|in|not|and|or|import|from|class|True|False|None|lambda|break|continue|pass|is|try|except|finally|with|as)\b|\b(print|range|len|str|int|float|list|dict|set|tuple|sum|max|min|sorted|abs|type|round|enumerate|zip)\b/g;
const PY_CLASSES = [null, 'tok-com', 'tok-str', 'tok-num', 'tok-kw', 'tok-fn'];

function highlightPython(code) {
  return code.split('\n').map((line) => {
    let out = '', last = 0;
    line.replace(PY_TOKENS, (m, ...groups) => {
      const offset = groups[groups.length - 2];
      const cls = PY_CLASSES[groups.slice(0, 5).findIndex((g) => g !== undefined) + 1];
      out += escapeHtml(line.slice(last, offset)) + `<span class="${cls}">${escapeHtml(m)}</span>`;
      last = offset + m.length;
      return m;
    });
    out += escapeHtml(line.slice(last));
    return `<span class="ln">${out || ' '}</span>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Boot

async function boot() {
  const data = await fetch(`${import.meta.env.BASE_URL}rooms.json`).then((r) => r.json());
  if (data.title) { $('game-title').textContent = data.title; document.title = data.title; }
  game.rooms = layoutRooms(data.rooms);
  game.level = buildLevel(scene, game.rooms, PICTURES);

  // ?room=3 starts at room 3 (handy for testing new rooms)
  const start = parseInt(new URLSearchParams(location.search).get('room'), 10);
  if (start >= 1 && start <= game.rooms.length) game.index = start - 1;
  game.firstIndex = game.index;

  const r = game.rooms[game.index];
  student.root.position.copy(r.center).addScaledVector(r.dir, -2);
  student.root.rotation.y = game.yaw = yawOf(r.dir) + Math.PI * 0.15;
  camPos.copy(student.root.position).add(V(0, 3, 5));

  initPython(setPyStatus).catch(() => {});
  game.expected = game.rooms.map((_, i) => computeExpected(i));

  document.querySelectorAll('.gender').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.gender').forEach((b) => b.classList.toggle('selected', b === btn));
      game.look = btn.dataset.look;
      student.setLook(game.look);
    });
  });
  $('start').addEventListener('click', startGame);
  $('name').addEventListener('input', () => $('name-error').classList.add('hidden'));
  $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') startGame(); });
  $('submit').addEventListener('click', submit);
  // Block selecting, copying and dragging the challenge code (CSS user-select covers most browsers).
  for (const ev of ['selectstart', 'copy', 'cut', 'dragstart', 'contextmenu']) {
    $('q-code').addEventListener(ev, (e) => e.preventDefault());
  }
  $('answer').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); return; }
    game.typingUntil = clock.elapsedTime + 0.4;
  });
  $('give-up').addEventListener('click', askGiveUp);
  $('confirm-yes').addEventListener('click', giveUp);
  $('confirm-no').addEventListener('click', closeConfirm);
  $('confirm').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeConfirm(); });
  $('report-print').addEventListener('click', () => window.print());
  $('report-again').addEventListener('click', () => location.reload());
  $('hud-board').addEventListener('click', openBoard);
  $('report-board').addEventListener('click', openBoard);
  $('board-close').addEventListener('click', closeBoard);
  $('board').addEventListener('click', (e) => { if (e.target === $('board')) closeBoard(); });
  $('board').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBoard(); });
  const logo = PICTURES.find((p) => p.caption.toLowerCase() === 'logo');
  if (logo) $('report-logo').src = logo.url; else $('report-logo').remove();
}

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  if (game.path) updateWalk(dt);
  if (game.mode === 'console') student.state = t < game.typingUntil ? 'type' : 'read';
  if (game.mode === 'celebrate') game.yaw += dt * 1.6; // twirl while jumping
  turnTowards(game.yaw, dt);
  fireworks.update(dt);
  if (game.celebrateLeft > 0 && (game.celebrateLeft -= dt) <= 0) showReport(game.rooms.length - 1, false);
  student.update(dt);
  game.level?.update(dt);
  updateCamera(dt, t);
  if (game.level) fadeOccluders(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

boot().then(frame).catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<div class="overlay"><div class="card"><h1>Could not start</h1><p>${escapeHtml(err.message)}</p></div></div>`);
});
