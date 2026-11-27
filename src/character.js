import * as THREE from 'three';

// Placeholder student built from simple shapes. To swap in a rigged .glb model later,
// keep the same public API: root, state ('idle' | 'walk' | 'read' | 'type' | 'cheer'), setLook(), update(dt).
// School uniform: navy V-neck sweater with crest, pale-blue shirt (collar and cuffs), dark trousers, black shoes.
// `tie` is optional (null = no tie).
const UNIFORM = { sweater: 0x0e2a63, shirt: 0xc9dcf2, crest: 0xdbe7f4, pants: 0x1f2a3d, shoes: 0x141414 };
const LOOKS = {
  female: { ...UNIFORM, skin: 0xf1c27d, hair: 0x5a3520, tie: null, longHair: true },
  male: { ...UNIFORM, skin: 0xd9a066, hair: 0x2b1b10, tie: 0x2e5fa8, longHair: false },
};

const POSE_KEYS = ['legL', 'legR', 'armL', 'armR', 'armLz', 'armRz', 'head', 'bob', 'lean'];

export class Student {
  constructor(look = 'female') {
    this.root = new THREE.Group();
    this.state = 'idle';
    this.time = 0;
    this.phase = 0;
    this.pose = Object.fromEntries(POSE_KEYS.map((k) => [k, 0]));
    this.setLook(look);
  }

  setLook(look) {
    if (this.body) {
      this.root.remove(this.body);
      this.body.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
    this.look = look;
    const L = LOOKS[look] || LOOKS.female;
    const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 });
    const skin = mat(L.skin), hair = mat(L.hair), pants = mat(L.pants), shoes = mat(L.shoes);
    const sweater = mat(L.sweater), shirt = mat(L.shirt), crest = mat(L.crest);

    const body = new THREE.Group();
    this.body = body;
    this.root.add(body);
    const add = (geo, m, parent, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const pivot = (parent, x, y, z = 0) => {
      const p = new THREE.Group();
      p.position.set(x, y, z);
      parent.add(p);
      return p;
    };

    // legs (pivot at the hip, mesh hangs down)
    for (const side of [1, -1]) {
      const leg = pivot(body, 0.11 * side, 0.92);
      add(new THREE.CapsuleGeometry(0.09, 0.7, 4, 10), pants, leg, 0, -0.44);
      add(new THREE.BoxGeometry(0.16, 0.1, 0.27), shoes, leg, 0, -0.86, 0.04);
      if (side === 1) this.legL = leg; else this.legR = leg;
    }
    add(new THREE.BoxGeometry(0.4, 0.2, 0.25), pants, body, 0, 0.96);

    // upper body
    const upper = pivot(body, 0, 0.92);
    this.upper = upper;
    add(new THREE.BoxGeometry(0.46, 0.58, 0.27), sweater, upper, 0, 0.36);
    const front = 0.137; // just in front of the sweater
    // V-neck showing the shirt, with collar points
    const vee = add(new THREE.BoxGeometry(0.15, 0.15, 0.01), shirt, upper, 0, 0.62, front);
    vee.rotation.z = Math.PI / 4;
    for (const side of [1, -1]) {
      const collar = add(new THREE.BoxGeometry(0.1, 0.05, 0.02), shirt, upper, 0.06 * side, 0.64, front + 0.005);
      collar.rotation.z = -0.5 * side;
    }
    if (L.tie != null) {
      const tie = mat(L.tie);
      add(new THREE.BoxGeometry(0.045, 0.04, 0.02), tie, upper, 0, 0.62, front + 0.012); // knot
      add(new THREE.BoxGeometry(0.05, 0.12, 0.012), tie, upper, 0, 0.54, front + 0.008);
    }
    // crest on the left chest
    const badge = add(new THREE.CircleGeometry(0.045, 16), crest, upper, 0.11, 0.46, front + 0.006);
    badge.castShadow = false;
    for (const side of [1, -1]) {
      const arm = pivot(upper, 0.3 * side, 0.6);
      add(new THREE.CapsuleGeometry(0.075, 0.42, 4, 10), sweater, arm, 0, -0.28);
      add(new THREE.CylinderGeometry(0.068, 0.068, 0.05, 12), shirt, arm, 0, -0.52); // shirt cuff
      add(new THREE.SphereGeometry(0.075, 12, 10), skin, arm, 0, -0.6);
      if (side === 1) this.armL = arm; else this.armR = arm;
    }
    add(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 10), skin, upper, 0, 0.68);

    // head
    const head = pivot(upper, 0, 0.72);
    this.head = head;
    add(new THREE.SphereGeometry(0.21, 20, 16), skin, head, 0, 0.2);
    const eye = new THREE.MeshStandardMaterial({ color: 0x111111 });
    add(new THREE.SphereGeometry(0.026, 8, 8), eye, head, 0.075, 0.23, 0.19);
    add(new THREE.SphereGeometry(0.026, 8, 8), eye, head, -0.075, 0.23, 0.19);
    add(new THREE.BoxGeometry(0.08, 0.015, 0.02), mat(0x9c4a3a), head, 0, 0.12, 0.2);
    const cap = add(new THREE.SphereGeometry(0.225, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), hair, head, 0, 0.21, -0.01);
    cap.rotation.x = -0.35;
    if (L.longHair) {
      add(new THREE.BoxGeometry(0.42, 0.48, 0.13), hair, head, 0, 0.05, -0.14);
      add(new THREE.BoxGeometry(0.07, 0.36, 0.16), hair, head, 0.19, 0.08, -0.02);
      add(new THREE.BoxGeometry(0.07, 0.36, 0.16), hair, head, -0.19, 0.08, -0.02);
    }
  }

  update(dt) {
    const t = (this.time += dt);
    const target = { legL: 0, legR: 0, armL: 0, armR: 0, armLz: 0.08, armRz: -0.08, head: 0, bob: 0, lean: 0 };

    switch (this.state) {
      case 'walk': {
        this.phase += dt * 8.5;
        const s = Math.sin(this.phase);
        target.legL = s * 0.6; target.legR = -s * 0.6;
        target.armL = -s * 0.5; target.armR = s * 0.5;
        target.bob = Math.abs(Math.cos(this.phase)) * 0.05;
        target.lean = 0.06;
        break;
      }
      case 'read':
        target.head = 0.3;
        target.armL = target.armR = -0.25 + Math.sin(t * 1.5) * 0.03;
        target.bob = Math.sin(t * 2) * 0.008;
        break;
      case 'type':
        target.head = 0.35;
        target.lean = 0.08;
        target.armL = -1.05 + Math.sin(t * 24) * 0.12;
        target.armR = -1.05 + Math.sin(t * 24 + 1.7) * 0.12;
        target.armLz = target.armRz = 0;
        break;
      case 'cheer':
        target.armL = target.armR = -2.9;
        target.armLz = 0.35; target.armRz = -0.35;
        target.bob = Math.abs(Math.sin(t * 7)) * 0.18;
        target.head = -0.2;
        break;
      case 'celebrate': {
        // Jump for joy: big hops, legs tucked in the air, arms waving overhead.
        const hop = Math.abs(Math.sin(t * 5.5));
        target.bob = hop * 0.55;
        target.legL = target.legR = -0.35 * hop;
        target.armL = -2.8 + Math.sin(t * 11) * 0.35;
        target.armR = -2.8 + Math.sin(t * 11 + Math.PI) * 0.35;
        target.armLz = 0.45; target.armRz = -0.45;
        target.head = -0.3;
        
        break;
      }
      default: // idle
        target.armL = target.armR = Math.sin(t * 2) * 0.03;
        target.bob = Math.sin(t * 2) * 0.008;
    }

    const k = 1 - Math.exp(-dt * 12);
    for (const key of POSE_KEYS) this.pose[key] += (target[key] - this.pose[key]) * k;
    const p = this.pose;
    this.legL.rotation.x = p.legL;
    this.legR.rotation.x = p.legR;
    this.armL.rotation.x = p.armL;
    this.armR.rotation.x = p.armR;
    this.armL.rotation.z = p.armLz;
    this.armR.rotation.z = p.armRz;
    this.head.rotation.x = p.head;
    this.upper.rotation.x = p.lean;
    this.body.position.y = p.bob;
  }
}
