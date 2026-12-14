// Sandshift 3D — game glue: screens, level flow, input, camera, interactions, HUD.

import * as THREE from '../vendor/three.module.js';
import { World, roundedBox, shadowify, MATS } from './world.js';
import { SandField } from './field.js';
import { Excavator, Loader, Truck } from './machines.js';
import { Audio } from './audio.js';
import { LEVELS, FREE } from './levels.js';
import { MATERIALS, MAT_COUNT, clamp, lerp, FIELD, FIELD_X1, FIELD_Z1 } from './config.js';

// ---------------------------------------------------------------- diagnostics
const diag = {
  errors: [],
  frames: 0,
  ready: false,
  mode: 'loading',
  level: 0,
  delivered: 0,
  progress: 0,
  active: '',
  machines: [],
};
window.__diag = diag;
addEventListener('error', (e) => diag.errors.push(String(e.message || e)));
addEventListener('unhandledrejection', (e) => diag.errors.push('promise: ' + String(e.reason)));

const P = new URLSearchParams(location.search);
if (P.get('ui') === '0') document.body.classList.add('noui');

// ---------------------------------------------------------------- save file
const SAVE_KEY = 'sandshift3d.save.v1';
const defaultSave = () => ({ unlocked: 1, stars: {}, best: {}, sound: true, quality: 'high' });
let save = defaultSave();
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) save = Object.assign(defaultSave(), JSON.parse(raw));
} catch (e) {
  /* private mode: keep defaults */
}
function persist() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch (e) {
    /* ignore */
  }
}

// ---------------------------------------------------------------- world
const world = new World(document.getElementById('app'));
world.setQuality(save.quality === 'low' ? 'low' : 'high');
const scene = world.scene;
const camera = world.camera;
const dust = world.dust;

const field = new SandField(scene, world.TEX.grain);
const audio = new Audio();
audio.enabled = save.sound !== false;

// ---------------------------------------------------------------- hopper
function buildHopper() {
  const g = new THREE.Group();
  const hopMat = new THREE.MeshStandardMaterial({ color: 0x8b9299, metalness: 0.8, roughness: 0.38, side: THREE.DoubleSide });
  const hopInner = new THREE.MeshStandardMaterial({ color: 0x50575e, metalness: 0.7, roughness: 0.55, side: THREE.DoubleSide });
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 0.72, 1.2, 4, 1, true), hopMat);
  bin.rotation.y = Math.PI / 4;
  bin.position.y = 1.35;
  const binInner = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 0.66, 1.16, 4, 1, true), hopInner);
  binInner.rotation.y = Math.PI / 4;
  binInner.position.y = 1.36;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.055, 8, 4), MATS.steel);
  rim.rotation.x = Math.PI / 2;
  rim.rotation.z = Math.PI / 4;
  rim.position.y = 1.95;
  g.add(bin, binInner, rim);
  for (const [lx, lz] of [
    [0.55, 0.55],
    [-0.55, 0.55],
    [0.55, -0.55],
    [-0.55, -0.55],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.78, 0.13), MATS.steel);
    leg.position.set(lx, 0.39, lz);
    g.add(leg);
  }
  const fillMat = new THREE.MeshStandardMaterial({ color: 0xc8a06a, roughness: 0.95 });
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.64, 1, 4), fillMat);
  fill.rotation.y = Math.PI / 4;
  fill.position.y = 0.8;
  fill.scale.y = 0.02;
  g.add(fill);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.026, 8, 40), MATS.glow.clone());
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 2.24;
  g.add(ring);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.4, 0.1), MATS.steel);
  post.position.set(1.7, 1.2, 0);
  g.add(post);
  const gaugeMat = new THREE.MeshStandardMaterial({ color: 0xffb020, emissive: 0xff9500, emissiveIntensity: 1.3 });
  const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.0, 0.16), gaugeMat);
  gauge.position.set(1.7, 0.1, 0);
  gauge.scale.y = 0.02;
  gauge.geometry.translate(0, 0.5, 0);
  g.add(gauge);
  shadowify(g);
  scene.add(g);
  return {
    group: g,
    ring,
    setFill(frac) {
      const f = clamp(frac, 0, 1);
      fill.scale.y = 0.02 + f * 1.02;
      fill.position.y = 0.3 + (f * 1.02) / 2;
      gauge.scale.y = 0.02 + f * 0.96;
      ring.material.emissiveIntensity = 1.1 + Math.sin(performance.now() * 0.004) * 0.5;
    },
  };
}
const hopper = buildHopper();

// ---------------------------------------------------------------- machines
const machines = { exc: new Excavator(), loader: new Loader(), truck: new Truck() };
for (const k of Object.keys(machines)) {
  machines[k].group.visible = false;
  scene.add(machines[k].group);
}
machines.exc.floorY = 0.06;
machines.loader.floorY = 0.06;

// ---------------------------------------------------------------- camera
const cam = {
  theta: -0.72,
  phi: 0.5,
  radius: 16,
  focus: new THREE.Vector3(0, 0.8, 0),
  tTheta: -0.72,
  tPhi: 0.5,
  tRadius: 16,
  tFocus: new THREE.Vector3(0, 0.8, 0),
  preset: 'site',
};
const CAM_PRESETS = {
  site: { theta: -0.72, phi: 0.62, radius: 14.5 },
  close: { theta: -1.05, phi: 0.34, radius: 9 },
  top: { theta: 0.3, phi: 1.14, radius: 18 },
};
function applyPreset(name) {
  const p = CAM_PRESETS[name] || CAM_PRESETS.site;
  cam.preset = name;
  cam.tTheta = p.theta;
  cam.tPhi = p.phi;
  cam.tRadius = p.radius;
}
function focusOnActive(snap) {
  const m = machines[G.active];
  if (!m) return;
  cam.tFocus.set(m.x, 0.9, m.z);
  if (snap) cam.focus.copy(cam.tFocus);
}

const _cp = Math.cos,
  _sp = Math.sin;
function updateCamera(dt) {
  const k = 1 - Math.pow(0.0016, dt);
  cam.theta = lerp(cam.theta, cam.tTheta, k);
  cam.phi = lerp(cam.phi, cam.tPhi, k);
  cam.radius = lerp(cam.radius, cam.tRadius, k);
  cam.focus.lerp(cam.tFocus, k);
  const aspect = innerWidth / innerHeight;
  const fit = aspect < 1 ? Math.min(1.9, Math.pow(1 / aspect, 0.8)) : 1;
  const r = cam.radius * fit;
  const cp = _cp(cam.phi),
    sp = _sp(cam.phi);
  camera.position.set(
    cam.focus.x + r * cp * _sp(cam.theta),
    cam.focus.y + r * sp,
    cam.focus.z + r * cp * _cp(cam.theta)
  );
  camera.lookAt(cam.focus.x, cam.focus.y, cam.focus.z);
}

// ---------------------------------------------------------------- input
const L = { x: 0, y: 0 },
  R = { x: 0, y: 0 };
const keys = new Set();
addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

function bindStick(el, out) {
  const knob = el.querySelector('.knob');
  let id = null;
  const range = () => el.clientWidth * 0.42 || 50;
  const set = (e) => {
    const r = el.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    const RANGE = range();
    if (len > RANGE) {
      dx = (dx / len) * RANGE;
      dy = (dy / len) * RANGE;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    out.x = dx / RANGE;
    out.y = -dy / RANGE;
  };
  el.addEventListener('pointerdown', (e) => {
    if (id !== null) return;
    id = e.pointerId;
    el.setPointerCapture(id);
    el.classList.add('active');
    set(e);
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId === id) set(e);
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    out.x = 0;
    out.y = 0;
    knob.style.transform = '';
    el.classList.remove('active');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
}
bindStick(document.getElementById('stickL'), L);
bindStick(document.getElementById('stickR'), R);

// drag to orbit, two fingers to zoom
const canvas = world.renderer.domElement;
let orbitId = null,
  ox = 0,
  oy = 0;
const pinch = { active: false, dist: 0 };
const touches = new Map();
canvas.addEventListener('pointerdown', (e) => {
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 2) {
    const [a, b] = [...touches.values()];
    pinch.active = true;
    pinch.dist = Math.hypot(a.x - b.x, a.y - b.y);
    orbitId = null;
    return;
  }
  if (orbitId !== null) return;
  orbitId = e.pointerId;
  ox = e.clientX;
  oy = e.clientY;
  canvas.setPointerCapture(orbitId);
});
canvas.addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch.active && touches.size >= 2) {
    const [a, b] = [...touches.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    cam.tRadius = clamp(cam.tRadius * (pinch.dist / Math.max(1, d)), 6, 30);
    pinch.dist = d;
    return;
  }
  if (e.pointerId !== orbitId) return;
  const dx = e.clientX - ox,
    dy = e.clientY - oy;
  ox = e.clientX;
  oy = e.clientY;
  cam.tTheta -= dx * 0.006;
  cam.tPhi = clamp(cam.tPhi - dy * 0.005, 0.1, 1.42);
});
const orbitEnd = (e) => {
  touches.delete(e.pointerId);
  if (touches.size < 2) pinch.active = false;
  if (e.pointerId === orbitId) orbitId = null;
};
canvas.addEventListener('pointerup', orbitEnd);
canvas.addEventListener('pointercancel', orbitEnd);
canvas.addEventListener(
  'wheel',
  (e) => {
    cam.tRadius = clamp(cam.tRadius + e.deltaY * 0.012, 6, 30);
    e.preventDefault();
  },
  { passive: false }
);

function readKeys() {
  const kL = { x: 0, y: 0 },
    kR = { x: 0, y: 0 };
  if (keys.has('a') || keys.has('arrowleft')) kL.x -= 1;
  if (keys.has('d') || keys.has('arrowright')) kL.x += 1;
  if (keys.has('w') || keys.has('arrowup')) kL.y += 1;
  if (keys.has('s') || keys.has('arrowdown')) kL.y -= 1;
  if (keys.has('e')) kR.y += 1;
  if (keys.has('q')) kR.y -= 1;
  if (keys.has('x')) kR.x += 1;
  if (keys.has('z')) kR.x -= 1;
  return { kL, kR };
}

// ---------------------------------------------------------------- game state
const G = {
  mode: 'loading',
  spec: null,
  index: 0,
  free: false,
  active: 'exc',
  delivered: new Float32Array(MAT_COUNT),
  time: 0,
  running: false,
  won: false,
};
const _p1 = new THREE.Vector3(),
  _p2 = new THREE.Vector3(),
  _p3 = new THREE.Vector3();
const zeroCtl = { lx: 0, ly: 0, rx: 0, ry: 0 };

const el = {};
[
  'load',
  'home',
  'home-play',
  'home-levels',
  'home-free',
  'home-settings',
  'levels',
  'levels-grid',
  'levels-back',
  'hud',
  'goal-name',
  'goal-num',
  'goal-bar',
  'timer',
  'machines',
  'btn-view',
  'btn-pause',
  'toast',
  'stickL-lbl',
  'stickR-lbl',
  'pause',
  'pause-resume',
  'pause-restart',
  'pause-levels',
  'pause-sound',
  'win',
  'win-title',
  'win-stars',
  'win-time',
  'win-next',
  'win-replay',
  'win-levels',
  'settings',
  'set-sound',
  'set-quality',
  'set-reset',
  'set-back',
].forEach((id) => (el[id] = document.getElementById(id)));

function show(name) {
  const screens = { home: el.home, levels: el.levels, hud: el.hud, pause: el.pause, win: el.win, settings: el.settings };
  for (const [k, node] of Object.entries(screens)) {
    if (!node) continue;
    node.classList.toggle('on', k === name);
  }
}
function hideOverlays() {
  el.pause.classList.remove('on');
  el.win.classList.remove('on');
  el.settings.classList.remove('on');
}

// ---------------------------------------------------------------- ads bridge
function adBanner(on) {
  try {
    if (window.NativeAds && window.NativeAds.showBanner) window.NativeAds.showBanner(on ? 1 : 0);
  } catch (e) {
    /* no native host */
  }
}
window.__setAdHeight = (px) => {
  document.documentElement.style.setProperty('--ad-h', `${px}px`);
};

// ---------------------------------------------------------------- level flow
function startLevel(index, free) {
  const spec = free ? FREE : LEVELS[clamp(index, 0, LEVELS.length - 1)];
  G.spec = spec;
  G.index = free ? -1 : clamp(index, 0, LEVELS.length - 1);
  G.free = !!free;
  G.delivered.fill(0);
  G.time = 0;
  G.won = false;
  G.running = true;
  G.mode = 'play';

  field.reset(spec.field);
  G.padStart = spec.goal && spec.goal.type === 'clear' ? field.regionVolume(spec.goal.rect.x0, spec.goal.rect.z0, spec.goal.rect.x1, spec.goal.rect.z1) : 0;
  hopper.group.position.set(spec.hopper.x, 0, spec.hopper.z);
  hopper.group.visible = true;
  hopper.setFill(0);

  for (const kind of ['exc', 'loader', 'truck']) {
    const m = machines[kind];
    const cfg = spec[kind];
    const used = !!(cfg && spec.machines.includes(kind));
    m.group.visible = used;
    m.clearLoad();
    if (cfg) m.place(cfg.x, cfg.z, cfg.yaw);
    if (kind === 'exc') {
      m.swing = 0;
      m.boomA = 0.8;
      m.armA = -2.05;
      m.curlA = -0.2;
      m.update(0, zeroCtl);
      m.setLoadVisual(0);
    } else if (kind === 'loader') {
      m.lift = 0;
      m.curl = 0.2;
      m.update(0, zeroCtl);
      m.setLoadVisual(0);
    } else {
      m.tip = 0;
      m.update(0, zeroCtl);
      m.setLoadVisual(0);
    }
  }
  G.active = spec.machines[0];
  buildMachineChips();
  focusOnActive(true);
  applyPreset('site');
  hideOverlays();
  show('hud');
  document.body.classList.add('playing');
  if (spec.hint) toast(spec.hint, 6);
  audio.init();
  hudRefresh(true);
  diag.mode = 'play';
  diag.level = spec.id;
  adBanner(true);
}

function goHome() {
  G.mode = 'home';
  G.running = false;
  diag.mode = 'home';
  hideOverlays();
  show('home');
  document.body.classList.remove('playing');
  if (!G.spec) {
    // show the free site behind the title screen
    G.spec = FREE;
    field.reset(FREE.field);
    hopper.group.position.set(FREE.hopper.x, 0, FREE.hopper.z);
    for (const kind of ['exc', 'loader', 'truck']) {
      const m = machines[kind];
      const cfg = FREE[kind];
      m.group.visible = true;
      m.place(cfg.x, cfg.z, cfg.yaw);
    }
  }
  cam.tFocus.set(0, 0.6, -0.4);
  cam.tTheta = -0.72;
  cam.tPhi = 0.58;
  cam.tRadius = 26;
  el.home.classList.toggle('has-progress', save.unlocked > 1);
  el['home-play'].textContent = save.unlocked > 1 ? `CONTINUE · LVL ${Math.min(save.unlocked, LEVELS.length)}` : 'PLAY';
  adBanner(true);
}

function buildLevelGrid() {
  el['levels-grid'].innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const unlocked = lv.id <= save.unlocked;
    const stars = save.stars[lv.id] || 0;
    const b = document.createElement('button');
    b.className = 'lv' + (unlocked ? '' : ' locked');
    b.innerHTML = `<b>${lv.id}</b><span>${unlocked ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '🔒'}</span>`;
    b.addEventListener('click', () => {
      if (!unlocked) return;
      audio.init();
      audio.click();
      startLevel(i, false);
    });
    el['levels-grid'].appendChild(b);
  });
}

function buildMachineChips() {
  const kinds = G.spec ? G.spec.machines : [];
  el.machines.innerHTML = '';
  el.machines.classList.toggle('on', kinds.length > 1);
  for (const k of kinds) {
    const b = document.createElement('button');
    b.className = 'chip' + (k === G.active ? ' sel' : '');
    b.textContent = machines[k].label;
    b.dataset.kind = k;
    b.addEventListener('click', () => {
      if (G.mode !== 'play' && G.mode !== 'paused') return;
      audio.click();
      setActive(k);
    });
    el.machines.appendChild(b);
  }
}

function setActive(kind) {
  if (!machines[kind] || !machines[kind].group.visible) return;
  G.active = kind;
  for (const chip of el.machines.children) chip.classList.toggle('sel', chip.dataset.kind === kind);
  for (const k of Object.keys(machines)) machines[k].setActive(k === kind);
  focusOnActive(false);
  const labels = {
    exc: ['SWING / BOOM', 'ARM / BUCKET'],
    loader: ['STEER / DRIVE', 'LIFT / CURL'],
    truck: ['STEER / DRIVE', 'BED TIP'],
  };
  el['stickL-lbl'].textContent = labels[kind][0];
  el['stickR-lbl'].textContent = labels[kind][1];
  diag.active = kind;
}

function controlsFor(kind) {
  if (kind === 'exc') return { lx: L.x, ly: L.y, rx: R.x, ry: R.y };
  if (kind === 'loader') return { lx: L.x, ly: L.y, rx: R.x, ry: R.y };
  return { lx: L.x, ly: L.y, rx: 0, ry: R.y };
}

// ---------------------------------------------------------------- material moving
function drain(m, volume) {
  const out = new Float32Array(MAT_COUNT);
  const total = m.loadTotal();
  if (total <= 1e-6) return out;
  const take = Math.min(volume, total);
  const k = take / total;
  for (let i = 0; i < MAT_COUNT; i++) {
    out[i] = m.load[i] * k;
    m.load[i] -= out[i];
  }
  return out;
}

function deposit(src, point, volume, fromTruck) {
  const got = drain(src, volume);
  let total = 0;
  for (let i = 0; i < MAT_COUNT; i++) total += got[i];
  if (total <= 1e-6) return;

  const hx = hopper.group.position.x,
    hz = hopper.group.position.z;
  let px = point.x,
    pz = point.z;
  if (fromTruck) {
    machines.truck.bedPoint(_p3);
    px = _p3.x;
    pz = _p3.z;
  }
  const dH = Math.hypot(px - hx, pz - hz);
  const overHopper = dH < (fromTruck ? 2.7 : 1.25) && point.y > (fromTruck ? 0.15 : 0.75);

  if (overHopper) {
    for (let i = 0; i < MAT_COUNT; i++) {
      hopper.fillVolume = (hopper.fillVolume || 0) + got[i];
      G.delivered[i] += got[i];
    }
    audio.thud(0.45);
    dust.emit(point.x, point.y, point.z, 1, 0.3, 0.2);
    return;
  }

  // into the truck bed when one is parked under the pour
  const truck = machines.truck;
  if (!fromTruck && truck.group.visible) {
    truck.bedPoint(_p3);
    const dB = Math.hypot(point.x - _p3.x, point.z - _p3.z);
    if (dB < 1.3 && point.y > _p3.y - 0.6) {
      const room = truck.capacity - truck.loadTotal();
      const place = Math.min(total, room);
      if (place > 0) {
        const k = place / total;
        for (let i = 0; i < MAT_COUNT; i++) {
          truck.load[i] += got[i] * k;
          got[i] -= got[i] * k;
        }
        total -= place;
        audio.thud(0.5);
      }
      if (total <= 1e-6) return;
    }
  }

  // otherwise it goes back on the ground
  let dominant = 0,
    best = 0;
  for (let i = 0; i < MAT_COUNT; i++)
    if (got[i] > best) {
      best = got[i];
      dominant = i;
    }
  if (best <= 0) return;
  if (field.inside(point.x, point.z)) {
    field.add(point.x, point.z, 0.45, best, dominant);
    dust.emit(point.x, Math.max(0.2, point.y), point.z, 1, 0.35, 0.3);
  }
}

function interact(dt) {
  const exc = machines.exc;
  if (exc.group.visible) {
    const cn = exc.curlNorm();
    if (cn > 0.35) {
      const budget = Math.min(exc.capacity - exc.loadTotal(), 3.4 * dt);
      if (budget > 0.0001) {
        exc.scoopPoint(_p1);
        exc.tipPoint(_p2);
        const px = (_p1.x + _p2.x) * 0.5,
          pz = (_p1.z + _p2.z) * 0.5;
        const floorY = Math.max(0.03, Math.min(_p1.y, _p2.y) + 0.03);
        if (field.inside(px, pz)) {
          const got = field.dig(px, pz, 0.72, floorY, budget, exc.load);
          if (got > 0.0004) {
            if (Math.random() < 0.5) dust.emit(px, floorY + 0.05, pz, 1, 0.45, 0.5);
            if (Math.random() < 0.08) audio.crunch(MATERIALS[field.materialAt(px, pz)].sfx, 0.8);
          }
        }
      }
    }
    if (cn < 0.25 && exc.loadTotal() > 0.001) {
      exc.tipPoint(_p2);
      deposit(exc, _p2, Math.min(exc.loadTotal(), 1.5 * dt), false);
      if (Math.random() < 0.1) audio.crunch('soft', 0.5);
    }
    exc.setLoadVisual(exc.loadFill());
  }

  const loader = machines.loader;
  if (loader.group.visible) {
    if (loader.canScoop() && loader.isScooping() && loader.loadTotal() < loader.capacity) {
      const budget = Math.min(loader.capacity - loader.loadTotal(), 3.6 * dt);
      if (budget > 0.0001) {
        loader.scoopPoint(_p1);
        const floorY = Math.max(0.03, _p1.y + 0.04);
        if (field.inside(_p1.x, _p1.z)) {
          const got = field.dig(_p1.x, _p1.z, 0.82, floorY, budget, loader.load);
          if (got > 0.0004) {
            if (Math.random() < 0.5) dust.emit(_p1.x, floorY + 0.05, _p1.z, 1, 0.5, 0.5);
            if (Math.random() < 0.08) audio.crunch(MATERIALS[field.materialAt(_p1.x, _p1.z)].sfx, 0.8);
          }
        }
      }
    }
    if (loader.isDumping() && loader.loadTotal() > 0.001) {
      loader.tipPoint(_p2);
      deposit(loader, _p2, Math.min(loader.loadTotal(), 2.4 * dt), false);
    }
    loader.setLoadVisual(loader.loadFill());
  }

  const truck = machines.truck;
  if (truck.group.visible) {
    if (truck.isTipping() && truck.loadTotal() > 0.001) {
      truck.tipPoint(_p2);
      deposit(truck, _p2, Math.min(truck.loadTotal(), 3.2 * dt), true);
    }
    truck.setLoadVisual(truck.loadFill());
  }
}

// ---------------------------------------------------------------- goals
function goalProgress() {
  const goal = G.spec && G.spec.goal;
  if (!goal) return 0;
  if (goal.type === 'hopper') {
    if (goal.need) {
      let p = 1;
      for (const n of goal.need) p = Math.min(p, G.delivered[n.mat] / n.amount);
      return clamp(p, 0, 1);
    }
    let total = 0;
    for (let i = 0; i < MAT_COUNT; i++) total += G.delivered[i];
    return clamp(total / goal.amount, 0, 1);
  }
  if (goal.type === 'clear') {
    const r = goal.rect;
    const moved = (G.padStart || 0) - field.regionVolume(r.x0, r.z0, r.x1, r.z1);
    return clamp(moved / goal.amount, 0, 1);
  }
  return 0;
}
function goalTarget() {
  const goal = G.spec && G.spec.goal;
  if (!goal) return 1;
  return 1;
}

function starsFor(time) {
  const s = G.spec.stars || [0, 0, 0];
  if (time <= s[0]) return 3;
  if (time <= s[1]) return 2;
  return 1;
}

function winLevel() {
  if (G.won) return;
  G.won = true;
  G.running = false;
  G.mode = 'win';
  diag.mode = 'win';
  const stars = G.free ? 0 : starsFor(G.time);
  if (!G.free) {
    const id = G.spec.id;
    save.stars[id] = Math.max(save.stars[id] || 0, stars);
    const best = save.best[id];
    if (!best || G.time < best) save.best[id] = +G.time.toFixed(1);
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, id + 1));
    persist();
    buildLevelGrid();
  }
  audio.win();
  el['win-title'].textContent = G.free ? 'NICE WORK' : 'LEVEL COMPLETE';
  el['win-stars'].textContent = G.free ? '' : '★'.repeat(stars) + '☆'.repeat(3 - stars);
  el['win-time'].textContent = `${fmtTime(G.time)} · ${G.deliveredTotal().toFixed(1)} m³ delivered`;
  el['win-next'].style.display = !G.free && G.index + 1 < LEVELS.length ? '' : 'none';
  show('win');
  adBanner(true);
}
G.deliveredTotal = () => {
  let t = 0;
  for (let i = 0; i < MAT_COUNT; i++) t += G.delivered[i];
  return t;
};

function fmtTime(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- HUD
let hudTick = 0;
function hudRefresh(force) {
  if (!force && ++hudTick % 5) return;
  const goal = G.spec && G.spec.goal;
  const p = goalProgress();
  diag.progress = +p.toFixed(3);
  diag.delivered = +G.deliveredTotal().toFixed(2);
  if (!goal) {
    el['goal-name'].textContent = 'FREE SITE';
    el['goal-num'].textContent = `${G.deliveredTotal().toFixed(1)} m³`;
  } else if (goal.type === 'hopper') {
    if (goal.need) {
      el['goal-name'].textContent = 'HOPPER · MIXED LOAD';
      el['goal-num'].textContent = goal.need.map((n) => `${MATERIALS[n.mat].name.slice(0, 3).toUpperCase()} ${G.delivered[n.mat].toFixed(1)}/${n.amount}`).join(' · ');
    } else {
      el['goal-name'].textContent = `LVL ${G.spec.id} · FILL THE HOPPER`;
      el['goal-num'].textContent = `${G.deliveredTotal().toFixed(1)} / ${goal.amount.toFixed(1)} m³`;
    }
  } else {
    el['goal-name'].textContent = `LVL ${G.spec.id} · CLEAR THE PAD`;
    el['goal-num'].textContent = `${(p * goal.amount).toFixed(1)} / ${goal.amount.toFixed(1)} m³ off`;
  }
  el['goal-bar'].style.width = `${clamp(p / goalTarget(), 0, 1) * 100}%`;
  el['timer'].textContent = G.free ? 'FREE' : fmtTime(G.time);
  hopper.setFill(goal && goal.type === 'hopper' ? clamp(G.deliveredTotal() / Math.max(1, goal.amount), 0, 1) : clamp(G.deliveredTotal() / 8, 0, 1));
}

let toastT = 0;
function toast(text, seconds = 4) {
  el.toast.textContent = text;
  el.toast.classList.add('on');
  toastT = seconds;
}

// ---------------------------------------------------------------- loop
let lastT = performance.now();
let homeOrbit = 0;

function tick(dt) {
  if (G.mode === 'play') {
    G.time += dt;
    const { kL, kR } = readKeys();
    const ctl = controlsFor(G.active);
    ctl.lx = clamp(ctl.lx + kL.x, -1, 1);
    ctl.ly = clamp(ctl.ly + kL.y, -1, 1);
    ctl.rx = clamp(ctl.rx + kR.x, -1, 1);
    ctl.ry = clamp(ctl.ry + kR.y, -1, 1);

    const m = machines[G.active];
    let activity = 0;
    if (m) activity = m.update(dt, ctl);
    // idle machines still settle (bed stays tipped, bucket stays open)
    for (const k of Object.keys(machines)) {
      if (k !== G.active && machines[k].group.visible) machines[k].update(dt, zeroCtl);
    }
    interact(dt);
    audio.setEngine(clamp(activity, 0, 1), m ? m.kind : 'exc');
    audio.hyd(m && m.kind === 'exc' ? clamp(activity, 0, 1) : 0);

    const p = goalProgress();
    if (p >= goalTarget()) winLevel();
    hudRefresh(false);
  } else {
    audio.setEngine(0, 'exc');
    audio.hyd(0);
    if (G.mode === 'home') {
      homeOrbit += dt * 0.06;
      cam.tTheta = -0.72 + Math.sin(homeOrbit) * 0.35;
    }
  }

  field.relax(2);
  field.updateGeometry();
  dust.update(dt);
  updateCamera(dt);
  if (G.mode === 'play') focusOnActive(false);

  if (toastT > 0) {
    toastT -= dt;
    if (toastT <= 0) el.toast.classList.remove('on');
  }
}

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.05);
  lastT = now;
  tick(dt);
  world.render(dt);
  diag.frames++;
  if (!diag.ready) {
    diag.ready = true;
    el.load.classList.add('gone');
    setTimeout(() => el.load.classList.remove('on'), 400);
  }
}

// ---------------------------------------------------------------- UI wiring
function firstGesture() {
  audio.init();
}
addEventListener('pointerdown', firstGesture, { once: true });
addEventListener('keydown', firstGesture, { once: true });

el['home-play'].addEventListener('click', () => {
  audio.click();
  startLevel(Math.min(save.unlocked, LEVELS.length) - 1, false);
});
el['home-free'].addEventListener('click', () => {
  audio.click();
  startLevel(0, true);
});
el['home-levels'].addEventListener('click', () => {
  audio.click();
  buildLevelGrid();
  G.mode = 'levels';
  show('levels');
});
el['levels-back'].addEventListener('click', () => {
  audio.click();
  goHome();
});
el['home-settings'].addEventListener('click', () => {
  audio.click();
  syncSettings();
  el.settings.classList.add('on');
  G.mode = 'settings';
});
el['set-back'].addEventListener('click', () => {
  audio.click();
  el.settings.classList.remove('on');
  G.mode = 'home';
  persist();
});
el['set-sound'].addEventListener('click', () => {
  save.sound = !save.sound;
  audio.init();
  audio.setEnabled(save.sound);
  syncSettings();
  persist();
});
el['set-quality'].addEventListener('click', () => {
  save.quality = save.quality === 'high' ? 'low' : 'high';
  world.setQuality(save.quality);
  syncSettings();
  persist();
});
el['set-reset'].addEventListener('click', () => {
  save = defaultSave();
  persist();
  buildLevelGrid();
  syncSettings();
  toast('Progress reset', 2.5);
});
function syncSettings() {
  el['set-sound'].textContent = `SOUND: ${save.sound ? 'ON' : 'OFF'}`;
  el['set-quality'].textContent = `QUALITY: ${save.quality === 'high' ? 'HIGH' : 'FAST'}`;
}

el['btn-pause'].addEventListener('click', () => {
  if (G.mode !== 'play') return;
  audio.click();
  G.mode = 'paused';
  G.running = false;
  diag.mode = 'paused';
  el['pause-sound'].textContent = `SOUND: ${save.sound ? 'ON' : 'OFF'}`;
  el.pause.classList.add('on');
});
el['pause-resume'].addEventListener('click', () => {
  audio.click();
  el.pause.classList.remove('on');
  G.mode = 'play';
  G.running = true;
  diag.mode = 'play';
});
el['pause-restart'].addEventListener('click', () => {
  audio.click();
  startLevel(G.index, G.free);
});
el['pause-levels'].addEventListener('click', () => {
  audio.click();
  el.pause.classList.remove('on');
  buildLevelGrid();
  G.mode = 'levels';
  show('levels');
});
el['pause-sound'].addEventListener('click', () => {
  save.sound = !save.sound;
  audio.setEnabled(save.sound);
  el['pause-sound'].textContent = `SOUND: ${save.sound ? 'ON' : 'OFF'}`;
  persist();
});
el['win-next'].addEventListener('click', () => {
  audio.click();
  startLevel(Math.min(G.index + 1, LEVELS.length - 1), false);
});
el['win-replay'].addEventListener('click', () => {
  audio.click();
  startLevel(G.index, G.free);
});
el['win-levels'].addEventListener('click', () => {
  audio.click();
  buildLevelGrid();
  G.mode = 'levels';
  show('levels');
});
el['btn-view'].addEventListener('click', () => {
  audio.click();
  const order = ['site', 'close', 'top'];
  const next = order[(order.indexOf(cam.preset) + 1) % order.length];
  applyPreset(next);
  el['btn-view'].textContent = next === 'site' ? 'VIEW' : next === 'close' ? 'CLOSE' : 'TOP';
});

addEventListener('resize', () => world.resize());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.mode === 'play') {
    G.mode = 'paused';
    G.running = false;
    diag.mode = 'paused';
    el.pause.classList.add('on');
  }
});

// ---------------------------------------------------------------- boot
buildLevelGrid();
syncSettings();
goHome();
adBanner(true);
hudRefresh(true);
frame();

// ---------------------------------------------------------------- headless test api
window.__api = {
  startLevel(i, free) {
    startLevel(i, !!free);
    return this.state();
  },
  home() {
    goHome();
  },
  setInput(lx, ly, rx, ry) {
    L.x = clamp(lx, -1, 1);
    L.y = clamp(ly, -1, 1);
    R.x = clamp(rx, -1, 1);
    R.y = clamp(ry, -1, 1);
  },
  step(seconds) {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) tick(1 / 60);
    hudRefresh(true);
    return this.state();
  },
  machine(kind) {
    setActive(kind);
    return G.active;
  },
  cam(name) {
    applyPreset(name);
  },
  pause(on) {
    if (on && G.mode === 'play') {
      G.mode = 'paused';
      el.pause.classList.add('on');
    } else if (!on) {
      G.mode = 'play';
      el.pause.classList.remove('on');
    }
  },
  state() {
    const m = machines[G.active];
    return {
      mode: G.mode,
      level: G.spec ? G.spec.id : 0,
      free: G.free,
      active: G.active,
      time: +G.time.toFixed(2),
      progress: +goalProgress().toFixed(3),
      delivered: [...G.delivered].map((v) => +v.toFixed(2)),
      hopper: +G.deliveredTotal().toFixed(2),
      machines: Object.fromEntries(
        Object.entries(machines).map(([k, v]) => [
          k,
          {
            visible: v.group.visible,
            x: +v.x.toFixed(2),
            z: +v.z.toFixed(2),
            yaw: +v.yaw.toFixed(2),
            load: +v.loadTotal().toFixed(2),
          },
        ])
      ),
      fieldVolume: +field.volume().toFixed(1),
      errors: diag.errors.slice(0, 6),
      frames: diag.frames,
    };
  },
  probe(x, z) {
    return { h: +field.heightAt(x, z).toFixed(3), mat: field.materialAt(x, z), inside: field.inside(x, z) };
  },
  exc() {
    const e = machines.exc;
    return {
      swing: +e.swing.toFixed(2),
      boom: +e.boomA.toFixed(2),
      arm: +e.armA.toFixed(2),
      curl: +e.curlA.toFixed(2),
      curlNorm: +e.curlNorm().toFixed(2),
      load: +e.loadTotal().toFixed(2),
    };
  },
  points() {
    const out = {};
    for (const [k, m] of Object.entries(machines)) {
      if (!m.group.visible) continue;
      const a = new THREE.Vector3(),
        b = new THREE.Vector3();
      m.tipPoint(a);
      if (m.scoopPoint) m.scoopPoint(b);
      else b.copy(a);
      out[k] = {
        tip: [+a.x.toFixed(2), +a.y.toFixed(2), +a.z.toFixed(2)],
        scoop: [+b.x.toFixed(2), +b.y.toFixed(2), +b.z.toFixed(2)],
      };
      if (k === 'truck') {
        const c = new THREE.Vector3();
        m.bedPoint(c);
        out[k].bed = [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)];
      }
    }
    return out;
  },
};
