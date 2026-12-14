// Sandshift 3D — the three machines. Each one builds itself from boxes and cylinders
// and exposes the same shape: update(dt, controls), a pour point, a scoop point, and a
// load (m3 per material).

import * as THREE from '../vendor/three.module.js';
import { MATS, roundedBox, shadowify } from './world.js';
import {
  BUCKET_EXC,
  BUCKET_LOADER,
  TRUCK_BED,
  MAT_COUNT,
  MATERIALS,
  newLoad,
  loadTotal,
  clamp,
  lerp,
  FIELD,
  FIELD_X1,
  FIELD_Z1,
} from './config.js';

class BaseMachine {
  constructor(kind, label) {
    this.kind = kind;
    this.label = label;
    this.group = new THREE.Group();
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
    this.speed = 0;
    this.load = newLoad();
    this.capacity = 1;
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
  }
  place(x, z, yaw) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.speed = 0;
    this.sync();
  }
  sync() {
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;
    this.group.updateMatrixWorld(true);
  }
  forward() {
    return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
  }
  drive(dt, throttle, steer, maxSpeed, accel, turnRate) {
    this.speed = lerp(this.speed, throttle * maxSpeed, clamp(accel * dt, 0, 1));
    const f = this.forward();
    this.x += f.x * this.speed * dt;
    this.z += f.z * this.speed * dt;
    this.yaw += steer * turnRate * clamp(Math.abs(this.speed) / 1.5, 0, 1) * Math.sign(this.speed || 1) * dt;
    this.x = clamp(this.x, FIELD.x0 + 1.0, FIELD_X1 - 1.0);
    this.z = clamp(this.z, FIELD.z0 + 1.0, FIELD_Z1 - 1.0);
    this.sync();
    return Math.abs(this.speed) / maxSpeed;
  }
  loadTotal() {
    return loadTotal(this.load);
  }
  loadFill() {
    return this.capacity ? clamp(this.loadTotal() / this.capacity, 0, 1) : 0;
  }
  clearLoad() {
    this.load.fill(0);
  }
}

// ---------------------------------------------------------------- excavator
export class Excavator extends BaseMachine {
  constructor() {
    super('exc', 'EXCAVATOR');
    this.capacity = BUCKET_EXC;
    this.swing = 0;
    this.boomA = 0.5;
    this.armA = -1.74;
    this.curlA = -0.6;
    this.build();
  }

  build() {
    const g = this.group;
    const BOOM_LEN = 3.9,
      ARM_LEN = 2.7;
    this.BOOM_LEN = BOOM_LEN;
    this.ARM_LEN = ARM_LEN;

    for (const sx of [-0.85, 0.85]) {
      const band = new THREE.Mesh(roundedBox(0.66, 0.62, 3.05, 0.26, 4), MATS.rubber);
      band.position.set(sx, 0.4, 0);
      g.add(band);
      for (const sz of [-1.2, 1.2]) {
        const sprocket = new THREE.Mesh(
          new THREE.CylinderGeometry(0.3, 0.3, 0.7, 18),
          new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.85, roughness: 0.5 })
        );
        sprocket.rotation.z = Math.PI / 2;
        sprocket.position.set(sx, 0.36, sz);
        g.add(sprocket);
      }
      for (let n = -5; n <= 5; n++) {
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.2), MATS.dark);
        shoe.position.set(sx, 0.055, n * 0.26);
        g.add(shoe);
        const shoeTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.2), MATS.dark);
        shoeTop.position.set(sx, 0.69, n * 0.26);
        g.add(shoeTop);
      }
    }
    const frame = new THREE.Mesh(roundedBox(1.75, 0.42, 2.1, 0.06), MATS.dark);
    frame.position.y = 0.66;
    g.add(frame);
    const slewRing = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.98, 0.18, 28), MATS.dark);
    slewRing.position.y = 0.9;
    g.add(slewRing);

    const turret = new THREE.Group();
    turret.position.y = 1.0;
    g.add(turret);
    this.turret = turret;
    const deck = new THREE.Mesh(roundedBox(2.6, 0.16, 2.05, 0.05), MATS.dark);
    deck.position.set(-0.1, 0.06, 0);
    turret.add(deck);
    const body = new THREE.Mesh(roundedBox(1.7, 0.98, 1.95, 0.12), MATS.paint);
    body.position.set(-0.5, 0.6, 0);
    turret.add(body);
    const counter = new THREE.Mesh(roundedBox(0.95, 1.02, 1.9, 0.14), MATS.paint);
    counter.position.set(-1.5, 0.58, 0);
    turret.add(counter);
    const counterTop = new THREE.Mesh(roundedBox(0.9, 0.14, 1.8, 0.06), MATS.dark);
    counterTop.position.set(-1.5, 1.12, 0);
    turret.add(counterTop);
    const hood = new THREE.Mesh(roundedBox(1.0, 0.34, 1.5, 0.08), MATS.dark);
    hood.position.set(-0.6, 1.14, -0.2);
    turret.add(hood);
    const cab = new THREE.Mesh(roundedBox(1.02, 1.28, 1.2, 0.1), MATS.paint);
    cab.position.set(0.62, 1.0, 0.4);
    turret.add(cab);
    const glass = new THREE.Mesh(roundedBox(0.9, 0.98, 1.06, 0.07), MATS.glass);
    glass.position.set(0.66, 1.12, 0.4);
    turret.add(glass);
    const roof = new THREE.Mesh(roundedBox(1.08, 0.1, 1.26, 0.04), MATS.paint);
    roof.position.set(0.62, 1.66, 0.4);
    turret.add(roof);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 1.1), MATS.steel);
    rail.position.set(0.13, 1.4, 0.4);
    turret.add(rail);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), MATS.glow);
    beacon.position.set(0.3, 1.78, 0.42);
    turret.add(beacon);
    this.beacon = beacon;
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.5, 10), MATS.steel);
    stack.position.set(-1.5, 1.4, 0.55);
    turret.add(stack);

    const armRoot = new THREE.Group();
    armRoot.position.set(0.45, 0.5, 0.0);
    armRoot.rotation.y = Math.PI / 2;
    turret.add(armRoot);
    this.armRoot = armRoot;
    const boomFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 16), MATS.dark);
    boomFoot.rotation.x = Math.PI / 2;
    armRoot.add(boomFoot);

    const boomPivot = new THREE.Group();
    armRoot.add(boomPivot);
    this.boomPivot = boomPivot;
    const boomMesh = new THREE.Mesh(roundedBox(BOOM_LEN, 0.54, 0.5, 0.09), MATS.paint);
    boomMesh.position.x = BOOM_LEN / 2;
    boomPivot.add(boomMesh);
    const boomTop = new THREE.Mesh(roundedBox(1.5, 0.1, 0.44, 0.04), MATS.paint);
    boomTop.position.set(1.5, 0.3, 0);
    boomPivot.add(boomTop);
    const boomNose = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.56, 16), MATS.dark);
    boomNose.rotation.x = Math.PI / 2;
    boomNose.position.x = BOOM_LEN;
    boomPivot.add(boomNose);

    const armPivot = new THREE.Group();
    armPivot.position.x = BOOM_LEN;
    boomPivot.add(armPivot);
    this.armPivot = armPivot;
    const armMesh = new THREE.Mesh(roundedBox(ARM_LEN, 0.4, 0.38, 0.08), MATS.paint);
    armMesh.position.x = ARM_LEN / 2;
    armPivot.add(armMesh);
    const armNose = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.44, 14), MATS.dark);
    armNose.rotation.x = Math.PI / 2;
    armNose.position.x = ARM_LEN;
    armPivot.add(armNose);

    const bucketPivot = new THREE.Group();
    bucketPivot.position.x = ARM_LEN;
    armPivot.add(bucketPivot);
    this.bucketPivot = bucketPivot;
    const bucket = new THREE.Group();
    bucketPivot.add(bucket);
    const bBack = new THREE.Mesh(roundedBox(0.12, 0.78, 1.06, 0.03), MATS.bucket);
    bBack.position.set(0.06, -0.36, 0);
    const bFloor = new THREE.Mesh(roundedBox(0.8, 0.1, 1.06, 0.03), MATS.bucket);
    bFloor.position.set(0.44, -0.72, 0);
    const bSideL = new THREE.Mesh(roundedBox(0.74, 0.74, 0.07, 0.03), MATS.bucket);
    bSideL.position.set(0.42, -0.38, 0.51);
    const bSideR = bSideL.clone();
    bSideR.position.z = -0.51;
    const bLip = new THREE.Mesh(roundedBox(0.14, 0.2, 1.08, 0.03), MATS.lip);
    bLip.position.set(0.8, -0.7, 0);
    bucket.add(bBack, bFloor, bSideL, bSideR, bLip);

    // material held in the bucket
    const grainGeo = new THREE.SphereGeometry(0.08, 7, 5);
    this.grainMat = new THREE.MeshStandardMaterial({ color: 0xd8b17b, roughness: 0.95 });
    this.grains = new THREE.InstancedMesh(grainGeo, this.grainMat, 14);
    this.grains.castShadow = true;
    bucket.add(this.grains);
    this.grainSlots = [];
    for (let n = 0; n < 14; n++) {
      this.grainSlots.push({
        x: 0.2 + Math.random() * 0.5,
        y: -0.66 + Math.random() * 0.3,
        z: -0.38 + Math.random() * 0.76,
        s: 0.75 + Math.random() * 0.5,
      });
    }
    this._dummy = new THREE.Object3D();

    // hydraulic rams
    this.rams = [];
    for (let n = 0; n < 2; n++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 12), MATS.steel);
      armRoot.add(m);
      this.rams.push(m);
    }

    this.tipObj = new THREE.Object3D();
    this.tipObj.position.set(0.86, -0.76, 0);
    bucketPivot.add(this.tipObj);
    this.scoopObj = new THREE.Object3D();
    this.scoopObj.position.set(0.4, -0.62, 0);
    bucketPivot.add(this.scoopObj);

    shadowify(g);
    this.setLoadVisual(0);
  }

  update(dt, ctl) {
    const pBoom = this.boomA,
      pArm = this.armA;
    this.swing += ctl.lx * 0.95 * dt;
    this.boomA = clamp(this.boomA + ctl.ly * 0.62 * dt, -0.62, 0.95);
    this.armA = clamp(this.armA + ctl.ry * 0.85 * dt, -2.05, 0.12);
    this.curlA = clamp(this.curlA + ctl.rx * 1.35 * dt, -1.62, 0.38);
    this.turret.rotation.y = this.swing;
    this.boomPivot.rotation.z = this.boomA;
    this.armPivot.rotation.z = this.armA;
    this.bucketPivot.rotation.z = this.curlA;

    const bx = 1.35 * Math.cos(this.boomA) - 0.16 * Math.sin(this.boomA);
    const by = 1.35 * Math.sin(this.boomA) + 0.16 * Math.cos(this.boomA);
    placeRam(this.rams[0], 0.15, -0.5, bx, by);
    const ax2 = this.BOOM_LEN * Math.cos(this.boomA) - 0.24 * Math.sin(this.boomA);
    const ay = this.BOOM_LEN * Math.sin(this.boomA) + 0.24 * Math.cos(this.boomA);
    const cx = ax2 + 0.62 * Math.cos(this.boomA + this.armA) - 0.2 * Math.sin(this.boomA + this.armA);
    const cy = ay + 0.62 * Math.sin(this.boomA + this.armA) + 0.2 * Math.cos(this.boomA + this.armA);
    placeRam(this.rams[1], ax2, ay, cx, cy);

    this.group.updateMatrixWorld(true);

    // the bucket digs into the material, but never through the concrete pad
    if (this.floorY !== undefined) {
      this.tipObj.getWorldPosition(this._v);
      const goingDown = this.boomA < pBoom - 1e-6 || this.armA < pArm - 1e-6;
      if (this._v.y < this.floorY && goingDown) {
        this.boomA = pBoom;
        this.armA = pArm;
        this.boomPivot.rotation.z = this.boomA;
        this.armPivot.rotation.z = this.armA;
        this.group.updateMatrixWorld(true);
      }
    }
    return Math.abs(ctl.lx) + Math.abs(ctl.ly) + Math.abs(ctl.rx) + Math.abs(ctl.ry);
  }

  curlNorm() {
    return clamp((this.curlA - 0.38) / (-1.62 - 0.38), 0, 1);
  }
  tipPoint(out) {
    return this.tipObj.getWorldPosition(out);
  }
  scoopPoint(out) {
    return this.scoopObj.getWorldPosition(out);
  }
  setLoadVisual(frac) {
    const shown = Math.round(clamp(frac, 0, 1) * 14);
    const d = this._dummy;
    for (let n = 0; n < 14; n++) {
      const s = this.grainSlots[n];
      const on = n < shown;
      d.position.set(s.x, s.y + frac * 0.1, s.z);
      d.scale.setScalar(on ? s.s * (0.6 + frac * 0.6) : 0.0001);
      d.updateMatrix();
      this.grains.setMatrixAt(n, d.matrix);
    }
    this.grains.instanceMatrix.needsUpdate = true;
    this.grainMat.color.copy(tintOf(this.load));
  }
  setActive(on) {
    if (this.beacon) this.beacon.material = on ? MATS.glow : MATS.dark;
  }
}

function placeRam(mesh, ax, ay, bx, by) {
  const dx = bx - ax,
    dy = by - ay;
  const len = Math.hypot(dx, dy);
  mesh.position.set((ax + bx) / 2, (ay + by) / 2, 0.34);
  mesh.scale.set(1, Math.max(0.05, len), 1);
  mesh.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
}

const _tint = new THREE.Color();
function tintOf(load) {
  let best = 0,
    bi = 0;
  for (let i = 0; i < load.length; i++)
    if (load[i] > best) {
      best = load[i];
      bi = i;
    }
  return _tint.setHex(MATERIALS[bi].hex, THREE.SRGBColorSpace);
}

// ---------------------------------------------------------------- wheel loader
export class Loader extends BaseMachine {
  constructor() {
    super('loader', 'LOADER');
    this.capacity = BUCKET_LOADER;
    this.lift = 0;
    this.curl = 0.2;
    this.build();
  }

  build() {
    const g = this.group;
    // rear chassis
    const body = new THREE.Mesh(roundedBox(1.9, 1.05, 2.5, 0.14), MATS.paintBlue);
    body.position.set(0, 1.0, 0.5);
    g.add(body);
    const hood = new THREE.Mesh(roundedBox(1.7, 0.62, 1.1, 0.1), MATS.paintBlue);
    hood.position.set(0, 1.6, 1.05);
    g.add(hood);
    const cab = new THREE.Mesh(roundedBox(1.5, 1.15, 1.25, 0.12), MATS.paintBlue);
    cab.position.set(0, 2.15, -0.25);
    g.add(cab);
    const glass = new THREE.Mesh(roundedBox(1.32, 0.85, 1.06, 0.08), MATS.glass);
    glass.position.set(0, 2.2, -0.25);
    g.add(glass);
    const roof = new THREE.Mesh(roundedBox(1.56, 0.1, 1.3, 0.04), MATS.paintBlue);
    roof.position.set(0, 2.76, -0.25);
    g.add(roof);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), MATS.glow);
    beacon.position.set(0.5, 2.85, -0.25);
    g.add(beacon);
    this.beacon = beacon;

    // wheels
    this.wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.5, 20);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.54, 12);
    hubGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [-0.95, -0.85],
      [0.95, -0.85],
      [-0.95, 1.35],
      [0.95, 1.35],
    ]) {
      const w = new THREE.Group();
      const tyre = new THREE.Mesh(wheelGeo, MATS.rubber);
      const hub = new THREE.Mesh(hubGeo, MATS.steel);
      w.add(tyre, hub);
      w.position.set(wx, 0.62, wz);
      g.add(w);
      this.wheels.push(w);
    }

    // lift arms + bucket
    const liftArm = new THREE.Group();
    liftArm.position.set(0, 1.05, -1.25);
    g.add(liftArm);
    this.liftArm = liftArm;
    for (const sx of [-0.78, 0.78]) {
      const arm = new THREE.Mesh(roundedBox(0.2, 0.24, 1.9, 0.06), MATS.paintBlue);
      arm.position.set(sx, 0.05, -0.85);
      liftArm.add(arm);
    }
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.7, 12), MATS.steel);
    cross.rotation.z = Math.PI / 2;
    cross.position.set(0, 0.05, -1.75);
    liftArm.add(cross);

    const bucketPivot = new THREE.Group();
    bucketPivot.position.set(0, 0.0, -1.85);
    liftArm.add(bucketPivot);
    this.bucketPivot = bucketPivot;
    const bucket = new THREE.Group();
    bucketPivot.add(bucket);
    const bw = 2.0,
      bh = 0.95,
      bd = 1.0;
    const floor = new THREE.Mesh(roundedBox(bw, 0.1, bd, 0.03), MATS.bucket);
    floor.position.set(0, -bh / 2, -bd / 2);
    const back = new THREE.Mesh(roundedBox(bw, bh, 0.1, 0.03), MATS.bucket);
    back.position.set(0, 0, 0.02);
    const sideL = new THREE.Mesh(roundedBox(0.1, bh, bd, 0.03), MATS.bucket);
    sideL.position.set(-bw / 2, 0, -bd / 2);
    const sideR = sideL.clone();
    sideR.position.x = bw / 2;
    const lip = new THREE.Mesh(roundedBox(bw + 0.04, 0.14, 0.22, 0.03), MATS.lip);
    lip.position.set(0, -bh / 2, -bd);
    bucket.add(floor, back, sideL, sideR, lip);

    const grainGeo = new THREE.SphereGeometry(0.11, 7, 5);
    this.grainMat = new THREE.MeshStandardMaterial({ color: 0xd8b17b, roughness: 0.95 });
    this.grains = new THREE.InstancedMesh(grainGeo, this.grainMat, 18);
    this.grains.castShadow = true;
    bucket.add(this.grains);
    this.grainSlots = [];
    for (let n = 0; n < 18; n++) {
      this.grainSlots.push({
        x: -bw / 2 + 0.16 + Math.random() * (bw - 0.32),
        y: -bh / 2 + 0.12 + Math.random() * 0.45,
        z: -0.1 - Math.random() * (bd - 0.2),
        s: 0.8 + Math.random() * 0.5,
      });
    }
    this._dummy = new THREE.Object3D();

    this.scoopObj = new THREE.Object3D();
    this.scoopObj.position.set(0, -bh / 2, -bd);
    bucketPivot.add(this.scoopObj);
    this.tipObj = new THREE.Object3D();
    this.tipObj.position.set(0, -bh / 2 + 0.2, -bd * 0.75);
    bucketPivot.add(this.tipObj);

    shadowify(g);
    this.setLoadVisual(0);
  }

  update(dt, ctl) {
    const act = this.drive(dt, ctl.ly, ctl.lx, 3.6, 6.0, 1.5);
    this.lift = clamp(this.lift + ctl.ry * 0.9 * dt, 0, 1);
    this.curl = clamp(this.curl - ctl.rx * 1.5 * dt, -1, 1);
    this.liftArm.rotation.x = this.lift * 0.8;
    this.bucketPivot.rotation.x = -this.lift * 0.8 + this.curl * 0.5;
    for (const w of this.wheels) w.rotation.x -= this.speed * dt * 1.6;
    this.group.updateMatrixWorld(true);
    return Math.max(act, Math.abs(ctl.ry) + Math.abs(ctl.rx) * 0.6);
  }

  tipPoint(out) {
    return this.tipObj.getWorldPosition(out);
  }
  scoopPoint(out) {
    return this.scoopObj.getWorldPosition(out);
  }
  canScoop() {
    return this.lift < 0.4;
  }
  isDumping() {
    return this.curl < -0.35;
  }
  isScooping() {
    return this.curl > 0.25;
  }
  setLoadVisual(frac) {
    const shown = Math.round(clamp(frac, 0, 1) * 18);
    const d = this._dummy;
    for (let n = 0; n < 18; n++) {
      const s = this.grainSlots[n];
      const on = n < shown;
      d.position.set(s.x, s.y + frac * 0.12, s.z);
      d.scale.setScalar(on ? s.s * (0.6 + frac * 0.5) : 0.0001);
      d.updateMatrix();
      this.grains.setMatrixAt(n, d.matrix);
    }
    this.grains.instanceMatrix.needsUpdate = true;
    this.grainMat.color.copy(tintOf(this.load));
  }
  setActive(on) {
    if (this.beacon) this.beacon.material = on ? MATS.glow : MATS.dark;
  }
}

// ---------------------------------------------------------------- dump truck
export class Truck extends BaseMachine {
  constructor() {
    super('truck', 'TRUCK');
    this.capacity = TRUCK_BED;
    this.tip = 0;
    this.build();
  }

  build() {
    const g = this.group;
    const chassis = new THREE.Mesh(roundedBox(2.1, 0.3, 5.0, 0.08), MATS.dark);
    chassis.position.set(0, 0.85, 0);
    g.add(chassis);
    const cab = new THREE.Mesh(roundedBox(2.0, 1.3, 1.5, 0.14), MATS.paintRed);
    cab.position.set(0, 1.65, -1.65);
    g.add(cab);
    const glass = new THREE.Mesh(roundedBox(1.8, 0.75, 0.12, 0.06), MATS.glass);
    glass.position.set(0, 1.85, -2.36);
    g.add(glass);
    const nose = new THREE.Mesh(roundedBox(2.0, 0.55, 0.5, 0.1), MATS.paintRed);
    nose.position.set(0, 1.2, -2.35);
    g.add(nose);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), MATS.glow);
    beacon.position.set(0.6, 2.35, -1.65);
    g.add(beacon);
    this.beacon = beacon;

    // tipping bed, pivoted at the rear
    const bedPivot = new THREE.Group();
    bedPivot.position.set(0, 1.05, 2.1);
    g.add(bedPivot);
    this.bedPivot = bedPivot;
    const bed = new THREE.Group();
    bed.position.set(0, 0, -1.35);
    bedPivot.add(bed);
    const bedFloor = new THREE.Mesh(roundedBox(2.15, 0.12, 2.7, 0.03), MATS.bucket);
    bedFloor.position.set(0, 0, 0);
    const bedBack = new THREE.Mesh(roundedBox(2.15, 1.25, 0.12, 0.03), MATS.bucket);
    bedBack.position.set(0, 0.62, -1.34);
    const bedSideL = new THREE.Mesh(roundedBox(0.12, 0.95, 2.7, 0.03), MATS.bucket);
    bedSideL.position.set(-1.05, 0.48, 0);
    const bedSideR = bedSideL.clone();
    bedSideR.position.x = 1.05;
    const bedFront = new THREE.Mesh(roundedBox(2.15, 0.95, 0.12, 0.03), MATS.bucket);
    bedFront.position.set(0, 0.48, 1.32);
    bed.add(bedFloor, bedBack, bedSideL, bedSideR, bedFront);

    const fillMat = new THREE.MeshStandardMaterial({ color: 0xd8b17b, roughness: 0.95 });
    const fill = new THREE.Mesh(new THREE.BoxGeometry(1.95, 1, 2.5), fillMat);
    fill.position.set(0, 0.06, 0);
    fill.visible = false;
    bed.add(fill);
    this.fill = fill;
    this.fillMat = fillMat;

    this.bedObj = new THREE.Object3D();
    this.bedObj.position.set(0, 0.7, 0);
    bed.add(this.bedObj);
    this.tipObj = new THREE.Object3D();
    this.tipObj.position.set(0, 0.12, 1.45);
    bed.add(this.tipObj);

    // three axles
    this.wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.46, 20);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wz of [-1.75, 1.35, 2.25]) {
      for (const wx of [-1.02, 1.02]) {
        const w = new THREE.Mesh(wheelGeo, MATS.rubber);
        w.position.set(wx, 0.62, wz);
        g.add(w);
        this.wheels.push(w);
      }
    }

    shadowify(g);
  }

  update(dt, ctl) {
    const act = this.drive(dt, ctl.ly, ctl.lx, 4.2, 5.0, 1.25);
    this.tip = clamp(this.tip + ctl.ry * 0.75 * dt, 0, 1);
    this.bedPivot.rotation.x = this.tip * 0.9;
    for (const w of this.wheels) w.rotation.x -= this.speed * dt * 1.6;
    this.group.updateMatrixWorld(true);
    return Math.max(act, Math.abs(ctl.ry) * 0.7);
  }

  tipPoint(out) {
    return this.tipObj.getWorldPosition(out);
  }
  bedPoint(out) {
    return this.bedObj.getWorldPosition(out);
  }
  isTipping() {
    return this.tip > 0.55;
  }
  setLoadVisual(frac) {
    const f = clamp(frac, 0, 1);
    this.fill.visible = f > 0.01;
    this.fill.scale.y = Math.max(0.02, f * 0.8);
    this.fill.position.y = 0.06 + (f * 0.8) / 2;
    this.fillMat.color.copy(tintOf(this.load));
  }
  setActive(on) {
    if (this.beacon) this.beacon.material = on ? MATS.glow : MATS.dark;
  }
}
