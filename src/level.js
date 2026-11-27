import * as THREE from 'three';
import {
  ROOM_SIZE, WALL_H, WALL_T, DOOR_W, DOOR_H, CORRIDOR_LEN, STAIR_LEN, FLOOR_H, DIRS, OPPOSITE,
} from './config.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const SIDES = ['north', 'south', 'east', 'west'];
// School palette: tan brick, pale uniform blue, navy, sky blue, gold accents.
const WALL_COLORS = [0xcbbd9f, 0xdbe7f4, 0xbfae8e, 0xc9dcf2];

export function dirVec(name) {
  const d = DIRS[name];
  if (!d) throw new Error(`Unknown direction "${name}" (use north, east, south or west)`);
  return V(d.x, 0, d.z);
}
/** Unit vector to the right when facing direction d. */
export const rightOf = (d) => V(-d.z, 0, d.x);
/** Yaw that turns local +Z to point along d. */
export const yawOf = (d) => Math.atan2(d.x, d.z);

/**
 * Turns the room list from rooms.json into positioned rooms.
 * Each room is placed after the previous one, past a corridor or a staircase,
 * in the direction of the previous room's `exit`.
 */
export function layoutRooms(defs) {
  const rooms = [];
  const center = V();
  let prevExit = null;
  const half = ROOM_SIZE / 2;

  defs.forEach((def, i) => {
    const exit = (def.exit || 'north').toLowerCase();
    const d = dirVec(exit);
    const right = rightOf(d);
    const entrySide = prevExit ? OPPOSITE[prevExit] : null;
    if (exit === entrySide) {
      console.warn(`Room ${i + 1}: exit "${exit}" is the wall you came in through. Pick another direction.`);
    }
    const stairs = def.stairs === true ? 'up' : def.stairs || null; // 'up' | 'down' | null
    const len = stairs ? STAIR_LEN : CORRIDOR_LEN;
    const rise = stairs === 'up' ? FLOOR_H : stairs === 'down' ? -FLOOR_H : 0;
    const c = center.clone();

    const room = {
      index: i,
      def,
      center: c,
      exit,
      dir: d,
      right,
      entrySide,
      floor: Math.round(c.y / FLOOR_H) + 1,
      doorPos: c.clone().addScaledVector(d, half),
      consolePos: c.clone().addScaledVector(d, half - 0.9).addScaledVector(right, 1.7),
      standPos: c.clone().addScaledVector(d, half - 1.65).addScaledVector(right, 1.7),
      entryPos: entrySide ? c.clone().addScaledVector(dirVec(entrySide), half) : null,
      connector: { type: stairs ? 'stairs' : 'corridor', len, rise, isExit: i === defs.length - 1 },
    };
    room.connector.start = room.doorPos.clone();
    room.connector.end = room.doorPos.clone().addScaledVector(d, len).add(V(0, rise, 0));
    rooms.push(room);

    center.copy(room.connector.end).addScaledVector(d, half);
    prevExit = exit;
  });

  // Warn when a layout makes two rooms on the same storey overlap.
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) {
      const A = rooms[a].center, B = rooms[b].center;
      // Upper storeys stand on a solid base down to the ground, so rooms may not overlap on any floor.
      if (Math.abs(A.x - B.x) < ROOM_SIZE && Math.abs(A.z - B.z) < ROOM_SIZE) {
        console.warn(`Rooms ${a + 1} and ${b + 1} overlap. Change an "exit" direction.`);
      }
    }
  }
  return rooms;
}

// ---------------------------------------------------------------------------
// Meshes

function box(w, h, d, mat, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function tileTexture(a, b) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = a; g.fillRect(0, 0, 128, 128);
  g.fillStyle = b; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64);
  g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 2; g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function textPlane(w, h, draw, pxPerUnit = 256) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * pxPerUnit);
  cv.height = Math.round(h * pxPerUnit);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  const redraw = (...args) => { draw(cv.getContext('2d'), cv.width, cv.height, ...args); tex.needsUpdate = true; };
  return { mesh, redraw };
}

function drawSign(g, w, h, text, bg = '#0a2a6b', fg = '#ffffff') {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#3fa9e0'; g.lineWidth = h * 0.08; g.strokeRect(0, 0, w, h);
  g.fillStyle = fg;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = h * 0.5;
  g.font = `bold ${size}px system-ui, sans-serif`;
  while (g.measureText(text).width > w * 0.9 && size > 10) { size -= 2; g.font = `bold ${size}px system-ui, sans-serif`; }
  g.fillText(text, w / 2, h / 2);
}

const SCREEN_STATES = {
  locked: { label: 'LOCKED', color: '#ffb347', sub: '> waiting for password_' },
  denied: { label: 'ACCESS DENIED', color: '#ff5c5c', sub: '> try again_' },
  granted: { label: 'ACCESS GRANTED', color: '#5cff8a', sub: '> door unlocked' },
};

function drawScreen(g, w, h, title, state) {
  const s = SCREEN_STATES[state];
  g.fillStyle = '#03163f'; g.fillRect(0, 0, w, h);
  g.strokeStyle = s.color; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#9fd3f5'; g.font = `bold ${h * 0.11}px monospace`;
  g.fillText(title.toUpperCase(), w / 2, h * 0.2, w * 0.9);
  g.fillStyle = s.color; g.font = `bold ${h * 0.17}px monospace`;
  g.fillText(s.label, w / 2, h * 0.5, w * 0.9);
  g.fillStyle = '#7fa8c9'; g.font = `${h * 0.09}px monospace`;
  g.fillText(s.sub, w / 2, h * 0.78, w * 0.9);
}

function makeMaterials() {
  const floorTex = tileTexture('#d3dbe6', '#bccada');
  floorTex.repeat.set(ROOM_SIZE / 2, ROOM_SIZE / 2);
  const hallTex = tileTexture('#3a5a9a', '#2c4a88');
  hallTex.repeat.set(1, 2);
  return {
    floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }),
    hall: new THREE.MeshStandardMaterial({ map: hallTex, roughness: 0.85 }),
    base: new THREE.MeshStandardMaterial({ color: 0xa8977a, roughness: 1 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x0a2a6b, roughness: 0.6 }),
    door: new THREE.MeshStandardMaterial({ color: 0x1f4a99, metalness: 0.5, roughness: 0.4 }),
    stairs: new THREE.MeshStandardMaterial({ color: 0xbfae8e, roughness: 0.8 }),
    rail: new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.7, roughness: 0.35 }),
    console: new THREE.MeshStandardMaterial({ color: 0x0b2559, metalness: 0.3, roughness: 0.5 }),
    keys: new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.6 }),
  };
}

/** A wall along local X, its outside facing local +Z. Optionally with a doorway. */
function buildWall(opening, mat, mats, L) {
  const g = new THREE.Group();
  g.userData.occluders = true;
  if (!opening) {
    box(L, WALL_H, WALL_T, mat, 0, WALL_H / 2, 0, g);
    return g;
  }
  const seg = (L - DOOR_W) / 2;
  box(seg, WALL_H, WALL_T, mat, -(DOOR_W / 2 + seg / 2), WALL_H / 2, 0, g);
  box(seg, WALL_H, WALL_T, mat, DOOR_W / 2 + seg / 2, WALL_H / 2, 0, g);
  box(DOOR_W, WALL_H - DOOR_H, WALL_T, mat, 0, DOOR_H + (WALL_H - DOOR_H) / 2, 0, g);
  // Door frame. It sticks 2 cm into the opening (and below the lintel) so its faces never share a plane
  // with the wall's or the door's faces; shared planes flicker (z-fighting).
  const t = WALL_T + 0.06, inset = 0.02, fw = 0.12;
  const postX = DOOR_W / 2 - inset + fw / 2;
  box(fw, DOOR_H - inset, t, mats.trim, -postX, (DOOR_H - inset) / 2, 0, g);
  box(fw, DOOR_H - inset, t, mats.trim, postX, (DOOR_H - inset) / 2, 0, g);
  box(2 * postX + fw, fw, t, mats.trim, 0, DOOR_H - inset + fw / 2, 0, g);
  return g;
}

function buildRoom(parent, room, mats) {
  const { def, index } = room;
  const half = ROOM_SIZE / 2;
  const g = new THREE.Group();
  g.position.copy(room.center);
  parent.add(g);

  const wallMat = new THREE.MeshStandardMaterial({
    color: def.wallColor ? new THREE.Color(def.wallColor) : WALL_COLORS[index % WALL_COLORS.length],
    roughness: 0.9,
  });

  // floor, plus a solid base down to the ground for upper storeys
  const floorH = room.center.y + 0.2;
  box(ROOM_SIZE + WALL_T, floorH, ROOM_SIZE + WALL_T, mats.floor, 0, -floorH / 2, 0, g).material =
    [mats.base, mats.base, mats.floor, mats.base, mats.base, mats.base];

  let exitWall = null;
  const solidWalls = []; // walls without a doorway: where pictures go
  for (const side of SIDES) {
    const opening = side === room.exit || side === room.entrySide;
    // North/south walls run the full width; east/west walls fit between them, so no two walls overlap
    // (overlapping faces at the same height flicker, known as z-fighting).
    const len = side === 'north' || side === 'south' ? ROOM_SIZE + WALL_T : ROOM_SIZE - WALL_T;
    const w = buildWall(opening, wallMat, mats, len);
    const d = dirVec(side);
    w.position.copy(d).multiplyScalar(half);
    w.rotation.y = yawOf(d);
    g.add(w);
    if (side === room.exit) exitWall = w;
    w.userData.side = side;
    if (!opening) solidWalls.push(w);
  }

  // Sliding door (slides sideways into the wall)
  const door = new THREE.Group();
  door.userData.occluders = true;
  exitWall.add(door);
  box(DOOR_W, DOOR_H, 0.08, mats.door, 0, DOOR_H / 2, 0, door);
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff3b30, emissiveIntensity: 1.2 });
  const stripe = box(DOOR_W * 0.8, 0.06, 0.12, stripeMat, 0, DOOR_H * 0.55, 0, door);

  // Status light above the door, and the room sign
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff3b30, emissiveIntensity: 2 });
  const light = box(0.5, 0.08, 0.04, lightMat, 0, DOOR_H + 0.22, -WALL_T / 2 - 0.02, exitWall);
  const title = def.title || `Room ${index + 1}`;
  const sign = textPlane(2.2, 0.5, drawSign);
  sign.redraw(room.connector.isExit ? `${title} · EXIT` : title);
  sign.mesh.position.set(0, DOOR_H + 0.6, -WALL_T / 2 - 0.02);
  sign.mesh.rotation.y = Math.PI;
  exitWall.add(sign.mesh);

  // Console, facing into the room
  const con = new THREE.Group();
  con.position.copy(room.consolePos).sub(room.center);
  con.rotation.y = yawOf(room.dir.clone().negate());
  g.add(con);
  box(0.7, 0.9, 0.45, mats.console, 0, 0.45, 0, con);
  box(0.62, 0.04, 0.24, mats.keys, 0, 0.92, 0.12, con);
  const head = new THREE.Group();
  head.position.set(0, 1.12, -0.12);
  head.rotation.x = -0.55;
  con.add(head);
  box(0.82, 0.56, 0.08, mats.console, 0, 0, 0, head);
  const screen = textPlane(0.74, 0.48, (c, w, h, state) => drawScreen(c, w, h, title, state), 600);
  screen.mesh.position.z = 0.05;
  head.add(screen.mesh);
  screen.redraw('locked');

  let doorT = 0, doorTarget = 0, deniedTimer = 0, state = 'locked';
  const setScreen = (s) => { state = s; screen.redraw(s); };
  return {
    room,
    solidWalls,
    setScreen,
    deny() { setScreen('denied'); deniedTimer = 1.4; },
    open() {
      setScreen('granted');
      doorTarget = 1;
      light.material.emissive.setHex(0x30d158); // (material may be cloned for fading)
      stripe.material.emissive.setHex(0x30d158);
    },
    update(dt) {
      if (deniedTimer > 0 && (deniedTimer -= dt) <= 0 && state === 'denied') setScreen('locked');
      doorT += (doorTarget - doorT) * (1 - Math.exp(-dt * 3));
      door.position.x = doorT * (DOOR_W + 0.05);
    },
  };
}

function buildConnector(parent, room, mats) {
  const { len, rise, type, isExit, start } = room.connector;
  const g = new THREE.Group();
  g.position.copy(start);
  g.rotation.y = yawOf(room.dir); // local +Z points along the path
  parent.add(g);
  const W = DOOR_W + 0.6;
  const groundY = -start.y - 0.2; // local y of the ground plane
  // Start and end at the outside face of the room walls, not inside them, so nothing overlaps.
  const a = WALL_T / 2;
  const b = isExit ? len : len - WALL_T / 2;
  const L = b - a, mid = (a + b) / 2;

  if (type === 'corridor') {
    const h = -groundY;
    const floor = box(W, h, L, mats.hall, 0, groundY + h / 2, mid, g);
    floor.material = [mats.base, mats.base, mats.hall, mats.base, mats.base, mats.base];
    for (const s of [-1, 1]) {
      box(WALL_T, WALL_H, L, mats.trim, s * (W / 2 + WALL_T / 2), WALL_H / 2, mid, g).userData.occluder = true;
    }
  } else {
    const n = Math.max(6, Math.round(Math.abs(rise) / 0.3));
    const run = L / n;
    for (let i = 0; i < n; i++) {
      const top = (rise * (i + 0.5)) / n;
      const h = top - groundY;
      box(W, h, run, mats.stairs, 0, groundY + h / 2, a + (i + 0.5) * run, g);
    }
    // sloped railings with posts
    const slope = Math.hypot(len, rise);
    const angle = Math.atan2(rise, len);
    for (const s of [-1, 1]) {
      const x = s * (W / 2 + 0.05);
      const rail = box(0.08, 0.08, slope, mats.rail, x, rise / 2 + 1.0, len / 2, g);
      rail.rotation.x = -angle;
      for (let k = 0; k <= 4; k++) {
        const z = a + 0.05 + ((L - 0.1) * k) / 4; // keep posts clear of the walls
        const y = (rise * (z / len));
        box(0.06, 1.0, 0.06, mats.rail, x, y + 0.5, z, g);
      }
    }
  }

  if (isExit) {
    const sign = textPlane(1.6, 0.45, drawSign);
    sign.redraw('EXIT', '#1e7d3a');
    const endY = rise + DOOR_H + 0.3;
    sign.mesh.position.set(0, endY, len);
    sign.mesh.rotation.y = Math.PI;
    g.add(sign.mesh);
    box(0.12, endY + 0.25 - rise, 0.12, mats.trim, -0.9, rise + (endY + 0.25 - rise) / 2, len, g);
    box(0.12, endY + 0.25 - rise, 0.12, mats.trim, 0.9, rise + (endY + 0.25 - rise) / 2, len, g);

    // Terrace past the EXIT, where the student celebrates.
    const T = TERRACE_SIZE, h = rise - groundY;
    const terrace = box(T, h, T, mats.hall, 0, groundY + h / 2, len + T / 2, g);
    terrace.material = [mats.base, mats.base, mats.hall, mats.base, mats.base, mats.base];
    // Railing on the three open sides. Rails butt against each other so their faces never overlap.
    const railY = rise + 1.0, r = 0.08, z0 = len, z1 = len + T, x = T / 2 - r / 2;
    box(T, r, r, mats.rail, 0, railY, z1 - r / 2, g); // far side
    for (const s of [-1, 1]) {
      box(r, r, T - r, mats.rail, s * x, railY, z0 + (T - r) / 2, g); // left / right
      for (let k = 0; k <= 4; k++) box(0.04, 1.0, 0.04, mats.rail, s * x, rise + 0.5, z0 + 0.2 + ((T - 0.4) * k) / 4, g);
    }
    for (let k = 1; k < 4; k++) box(0.04, 1.0, 0.04, mats.rail, -T / 2 + (T * k) / 4, rise + 0.5, z1 - r / 2, g);
  }
}

/** Size of the square terrace at the very end of the level. */
export const TERRACE_SIZE = 7;

// ---------------------------------------------------------------------------
// Framed pictures on the walls

const PIC_MAX_W = 1.8;
const PIC_MAX_H = 1.3;
const PIC_Y = 1.75; // height of the picture's centre
const textureLoader = new THREE.TextureLoader();

function hangPicture(wall, { url, caption }, x, mats) {
  const z = -WALL_T / 2; // inner face of the wall (walls face outwards along +Z)
  const frame = box(1, 1, 0.05, mats.trim, x, PIC_Y, z - 0.025, wall);
  const picMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), picMat);
  pic.position.set(x, PIC_Y, z - 0.07);
  pic.rotation.y = Math.PI;
  wall.add(pic);

  let plate = null;
  if (caption) {
    plate = textPlane(1.2, 0.18, drawSign);
    plate.redraw(caption);
    plate.mesh.rotation.y = Math.PI;
    wall.add(plate.mesh);
  }

  textureLoader.load(url, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const aspect = tex.image.width / tex.image.height;
    let w = PIC_MAX_W, h = w / aspect;
    if (h > PIC_MAX_H) { h = PIC_MAX_H; w = h * aspect; }
    pic.material.map = tex; // material may have been cloned for fading, so use pic.material
    pic.material.needsUpdate = true;
    pic.scale.set(w, h, 1);
    frame.scale.set(w + 0.12, h + 0.12, 1);
    plate?.mesh.position.set(x, PIC_Y - h / 2 - 0.2, z - 0.02);
  });
}

const PIC_SPACING = 2.7;
const PICS_PER_WALL = 3;

/** Hangs up to 3 pictures side by side on one wall, in list order from left to right (seen from inside). */
function hangRow(wall, row, mats) {
  // Seen from inside the room, the wall's local +X is on the viewer's left.
  row.forEach((p, i) => hangPicture(wall, p, ((row.length - 1) / 2 - i) * PIC_SPACING, mats));
}

/**
 * Spreads the pictures over the rooms: picture k goes to room k % rooms, so every room gets some.
 * A room can pick its own pictures with "pictures": ["Joe Touzin", ...] in rooms.json (file names,
 * extension optional). Those hang only there, side by side on one side wall in the listed order;
 * all other pictures keep their usual rooms.
 */
function hangPictures(handles, pictures, mats) {
  const key = (name) => String(name).toLowerCase().replace(/.[a-z0-9]+$/, '');
  const byName = new Map(pictures.map((p) => [key(p.caption), p]));
  const chosen = handles.map((h, r) => (h.room.def.pictures || []).map((name) => {
    const p = byName.get(key(name));
    if (!p) console.warn(`Room ${r + 1}: no picture called "${name}" in the assets folder.`);
    return p;
  }).filter(Boolean));
  const claimed = new Set(chosen.flat());
  const auto = handles.map(() => []);
  pictures.forEach((p, k) => { if (!claimed.has(p)) auto[k % handles.length].push(p); });

  handles.forEach((h, r) => {
    // Side walls first; the wall facing the exit door comes last.
    const behind = OPPOSITE[h.room.exit];
    const walls = [...h.solidWalls].sort((a, b) => (a.userData.side === behind) - (b.userData.side === behind));
    const rows = [];
    for (let i = 0; i < chosen[r].length; i += PICS_PER_WALL) rows.push(chosen[r].slice(i, i + PICS_PER_WALL));
    // Automatic pictures: one per remaining wall, centred.
    auto[r].forEach((p) => rows.push([p]));
    rows.forEach((row, i) => {
      if (i < walls.length) hangRow(walls[i], row, mats);
      else console.warn(`Room ${r + 1}: not enough free walls for picture "${row[0].caption}".`);
    });
  });
}

export function buildLevel(scene, rooms, pictures = []) {
  const group = new THREE.Group();
  scene.add(group);
  const mats = makeMaterials();

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.MeshStandardMaterial({ color: 0x4a7a45, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.201;
  ground.receiveShadow = true;
  group.add(ground);

  const handles = rooms.map((r) => buildRoom(group, r, mats));
  rooms.forEach((r) => buildConnector(group, r, mats));
  hangPictures(handles, pictures, mats);

  // Walls that may block the camera's view of the student get their own
  // material so each can be faded out on its own (see fadeOccluders in main.js).
  const occluders = [];
  group.traverse((o) => {
    if (o.isMesh && (o.userData.occluder || o.parent?.userData.occluders)) {
      o.material = o.material.clone();
      o.material.transparent = false;
      o.userData.fade = 1;
      occluders.push(o);
    }
  });

  return {
    rooms: handles,
    occluders,
    update(dt) { handles.forEach((h) => h.update(dt)); },
  };
}
