import * as THREE from 'three';
import './style.css';
import { layoutRooms, buildLevel, yawOf } from './level.js';
import { Student } from './character.js';
import { initPython, runPython } from './python.js';
import { isCorrect, hintsOf } from './answers.js';
import { WALK_SPEED } from './config.js';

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

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);

scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x3a4a6b, 1.1));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
sun.shadow.bias = -0.0005;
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
scene.add(student.root);

// Handy for debugging in the browser console while running `npm run dev`.
if (import.meta.env.DEV) window.__game = { game, student, camera, scene };

const camPos = V(0, 5, 8);
const camLook = V();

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

function finish() {
  game.mode = 'finished';
  student.state = 'cheer';
  $('hud').classList.add('hidden');
  const secs = Math.round((performance.now() - game.startTime) / 1000);
  const played = game.rooms.slice(game.firstIndex);
  const tries = game.attempts.slice(game.firstIndex);
  const total = tries.reduce((a, b) => a + b, 0);
  $('finish-title').textContent = game.name ? `${game.name} escaped!` : 'You escaped!';
  $('finish-summary').textContent =
    `${played.length} room${played.length === 1 ? '' : 's'} in ${Math.floor(secs / 60)}m ${secs % 60}s with ${total} attempt${total === 1 ? '' : 's'}.`;
  $('finish-table').innerHTML = played
    .map((r, i) => `<tr><td>${escapeHtml(r.def.title || `Room ${r.index + 1}`)}</td><td>${tries[i]} attempt${tries[i] === 1 ? '' : 's'}</td></tr>`)
    .join('');
  $('finish').classList.remove('hidden');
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
  if (game.mode === 'menu' || game.mode === 'finished') {
    const a = t * 0.3;
    const [radius, height] = game.mode === 'menu' ? [3.8, 2.1] : [6, 5];
    desired = pos.clone().add(V(Math.sin(a) * radius, height, Math.cos(a) * radius));
    look = pos.clone().add(V(0, 1.1, 0));
  } else if (game.mode === 'console' || game.mode === 'unlocking') {
    const r = game.rooms[game.index];
    desired = pos.clone().add(V(0, 2.4, 0)).addScaledVector(r.dir, -3).addScaledVector(r.right, -1.6);
    look = pos.clone().add(V(0, 1.3, 0)).lerp(r.consolePos.clone().add(V(0, 1.0, 0)), 0.5);
  } else {
    desired = pos.clone().add(V(0, 7, 0)).addScaledVector(game.viewDir, -6);
    look = pos.clone().add(V(0, 1.2, 0));
  }
  camPos.lerp(desired, 1 - Math.exp(-dt * 2.5));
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

  sun.position.copy(pos).add(V(8, 14, 6));
  sun.target.position.copy(pos);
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
    m.material.transparent = faded;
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
  $('answer').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); return; }
    game.typingUntil = clock.elapsedTime + 0.4;
  });
  $('again').addEventListener('click', () => location.reload());
}

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  if (game.path) updateWalk(dt);
  if (game.mode === 'console') student.state = t < game.typingUntil ? 'type' : 'read';
  turnTowards(game.yaw, dt);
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
