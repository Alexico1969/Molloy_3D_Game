import * as THREE from 'three';

// Simple fireworks: a rocket rises, then bursts into glowing sparks that fall and fade.
const COLORS = [0xc9a24a, 0x3fa9e0, 0xffffff, 0xff5c5c, 0x5cff8a, 0xff8ad8, 0xffd84a];
const GRAVITY = 4.5;
const SPARKS = 110;
const SPARK_LIFE = 1.8; // seconds

let spriteTexture = null;
function sprite() {
  if (spriteTexture) return spriteTexture;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  spriteTexture = new THREE.CanvasTexture(cv);
  return spriteTexture;
}

function pointsMaterial(color, size) {
  return new THREE.PointsMaterial({
    color, size, map: sprite(), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
}

export class Fireworks {
  constructor(scene) {
    this.scene = scene;
    this.items = []; // rockets and bursts
    this.pending = []; // bursts created during update(), added afterwards
    this.center = new THREE.Vector3();
    this.active = false;
    this.timer = 0;
  }

  /** Start launching rockets around `center` (a Vector3, e.g. the student's position). */
  start(center) {
    this.center.copy(center);
    this.active = true;
    this.timer = 0;
  }

  stop() { this.active = false; }

  launch() {
    const x = this.center.x + (Math.random() - 0.5) * 16;
    const z = this.center.z + (Math.random() - 0.5) * 16;
    const from = new THREE.Vector3(x, this.center.y, z);
    const burstY = this.center.y + 5 + Math.random() * 3.5;
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    const pts = new THREE.Points(geo, pointsMaterial(0xfff2c0, 0.45));
    pts.position.copy(from);
    this.scene.add(pts);
    this.items.push({ kind: 'rocket', pts, burstY, color, speed: 9 + Math.random() * 3 });
  }

  burst(at, color) {
    const pos = new Float32Array(SPARKS * 3);
    const vel = new Float32Array(SPARKS * 3);
    const speed = 4 + Math.random() * 3;
    for (let i = 0; i < SPARKS; i++) {
      // random direction on a sphere
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const s = speed * (0.75 + Math.random() * 0.25);
      vel[i * 3] = r * Math.cos(a) * s;
      vel[i * 3 + 1] = u * s;
      vel[i * 3 + 2] = r * Math.sin(a) * s;
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, pointsMaterial(color, 0.5));
    pts.position.copy(at);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.pending.push({ kind: 'burst', pts, vel, age: 0 });
  }

  update(dt) {
    if (this.active) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.launch();
        if (Math.random() < 0.35) this.launch(); // sometimes two at once
        this.timer = 0.35 + Math.random() * 0.45;
      }
    }
    this.items = this.items.filter((it) => {
      if (it.kind === 'rocket') {
        it.pts.position.y += it.speed * dt;
        it.pts.position.x += Math.sin(it.pts.position.y * 3) * 0.01; // slight wobble
        if (it.pts.position.y >= it.burstY) {
          this.burst(it.pts.position, it.color);
          this.dispose(it.pts);
          return false;
        }
        return true;
      }
      it.age += dt;
      const p = it.pts.geometry.attributes.position;
      const drag = Math.exp(-dt * 1.4);
      for (let i = 0; i < SPARKS; i++) {
        it.vel[i * 3] *= drag;
        it.vel[i * 3 + 1] = it.vel[i * 3 + 1] * drag - GRAVITY * dt;
        it.vel[i * 3 + 2] *= drag;
        p.array[i * 3] += it.vel[i * 3] * dt;
        p.array[i * 3 + 1] += it.vel[i * 3 + 1] * dt;
        p.array[i * 3 + 2] += it.vel[i * 3 + 2] * dt;
      }
      p.needsUpdate = true;
      const life = 1 - it.age / SPARK_LIFE;
      it.pts.material.opacity = Math.max(0, life) * (0.75 + Math.random() * 0.25); // twinkle
      if (life <= 0) { this.dispose(it.pts); return false; }
      return true;
    });
    this.items.push(...this.pending);
    this.pending.length = 0;
  }

  dispose(pts) {
    this.scene.remove(pts);
    pts.geometry.dispose();
    pts.material.dispose();
  }
}
