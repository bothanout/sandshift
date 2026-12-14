/* Sandshift 3D — a dig site sandbox.
   Three.js, no external assets: every texture is drawn on a canvas at load. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const P = new URLSearchParams(location.search);
const SHOW_UI = P.get('ui') !== '0';
const AUTO = P.get('auto') === '1';
const START_CAM = P.get('cam') || 'site';
if (!SHOW_UI) document.body.classList.add('noui');

const diag = { errors: [], frames: 0, ready: false, load: 0, moved: 0, hopper: 0, level: 1, dig: 0 };
window.__diag = diag;
addEventListener('error', (e) => diag.errors.push(String(e.message || e)));
addEventListener('unhandledrejection', (e) => diag.errors.push('promise: ' + String(e.reason)));

// ---------------------------------------------------------------- world constants
const SAND = { nx: 80, nz: 56, cell: 0.15, x0: -6, z0: -9 };
const REPOSE = Math.tan((34 * Math.PI) / 180);       // sand angle of repose
const CAPACITY = 1.6;                                 // m³ the bucket holds
const MACHINE_Z = 1.8;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfd9e2, 90, 240);

const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 500);

// image based lighting: a bright room probe gives the paint and steel something to reflect
const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.32;

// ---------------------------------------------------------------- sky
const sunDir = new THREE.Vector3(0.42, 0.62, 0.66).normalize();
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(240, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x2456a0) },
      uHorizon: { value: new THREE.Color(0xcfd9e2) },
      uSun: { value: sunDir.clone() },
    },
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = normalize((modelMatrix * vec4(position,1.0)).xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSun;
      void main(){
        float h = clamp(vDir.y * 1.15 + 0.06, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.72));
        float d = max(dot(vDir, normalize(uSun)), 0.0);
        col += vec3(1.0, 0.82, 0.55) * pow(d, 90.0) * 1.6;
        col += vec3(1.0, 0.72, 0.42) * pow(d, 8.0) * 0.10;
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
);
scene.add(sky);
scene.background = new THREE.Color(0xcfd9e2);

// ---------------------------------------------------------------- lights
const sun = new THREE.DirectionalLight(0xfff2da, 2.7);
sun.position.copy(sunDir).multiplyScalar(30);
sun.target.position.set(0, 0, -2);
scene.add(sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 6;
sun.shadow.camera.far = 62;
sun.shadow.camera.left = -16;
sun.shadow.camera.right = 16;
sun.shadow.camera.top = 16;
sun.shadow.camera.bottom = -16;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.028;
sun.shadow.radius = 1.6;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun);
scene.add(new THREE.HemisphereLight(0x9dc0ee, 0x54452f, 0.35));
const bounce = new THREE.DirectionalLight(0xffd0a0, 0.3);
bounce.position.set(-14, 6, -12);
scene.add(bounce);

// ---------------------------------------------------------------- canvas textures
function sandTextures() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#d3a871';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 520; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 4 + Math.random() * 22;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const warm = Math.random() < 0.5;
    grd.addColorStop(0, warm ? 'rgba(196,150,96,0.17)' : 'rgba(226,203,166,0.17)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
  }
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 34;
    d[i] += n; d[i + 1] += n * 0.92; d[i + 2] += n * 0.8;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,244,222,0.55)' : 'rgba(120,90,58,0.5)';
    g.fillRect(x, y, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
  }
  const albedo = new THREE.CanvasTexture(c);
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 8;

  // height field -> normal map for the grain
  const hc = document.createElement('canvas');
  hc.width = hc.height = S;
  const hg = hc.getContext('2d');
  hg.fillStyle = '#808080';
  hg.fillRect(0, 0, S, S);
  const hid = hg.getImageData(0, 0, S, S);
  for (let i = 0; i < hid.data.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * 150;
    hid.data[i] = hid.data[i + 1] = hid.data[i + 2] = v;
  }
  hg.putImageData(hid, 0, 0);
  const src = hg.getImageData(0, 0, S, S).data;
  const nc = document.createElement('canvas');
  nc.width = nc.height = S;
  const ng = nc.getContext('2d');
  const nimg = ng.createImageData(S, S);
  const at = (x, y) => src[((y & (S - 1)) * S + (x & (S - 1))) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = at(x + 1, y) - at(x - 1, y);
      const dy = at(x, y + 1) - at(x, y - 1);
      const nx = -dx * 2.2, ny = -dy * 2.2, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const o = (y * S + x) * 4;
      nimg.data[o] = (nx / len * 0.5 + 0.5) * 255;
      nimg.data[o + 1] = (ny / len * 0.5 + 0.5) * 255;
      nimg.data[o + 2] = (nz / len * 0.5 + 0.5) * 255;
      nimg.data[o + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0);
  const normal = new THREE.CanvasTexture(nc);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = 8;
  return { albedo, normal };
}

function groundTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#3f3d37';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const v = 40 + Math.random() * 60;
    g.fillStyle = `rgba(${v},${v - 2},${v - 6},${0.25 + Math.random() * 0.4})`;
    g.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(28,26,24,${0.12 + Math.random() * 0.2})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    const x = Math.random() * S, y = Math.random() * S;
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 90, y + (Math.random() - 0.5) * 90);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(60, 60);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function dotTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

// rounded box built by extruding a rounded rectangle, so edges catch the light
function roundedBox(w, h, d, r = 0.06, seg = 3) {
  const rr = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  const sw = w - rr * 2, sh = h - rr * 2;
  const s = new THREE.Shape();
  const x = -sw / 2, y = -sh / 2;
  s.moveTo(x + rr * 0.4, y);
  s.lineTo(x + sw - rr * 0.4, y);
  s.quadraticCurveTo(x + sw, y, x + sw, y + rr * 0.4);
  s.lineTo(x + sw, y + sh - rr * 0.4);
  s.quadraticCurveTo(x + sw, y + sh, x + sw - rr * 0.4, y + sh);
  s.lineTo(x + rr * 0.4, y + sh);
  s.quadraticCurveTo(x, y + sh, x, y + sh - rr * 0.4);
  s.lineTo(x, y + rr * 0.4);
  s.quadraticCurveTo(x, y, x + rr * 0.4, y);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.01, d - rr * 2), bevelEnabled: true, bevelThickness: rr,
    bevelSize: rr, bevelSegments: seg, curveSegments: seg + 1,
  });
  geo.translate(0, 0, -(d - rr * 2) / 2);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------- sand height field
const sandTex = sandTextures();
sandTex.albedo.repeat.set(15, 10.5);
sandTex.normal.repeat.set(15, 10.5);

class SandField {
  constructor() {
    this.nx = SAND.nx; this.nz = SAND.nz; this.cell = SAND.cell;
    this.vx = this.nx + 1; this.vz = this.nz + 1;
    this.ox = SAND.x0; this.oz = SAND.z0;
    this.maxDiff = REPOSE * this.cell;
    this.h = new Float32Array(this.vx * this.vz);
    this.w = SAND.nx * SAND.cell;
    this.d = SAND.nz * SAND.cell;
    this.build();
    this.initTerrain();
  }
  idx(i, j) { return j * this.vx + i; }
  wx(i) { return this.ox + i * this.cell; }
  wz(j) { return this.oz + j * this.cell; }

  build() {
    const { vx, vz } = this;
    const pos = new Float32Array(vx * vz * 3);
    const nor = new Float32Array(vx * vz * 3);
    const uv = new Float32Array(vx * vz * 2);
    let p = 0, u = 0;
    for (let j = 0; j < vz; j++) {
      for (let i = 0; i < vx; i++) {
        pos[p] = this.wx(i); pos[p + 1] = 0; pos[p + 2] = this.wz(j);
        nor[p] = 0; nor[p + 1] = 1; nor[p + 2] = 0;
        p += 3;
        uv[u++] = i / (vx - 1);
        uv[u++] = j / (vz - 1);
      }
    }
    const index = new Uint32Array(this.nx * this.nz * 6);
    let k = 0;
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const a = j * vx + i, b = a + 1, c = a + vx, dd = c + 1;
        index[k++] = a; index[k++] = c; index[k++] = b;
        index[k++] = b; index[k++] = c; index[k++] = dd;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 30);
    this.geo = geo;
    this.mat = new THREE.MeshStandardMaterial({
      map: sandTex.albedo, normalMap: sandTex.normal, normalScale: new THREE.Vector2(0.85, 0.85),
      color: 0xffffff, roughness: 0.96, metalness: 0.0,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.position.y = 0.0;
    scene.add(this.mesh);
    this.updateGeometry();
  }

  initTerrain() {
    for (let j = 0; j < this.vz; j++) {
      for (let i = 0; i < this.vx; i++) {
        const x = this.wx(i), z = this.wz(j);
        let h = 0.3;
        const dPile = Math.hypot(x - 0.2, z + 5.6);
        h += 2.6 * smoothstep(3.2, 0.6, dPile);
        const dPit = Math.hypot(x + 3.7, z + 2.5);
        h -= 1.55 * smoothstep(2.5, 0.2, dPit);
        h += 0.06 * Math.sin(x * 1.7) * Math.cos(z * 1.3);
        // taper the edges so the sand sits inside its curb
        const ex = Math.min(x - this.ox, this.ox + this.w - x);
        const ez = Math.min(z - this.oz, this.oz + this.d - z);
        h *= smoothstep(0.0, 0.55, Math.min(ex, ez));
        this.h[this.idx(i, j)] = Math.max(0.02, h);
      }
    }
    for (let it = 0; it < 160; it++) this.relax(1);
    this.updateGeometry();
  }

  heightAt(x, z) {
    const fx = (x - this.ox) / this.cell, fz = (z - this.oz) / this.cell;
    const i = clamp(Math.floor(fx), 0, this.nx - 1), j = clamp(Math.floor(fz), 0, this.nz - 1);
    const tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1);
    const h00 = this.h[this.idx(i, j)], h10 = this.h[this.idx(i + 1, j)];
    const h01 = this.h[this.idx(i, j + 1)], h11 = this.h[this.idx(i + 1, j + 1)];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  // cut a round bite out of the surface down to floorY; returns the volume removed
  dig(x, z, radius, floorY, budget) {
    const { cell, nx, nz } = this;
    const i0 = clamp(Math.floor((x - radius - this.ox) / cell), 0, nx);
    const i1 = clamp(Math.ceil((x + radius - this.ox) / cell), 0, nx);
    const j0 = clamp(Math.floor((z - radius - this.oz) / cell), 0, nz);
    const j1 = clamp(Math.ceil((z + radius - this.oz) / cell), 0, nz);
    let removed = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = this.wx(i) - x, dz = this.wz(j) - z;
        const r = Math.hypot(dx, dz);
        if (r > radius) continue;
        const k = this.idx(i, j);
        const h = this.h[k];
        if (h <= floorY + 0.005) continue;
        const bite = (h - floorY) * (1 - 0.55 * (r / radius) ** 2);
        let vol = bite * cell * cell;
        if (removed + vol > budget) {
          const cut = (budget - removed) / (cell * cell);
          if (cut <= 0) return removed;
          this.h[k] = h - cut;
          removed = budget;
          return removed;
        }
        this.h[k] = h - bite;
        removed += vol;
      }
    }
    return removed;
  }

  // pour material onto the surface; returns the volume actually placed
  add(x, z, radius, volume) {
    const { cell, nx, nz } = this;
    const i0 = clamp(Math.floor((x - radius - this.ox) / cell), 0, nx);
    const i1 = clamp(Math.ceil((x + radius - this.ox) / cell), 0, nx);
    const j0 = clamp(Math.floor((z - radius - this.oz) / cell), 0, nz);
    const j1 = clamp(Math.ceil((z + radius - this.oz) / cell), 0, nz);
    const cells = [];
    let wsum = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = this.wx(i) - x, dz = this.wz(j) - z;
        const r = Math.hypot(dx, dz);
        if (r > radius) continue;
        const w = 1 - (r / radius) ** 2;
        if (w <= 0) continue;
        cells.push(this.idx(i, j), w);
        wsum += w;
      }
    }
    if (!wsum) return 0;
    const per = volume / (cell * cell) / wsum;
    for (let n = 0; n < cells.length; n += 2) {
      const k = cells[n];
      this.h[k] = Math.min(6, this.h[k] + per * cells[n + 1]);
    }
    return volume;
  }

  relax(iters) {
    const { vx, vz, h, maxDiff } = this;
    const rate = 0.42;
    for (let it = 0; it < iters; it++) {
      for (let j = 1; j < vz - 1; j++) {
        for (let i = 1; i < vx - 1; i++) {
          const k = j * vx + i;
          let hh = h[k];
          for (let n = 0; n < 4; n++) {
            const kn = n === 0 ? k + 1 : n === 1 ? k - 1 : n === 2 ? k + vx : k - vx;
            const diff = hh - h[kn];
            if (diff > maxDiff) {
              const move = (diff - maxDiff) * rate;
              hh -= move;
              h[kn] += move;
            }
          }
          h[k] = hh;
        }
      }
    }
  }

  updateGeometry() {
    const pos = this.geo.attributes.position.array;
    const nor = this.geo.attributes.normal.array;
    const { vx, vz, h, cell } = this;
    let p = 0;
    for (let j = 0; j < vz; j++) {
      for (let i = 0; i < vx; i++) {
        const k = j * vx + i;
        pos[p + 1] = h[k];
        const hl = h[i > 0 ? k - 1 : k], hr = h[i < vx - 1 ? k + 1 : k];
        const hu = h[j > 0 ? k - vx : k], hd = h[j < vz - 1 ? k + vx : k];
        let nxv = (hl - hr) / (2 * cell);
        let nzv = (hu - hd) / (2 * cell);
        const len = Math.hypot(nxv, 1, nzv);
        nor[p] = nxv / len; nor[p + 1] = 1 / len; nor[p + 2] = nzv / len;
        p += 3;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }

  volume() {
    let v = 0;
    for (let k = 0; k < this.h.length; k++) v += this.h[k];
    return v * this.cell * this.cell;
  }
}

const sand = new SandField();

// ---------------------------------------------------------------- site dressing
const groundMat = new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 0.94, metalness: 0.02 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.02;
ground.receiveShadow = true;
scene.add(ground);

const concreteMat = new THREE.MeshStandardMaterial({ color: 0x6e6c66, roughness: 0.86, metalness: 0.04 });
const slab = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.22, 7.6), concreteMat);
slab.position.set(0, 0.06, 3.2);
slab.receiveShadow = true;
slab.castShadow = true;
scene.add(slab);

// low curb around the dig area so the sand reads as a contained site
const curbMat = new THREE.MeshStandardMaterial({ color: 0x9a968d, roughness: 0.8, metalness: 0.04 });
const cx0 = SAND.x0 - 0.2, cx1 = SAND.x0 + SAND.nx * SAND.cell + 0.2;
const cz0 = SAND.z0 - 0.2, cz1 = SAND.z0 + SAND.nz * SAND.cell + 0.2;
function curb(w, d, x, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), curbMat);
  m.position.set(x, 0.15, z);
  m.castShadow = true; m.receiveShadow = true;
  scene.add(m);
}
curb(cx1 - cx0 + 0.4, 0.4, (cx0 + cx1) / 2, cz0);
curb(cx1 - cx0 + 0.4, 0.4, (cx0 + cx1) / 2, cz1);
curb(0.4, cz1 - cz0, cx0, (cz0 + cz1) / 2);
curb(0.4, cz1 - cz0, cx1, (cz0 + cz1) / 2);

function addProp(mesh, x, y, z) {
  mesh.position.set(x, y, z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
const orangeMat = new THREE.MeshStandardMaterial({ color: 0xe2621f, roughness: 0.6, metalness: 0.1 });
const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.55, metalness: 0.05 });
const steelMat = new THREE.MeshStandardMaterial({ color: 0x9aa1a9, roughness: 0.42, metalness: 0.85 });

function cone(x, z) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.62, 14), orangeMat);
  body.position.y = 0.34;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.1, 14), whiteMat);
  band.position.y = 0.38;
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), orangeMat);
  base.position.y = 0.03;
  g.add(body, band, base);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  addProp(g, x, 0, z);
}
cone(-5.4, -0.2); cone(-4.4, 0.6); cone(3.2, -0.5);

const pipeGeo = new THREE.CylinderGeometry(0.28, 0.28, 2.4, 20, 1, true);
pipeGeo.rotateZ(Math.PI / 2);
for (let n = 0; n < 3; n++) {
  const m = new THREE.Mesh(pipeGeo, new THREE.MeshStandardMaterial({ color: 0x7d848c, roughness: 0.5, metalness: 0.9, side: THREE.DoubleSide }));
  addProp(m, -7.2, 0.32 + n * 0.56, 2.6);
}

const office = new THREE.Group();
const box = new THREE.Mesh(roundedBox(4.4, 2.5, 2.4, 0.1), new THREE.MeshStandardMaterial({ color: 0xb9bdbe, roughness: 0.62, metalness: 0.25 }));
box.position.y = 1.25;
const door = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.9, 0.08), new THREE.MeshStandardMaterial({ color: 0x3b4a58, roughness: 0.5, metalness: 0.3 }));
door.position.set(1.2, 0.95, 1.22);
office.add(box, door);
office.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
addProp(office, -13.5, 0, -1.5);

const crateMat = new THREE.MeshStandardMaterial({ color: 0x6f5a3c, roughness: 0.85 });
for (let n = 0; n < 2; n++) {
  const m = new THREE.Mesh(roundedBox(1.1, 0.9, 1.1, 0.05), crateMat);
  addProp(m, 6.6 + n * 0.15, 0.45 + n * 0.9, -6.5 + n * 0.2);
}

// ---------------------------------------------------------------- the machine
const BOOM_LEN = 3.9, ARM_LEN = 2.7;
const paintMat = new THREE.MeshPhysicalMaterial({
  color: 0xf0a11c, metalness: 0.32, roughness: 0.36, clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 1.1,
});
const darkMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.75, roughness: 0.45 });
const rubberMat = new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.15, roughness: 0.82 });
const glassMat = new THREE.MeshPhysicalMaterial({
  color: 0x0d1a24, metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.62, envMapIntensity: 2.2,
});
const steelMat2 = new THREE.MeshStandardMaterial({ color: 0x8b929a, metalness: 1, roughness: 0.32 });
const glowMat = new THREE.MeshStandardMaterial({ color: 0xffb42e, emissive: 0xff8a00, emissiveIntensity: 1.6 });

const machine = new THREE.Group();
machine.position.set(0, 0, MACHINE_Z);
scene.add(machine);

function shadowify(obj) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return obj;
}

// undercarriage: two tracks on a frame
for (const sx of [-0.85, 0.85]) {
  const band = new THREE.Mesh(roundedBox(0.66, 0.62, 3.05, 0.26, 4), rubberMat);
  band.position.set(sx, 0.4, 0);
  machine.add(band);
  for (const sz of [-1.2, 1.2]) {
    const sprocket = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.7, 18), new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.85, roughness: 0.5 }));
    sprocket.rotation.z = Math.PI / 2;
    sprocket.position.set(sx, 0.36, sz);
    machine.add(sprocket);
  }
  for (let n = -5; n <= 5; n++) {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.2), darkMat);
    shoe.position.set(sx, 0.055, n * 0.26);
    machine.add(shoe);
  }
  for (let n = -5; n <= 5; n++) {
    const shoeTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.2), darkMat);
    shoeTop.position.set(sx, 0.69, n * 0.26);
    machine.add(shoeTop);
  }
}
const trackFrame = new THREE.Mesh(roundedBox(1.75, 0.42, 2.1, 0.06), darkMat);
trackFrame.position.y = 0.66;
machine.add(trackFrame);
const slewRing = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.98, 0.18, 28), darkMat);
slewRing.position.y = 0.9;
machine.add(slewRing);

// upper house
const turret = new THREE.Group();
turret.position.y = 1.0;
machine.add(turret);
const deck = new THREE.Mesh(roundedBox(2.6, 0.16, 2.05, 0.05), darkMat);
deck.position.set(-0.1, 0.06, 0);
turret.add(deck);
const body = new THREE.Mesh(roundedBox(1.7, 0.98, 1.95, 0.12), paintMat);
body.position.set(-0.5, 0.6, 0);
turret.add(body);
const counter = new THREE.Mesh(roundedBox(0.95, 1.02, 1.9, 0.14), paintMat);
counter.position.set(-1.5, 0.58, 0);
turret.add(counter);
const counterTop = new THREE.Mesh(roundedBox(0.9, 0.14, 1.8, 0.06), darkMat);
counterTop.position.set(-1.5, 1.12, 0);
turret.add(counterTop);
const hood = new THREE.Mesh(roundedBox(1.0, 0.34, 1.5, 0.08), darkMat);
hood.position.set(-0.6, 1.14, -0.2);
turret.add(hood);
// cab
const cab = new THREE.Mesh(roundedBox(1.02, 1.28, 1.2, 0.1), paintMat);
cab.position.set(0.62, 1.0, 0.4);
turret.add(cab);
const glass = new THREE.Mesh(roundedBox(0.9, 0.98, 1.06, 0.07), glassMat);
glass.position.set(0.66, 1.12, 0.4);
turret.add(glass);
const roof = new THREE.Mesh(roundedBox(1.08, 0.1, 1.26, 0.04), paintMat);
roof.position.set(0.62, 1.66, 0.4);
turret.add(roof);
const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 1.1), steelMat2);
handrail.position.set(0.13, 1.4, 0.4);
turret.add(handrail);
const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), glowMat);
beacon.position.set(0.3, 1.78, 0.42);
turret.add(beacon);
const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.1, 10), darkMat);
beaconBase.position.set(0.3, 1.7, 0.42);
turret.add(beaconBase);
const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.5, 10), steelMat2);
stack.position.set(-1.5, 1.4, 0.55);
turret.add(stack);
const fuel = new THREE.Mesh(roundedBox(0.5, 0.42, 0.36, 0.05), darkMat);
fuel.position.set(-1.1, 1.2, -0.7);
turret.add(fuel);

// arm chain: built along +X, then turned to face -Z
const armRoot = new THREE.Group();
armRoot.position.set(0.45, 0.5, 0.0);
armRoot.rotation.y = Math.PI / 2;
turret.add(armRoot);
const boomFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 16), darkMat);
boomFoot.rotation.x = Math.PI / 2;
armRoot.add(boomFoot);

const boomPivot = new THREE.Group();
armRoot.add(boomPivot);
const boomMesh = new THREE.Mesh(roundedBox(BOOM_LEN, 0.54, 0.5, 0.09), paintMat);
boomMesh.position.x = BOOM_LEN / 2;
boomPivot.add(boomMesh);
const boomTop = new THREE.Mesh(roundedBox(1.5, 0.1, 0.44, 0.04), paintMat);
boomTop.position.set(1.5, 0.3, 0);
boomPivot.add(boomTop);
const boomNose = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.56, 16), darkMat);
boomNose.rotation.x = Math.PI / 2;
boomNose.position.x = BOOM_LEN;
boomPivot.add(boomNose);

const armPivot = new THREE.Group();
armPivot.position.x = BOOM_LEN;
boomPivot.add(armPivot);
const armMesh = new THREE.Mesh(roundedBox(ARM_LEN, 0.4, 0.38, 0.08), paintMat);
armMesh.position.x = ARM_LEN / 2;
armPivot.add(armMesh);
const armNose = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.44, 14), darkMat);
armNose.rotation.x = Math.PI / 2;
armNose.position.x = ARM_LEN;
armPivot.add(armNose);

const bucketPivot = new THREE.Group();
bucketPivot.position.x = ARM_LEN;
armPivot.add(bucketPivot);
const bucket = new THREE.Group();
bucketPivot.add(bucket);
const bucketMat = new THREE.MeshStandardMaterial({ color: 0x8d9399, metalness: 0.85, roughness: 0.5 });
const bBack = new THREE.Mesh(roundedBox(0.12, 0.78, 1.06, 0.03), bucketMat);
bBack.position.set(0.06, -0.36, 0);
const bFloor = new THREE.Mesh(roundedBox(0.8, 0.1, 1.06, 0.03), bucketMat);
bFloor.position.set(0.44, -0.72, 0);
const bSideL = new THREE.Mesh(roundedBox(0.74, 0.74, 0.07, 0.03), bucketMat);
bSideL.position.set(0.42, -0.38, 0.51);
const bSideR = bSideL.clone();
bSideR.position.z = -0.51;
const bLip = new THREE.Mesh(roundedBox(0.14, 0.2, 1.08, 0.03), new THREE.MeshStandardMaterial({ color: 0x767c82, metalness: 1, roughness: 0.3 }));
bLip.position.set(0.8, -0.7, 0);
const bEarL = new THREE.Mesh(roundedBox(0.3, 0.2, 0.09, 0.02), darkMat);
bEarL.position.set(-0.06, -0.02, 0.28);
const bEarR = bEarL.clone();
bEarR.position.z = -0.28;
bucket.add(bBack, bFloor, bSideL, bSideR, bLip, bEarL, bEarR);

// sand held in the bucket
const grainGeo = new THREE.SphereGeometry(0.075, 7, 5);
const grainMat = new THREE.MeshStandardMaterial({ color: 0xd8b17b, roughness: 0.95 });
const bucketSand = new THREE.InstancedMesh(grainGeo, grainMat, 16);
bucketSand.castShadow = true;
bucket.add(bucketSand);
const grainSlots = [];
for (let n = 0; n < 16; n++) {
  grainSlots.push({
    x: 0.18 + Math.random() * 0.54,
    y: -0.64 + Math.random() * 0.34,
    z: -0.4 + Math.random() * 0.8,
    s: 0.75 + Math.random() * 0.55,
  });
}
const dummy = new THREE.Object3D();
function setBucketSand(frac) {
  const shown = Math.round(frac * 16);
  for (let n = 0; n < 16; n++) {
    const g = grainSlots[n];
    const on = n < shown;
    dummy.position.set(g.x, g.y + frac * 0.12, g.z);
    dummy.scale.setScalar(on ? g.s * (0.55 + frac * 0.6) : 0.0001);
    dummy.updateMatrix();
    bucketSand.setMatrixAt(n, dummy.matrix);
  }
  bucketSand.instanceMatrix.needsUpdate = true;
}
setBucketSand(0);

// hydraulic rams
const ramGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 12);
function makeRam() {
  const m = new THREE.Mesh(ramGeo, steelMat2);
  armRoot.add(m);
  return m;
}
const ram1 = makeRam(), ram2 = makeRam();
function placeRam(mesh, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);
  mesh.position.set((ax + bx) / 2, (ay + by) / 2, 0.34);
  mesh.scale.set(1, len, 1);
  mesh.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
}

// bucket tip and scoop points
const tipObj = new THREE.Object3D();
tipObj.position.set(0.86, -0.76, 0);
bucketPivot.add(tipObj);
const scoopObj = new THREE.Object3D();
scoopObj.position.set(0.4, -0.62, 0);
bucketPivot.add(scoopObj);

shadowify(machine);
window.__dbg = { machine, turret, armRoot, boomPivot, armPivot, bucketPivot, tipObj, scoopObj, boomNose, armNose, sand };

// ---------------------------------------------------------------- hopper
const hopper = new THREE.Group();
hopper.position.set(3.9, 0, 0.5);
scene.add(hopper);
const hopMat = new THREE.MeshStandardMaterial({ color: 0x8b9299, metalness: 0.8, roughness: 0.38, side: THREE.DoubleSide });
const hopInner = new THREE.MeshStandardMaterial({ color: 0x50575e, metalness: 0.7, roughness: 0.55, side: THREE.DoubleSide });
const bin = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 0.72, 1.25, 4, 1, true), hopMat);
bin.rotation.y = Math.PI / 4;
bin.position.y = 1.4;
hopper.add(bin);
const binInner = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.66, 1.2, 4, 1, true), hopInner);
binInner.rotation.y = Math.PI / 4;
binInner.position.y = 1.41;
hopper.add(binInner);
const rim = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.055, 8, 4), steelMat2);
rim.rotation.x = Math.PI / 2;
rim.rotation.z = Math.PI / 4;
rim.position.y = 2.02;
hopper.add(rim);
for (const [lx, lz] of [[0.55, 0.55], [-0.55, 0.55], [0.55, -0.55], [-0.55, -0.55]]) {
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.8, 0.13), steelMat2);
  leg.position.set(lx, 0.4, lz);
  hopper.add(leg);
}
const hopSand = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.62, 1, 4), new THREE.MeshStandardMaterial({ color: 0xc8a06a, roughness: 0.95 }));
hopSand.rotation.y = Math.PI / 4;
hopSand.position.y = 0.85;
hopSand.scale.y = 0.02;
hopper.add(hopSand);
const hopRing = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.026, 8, 40), glowMat);
hopRing.rotation.x = Math.PI / 2;
hopRing.position.y = 2.34;
hopper.add(hopRing);
shadowify(hopper);

// fill gauge beside the hopper
const gaugePost = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), steelMat2);
gaugePost.position.set(1.75, 1.3, 0);
hopper.add(gaugePost);
const gaugeMat = new THREE.MeshStandardMaterial({ color: 0xffb020, emissive: 0xff9500, emissiveIntensity: 1.3 });
const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.2, 0.16), gaugeMat);
gauge.position.set(1.75, 0.1, 0);
gauge.scale.y = 0.02;
gauge.geometry.translate(0, 0.5, 0);
hopper.add(gauge);

// ---------------------------------------------------------------- dust
class Dust {
  constructor(n = 240) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.size = new Float32Array(n);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { map: { value: dotTexture() }, uColor: { value: new THREE.Color(0xdcc7a2) } },
      vertexShader: `attribute float aLife; attribute float aSize; varying float vL;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * 300.0 / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv; vL = aLife; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uColor; varying float vL;
        void main(){ vec4 t = texture2D(map, gl_PointCoord);
          gl_FragColor = vec4(uColor, t.a * vL * 0.5); }`,
      transparent: true, depthWrite: false, fog: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(x, y, z, count, spread = 0.5, up = 0.7) {
    for (let c = 0; c < count; c++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.n;
      this.pos[i * 3] = x + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 1] = y + Math.random() * 0.15;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
      this.vel[i * 3] = (Math.random() - 0.5) * 0.9;
      this.vel[i * 3 + 1] = Math.random() * up + 0.15;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.9;
      this.life[i] = 0.85 + Math.random() * 0.15;
      this.size[i] = 0.35 + Math.random() * 0.85;
    }
  }
  update(dt) {
    const p = this.pos, v = this.vel, l = this.life;
    for (let i = 0; i < this.n; i++) {
      if (l[i] <= 0) continue;
      l[i] -= dt * 0.5;
      if (l[i] < 0) l[i] = 0;
      v[i * 3 + 1] -= dt * 0.6;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += v[i * 3 + 2] * dt;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aLife.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }
}
const dust = new Dust();

// ---------------------------------------------------------------- audio (synth, no files)
class Rig {
  constructor() { this.ctx = null; this.on = true; }
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    this.master = master;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const eg = ctx.createGain();
    eg.gain.value = 0.0;
    lp.connect(eg); eg.connect(master);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 52;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 78;
    o1.connect(lp); o2.connect(lp);
    o1.start(); o2.start();
    this.engineGain = eg; this.engineFilter = lp;

    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.9;
    const hg = ctx.createGain(); hg.gain.value = 0;
    src.connect(bp); bp.connect(hg); hg.connect(master);
    src.start();
    this.hissGain = hg;
  }
  setEngine(amount) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(this.on ? 0.03 + amount * 0.05 : 0, t, 0.12);
    this.engineFilter.frequency.setTargetAtTime(260 + amount * 420, t, 0.15);
    this.hissGain.gain.setTargetAtTime(this.on ? amount * 0.022 : 0, t, 0.1);
  }
  crunch(amount = 1) {
    if (!this.ctx || !this.on) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400 + Math.random() * 900; bp.Q.value = 0.7;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.055 * amount, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.22);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.26);
  }
  toggle() {
    this.on = !this.on;
    if (this.ctx) this.master.gain.setTargetAtTime(this.on ? 0.55 : 0, this.ctx.currentTime, 0.05);
    return this.on;
  }
}
const rig = new Rig();

// ---------------------------------------------------------------- camera rig
const cam = {
  theta: -0.72, phi: 0.5, radius: 16.0,
  focus: new THREE.Vector3(-0.4, 0.5, -2.4),
  tTheta: -0.72, tPhi: 0.5, tRadius: 16.0,
  tFocus: new THREE.Vector3(-0.4, 0.5, -2.4),
  mode: START_CAM,
};
function applyPreset(mode) {
  cam.mode = mode;
  if (mode === 'top') {
    cam.tFocus.set(0, 0.6, -3.0); cam.tTheta = 0.32; cam.tPhi = 1.16; cam.tRadius = 17.5;
  } else if (mode === 'close') {
    cam.tTheta = -1.15; cam.tPhi = 0.26; cam.tRadius = 8.2;
  } else {
    cam.tFocus.set(-0.4, 0.5, -2.4); cam.tTheta = -0.72; cam.tPhi = 0.5; cam.tRadius = 16.0;
  }
}
applyPreset(START_CAM);

const vTmp = new THREE.Vector3();
const vTmp2 = new THREE.Vector3();
const vTmp3 = new THREE.Vector3();

function updateCamera(dt) {
  if (cam.mode === 'close') {
    scoopObj.getWorldPosition(vTmp);
    cam.tFocus.copy(vTmp).add(new THREE.Vector3(0, 0.5, 0));
  }
  const k = 1 - Math.pow(0.0016, dt);
  cam.theta = lerp(cam.theta, cam.tTheta, k);
  cam.phi = lerp(cam.phi, cam.tPhi, k);
  cam.radius = lerp(cam.radius, cam.tRadius, k);
  cam.focus.lerp(cam.tFocus, cam.mode === 'close' ? 1 - Math.pow(0.0001, dt) : k);
  const aspect = innerWidth / innerHeight;
  const fit = aspect < 1 ? Math.min(1.95, Math.pow(1 / aspect, 0.8)) : 1;
  const r = cam.radius * fit;
  // portrait: shift the framing toward the hopper so the dump target stays in view
  const fx = cam.focus.x + (aspect < 1 ? 1.1 : 0);
  const cp = Math.cos(cam.phi), sp = Math.sin(cam.phi);
  camera.position.set(
    fx + r * cp * Math.sin(cam.theta),
    cam.focus.y + r * sp,
    cam.focus.z + r * cp * Math.cos(cam.theta)
  );
  camera.lookAt(fx, cam.focus.y, cam.focus.z);
  sky.position.copy(camera.position);
}

// ---------------------------------------------------------------- input
const L = { x: 0, y: 0 }, R = { x: 0, y: 0 };
const keys = new Set();
addEventListener('keydown', (e) => { keys.add(e.key.toLowerCase()); });
addEventListener('keyup', (e) => { keys.delete(e.key.toLowerCase()); });

function bindStick(el, out) {
  const knob = el.querySelector('.knob');
  let id = null;
  const RANGE = el.clientWidth * 0.42 || 50;
  const set = (e) => {
    const r = el.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > RANGE) { dx = (dx / len) * RANGE; dy = (dy / len) * RANGE; }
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
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null; out.x = 0; out.y = 0;
    knob.style.transform = '';
    el.classList.remove('active');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
}
bindStick(document.getElementById('stickL'), L);
bindStick(document.getElementById('stickR'), R);

// drag on the scene to orbit
let orbitId = null, ox = 0, oy = 0;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  if (orbitId !== null) return;
  orbitId = e.pointerId; ox = e.clientX; oy = e.clientY;
  canvas.setPointerCapture(orbitId);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== orbitId) return;
  const dx = e.clientX - ox, dy = e.clientY - oy;
  ox = e.clientX; oy = e.clientY;
  cam.tTheta -= dx * 0.006;
  cam.tPhi = clamp(cam.tPhi - dy * 0.005, 0.09, 1.42);
  cam.mode = 'free';
});
const orbitEnd = (e) => { if (e.pointerId === orbitId) orbitId = null; };
canvas.addEventListener('pointerup', orbitEnd);
canvas.addEventListener('pointercancel', orbitEnd);
canvas.addEventListener('wheel', (e) => {
  cam.tRadius = clamp(cam.tRadius + e.deltaY * 0.012, 5.5, 30);
  e.preventDefault();
}, { passive: false });

// ---------------------------------------------------------------- game state
const state = { level: 1, target: 2.0, hopper: 0, moved: 0, load: 0, running: false, time: 0 };
let swing = 0, boomA = 0.5, armA = -1.74, curlA = -0.6;

const el = {
  lvl: document.getElementById('lvl'),
  goalnum: document.getElementById('goalnum'),
  barfill: document.getElementById('barfill'),
  moved: document.getElementById('moved'),
  banner: document.getElementById('banner'),
  start: document.getElementById('start'),
  load: document.getElementById('load'),
  camBtn: document.getElementById('camBtn'),
  sndBtn: document.getElementById('sndBtn'),
};

function hudUpdate() {
  const pct = clamp(state.hopper / state.target, 0, 1);
  el.barfill.style.width = (pct * 100).toFixed(1) + '%';
  el.goalnum.textContent = `${state.hopper.toFixed(1)} / ${state.target.toFixed(1)} m³`;
  el.moved.textContent = `${state.moved.toFixed(1)} m³ moved`;
  el.lvl.textContent = `LVL ${state.level} · HOPPER`;
  diag.hopper = +state.hopper.toFixed(2);
  diag.load = +state.load.toFixed(2);
  diag.moved = +state.moved.toFixed(2);
  diag.level = state.level;
}

let bannerT = 0;
function banner(text, sub) {
  el.banner.querySelector('b').textContent = text;
  el.banner.querySelector('span').textContent = sub;
  el.banner.classList.add('on');
  bannerT = 1.9;
}

function levelUp() {
  state.level += 1;
  state.hopper = 0;
  state.target = +(state.target + 1.4).toFixed(1);
  banner('HOPPER FULL', `level ${state.level} · ${state.target.toFixed(1)} m³`);
  // fresh material so the site never runs dry
  const px = -3 + Math.random() * 6;
  const pz = -6.5 + Math.random() * 3.5;
  sand.add(px, pz, 2.6, 1.6);
  rig.crunch(1.2);
}

// ---------------------------------------------------------------- per frame
function updateRig(dt, inL, inR) {
  const swingRate = 0.95, boomRate = 0.6, armRate = 0.8, curlRate = 1.35;
  swing += inL.x * swingRate * dt;
  boomA = clamp(boomA + inL.y * boomRate * dt, -0.6, 0.95);
  armA = clamp(armA + inR.y * armRate * dt, -2.05, 0.12);
  curlA = clamp(curlA + inR.x * curlRate * dt, -1.62, 0.38);
  turret.rotation.y = swing;
  boomPivot.rotation.z = boomA;
  armPivot.rotation.z = armA;
  bucketPivot.rotation.z = curlA;

  const bx = 1.35 * Math.cos(boomA) - 0.16 * Math.sin(boomA);
  const by = 1.35 * Math.sin(boomA) + 0.16 * Math.cos(boomA);
  placeRam(ram1, 0.15, -0.5, bx, by);
  const ax = BOOM_LEN * Math.cos(boomA) + 0.24 * Math.cos(boomA + Math.PI / 2) - 0.24 * Math.sin(boomA) * 0;
  const ay = BOOM_LEN * Math.sin(boomA) + 0.24 * Math.cos(boomA);
  const ax2 = BOOM_LEN * Math.cos(boomA) - 0.24 * Math.sin(boomA);
  const cx = ax2 + 0.62 * Math.cos(boomA + armA) - 0.2 * Math.sin(boomA + armA);
  const cy = ay + 0.62 * Math.sin(boomA + armA) + 0.2 * Math.cos(boomA + armA);
  placeRam(ram2, ax2, ay, cx, cy);
  machine.updateMatrixWorld(true);
}

function interact(dt) {
  const curlNorm = (curlA - 0.38) / (-1.62 - 0.38);   // 0 open, 1 closed
  scoopObj.getWorldPosition(vTmp);
  tipObj.getWorldPosition(vTmp2);

  // scoop
  if (curlNorm > 0.3 && state.load < CAPACITY) {
    const budget = Math.min(CAPACITY - state.load, 2.2 * dt);
    const px = (vTmp.x + vTmp2.x) * 0.5, pz = (vTmp.z + vTmp2.z) * 0.5;
    const floorY = Math.min(vTmp.y, vTmp2.y) + 0.03;
    const before = state.load;
    const got = sand.dig(px, pz, 0.62, floorY, budget);
    if (got > 0.0005) {
      state.load += got;
      state.moved += got;
      diag.dig += got;
      if (Math.random() < 0.5) dust.emit(px, floorY + 0.05, pz, 1, 0.45, 0.5);
      if (Math.random() < 0.06) rig.crunch(0.7);
    }
    if (state.load - before > 0) setBucketSand(state.load / CAPACITY);
  }

  // dump
  if (curlNorm < 0.34 && state.load > 0.001) {
    const rate = Math.min(state.load, 1.5 * dt);
    const dx = vTmp2.x - hopper.position.x, dz = vTmp2.z - hopper.position.z;
    const overHopper = Math.hypot(dx, dz) < 1.3 && vTmp2.y > 1.15;
    if (overHopper) {
      state.hopper = Math.min(state.target, state.hopper + rate);
      state.load -= rate;
      if (state.hopper >= state.target - 0.0001) levelUp();
    } else {
      sand.add(vTmp2.x, vTmp2.z, 0.42, rate);
      state.load -= rate;
      if (Math.random() < 0.45) dust.emit(vTmp2.x, vTmp2.y, vTmp2.z, 1, 0.35, 0.35);
    }
    setBucketSand(Math.max(0, state.load / CAPACITY));
  }

  // hopper visuals
  const hp = clamp(state.hopper / state.target, 0, 1);
  hopSand.scale.y = 0.02 + hp * 1.05;
  hopSand.position.y = 0.32 + (hp * 1.05) / 2;
  gauge.scale.y = 0.02 + hp * 0.98;
  const pulse = 1 + Math.sin(performance.now() * 0.004) * 0.06;
  hopRing.scale.setScalar(pulse);
  hopRing.material.emissiveIntensity = 1.1 + Math.sin(performance.now() * 0.004) * 0.5;
  beacon.material.emissiveIntensity = 2.4 + Math.sin(performance.now() * 0.008) * 1.1;
}

// scripted attract loop, used for the demo clip and for screenshots
const AUTO_STEPS = [
  { dur: 2.4, boom: 0.45, arm: -1.45, curl: -0.1, swing: 0.0 },
  { dur: 1.9, curl: -1.62 },
  { dur: 1.6, boom: 0.7, arm: -1.1 },
  { dur: 2.1, swing: -1.15 },
  { dur: 2.0, curl: 0.36 },
  { dur: 1.9, boom: 0.5, arm: -1.74, curl: -0.6, swing: 0.0 },
];
let autoIdx = 0, autoT = 0;
function autoInput(dt) {
  const s = AUTO_STEPS[autoIdx % AUTO_STEPS.length];
  autoT += dt;
  if (autoT > s.dur) { autoT = 0; autoIdx++; }
  const tb = s.boom !== undefined ? s.boom : boomA;
  const ta = s.arm !== undefined ? s.arm : armA;
  const tc = s.curl !== undefined ? s.curl : curlA;
  const ts = s.swing !== undefined ? s.swing : swing;
  L.x = clamp((ts - swing) * 1.4, -1, 1);
  L.y = clamp((tb - boomA) * 2.2, -1, 1);
  R.y = clamp((ta - armA) * 2.2, -1, 1);
  R.x = clamp((tc - curlA) * 2.0, -1, 1);
}

function readKeys() {
  const kL = { x: 0, y: 0 }, kR = { x: 0, y: 0 };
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

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let hudTick = 0;

function tick(dt) {
  state.time += dt;

  let inL = { x: L.x, y: L.y }, inR = { x: R.x, y: R.y };
  const { kL, kR } = readKeys();
  inL.x = clamp(inL.x + kL.x, -1, 1); inL.y = clamp(inL.y + kL.y, -1, 1);
  inR.x = clamp(inR.x + kR.x, -1, 1); inR.y = clamp(inR.y + kR.y, -1, 1);
  if (AUTO) { autoInput(dt); inL = { x: L.x, y: L.y }; inR = { x: R.x, y: R.y }; }
  if (!state.running && !AUTO) { inL = { x: 0, y: 0 }; inR = { x: 0, y: 0 }; }

  updateRig(dt, inL, inR);
  if (state.running || AUTO) interact(dt);
  sand.relax(2);
  sand.updateGeometry();
  dust.update(dt);
  updateCamera(dt);

  const activity = Math.min(1, Math.abs(inL.x) + Math.abs(inL.y) + Math.abs(inR.x) + Math.abs(inR.y));
  rig.setEngine(state.running ? activity : 0);

  if (bannerT > 0) {
    bannerT -= dt;
    if (bannerT <= 0) el.banner.classList.remove('on');
  }

  if (++hudTick % 6 === 0) hudUpdate();
}

function frame() {
  requestAnimationFrame(frame);
  tick(Math.min(clock.getDelta(), 0.05));
  composer.render();
  diag.frames++;
  if (!diag.ready) { diag.ready = true; el.load.classList.add('gone'); }
}

// headless helper: advance the simulation without waiting on the render loop
window.__step = (seconds) => {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) tick(1 / 60);
  hudUpdate();
  return JSON.stringify({ load: +state.load.toFixed(2), hopper: +state.hopper.toFixed(2), moved: +state.moved.toFixed(2), level: state.level, boom: +boomA.toFixed(2), arm: +armA.toFixed(2), curl: +curlA.toFixed(2), swing: +swing.toFixed(2) });
};

// ---------------------------------------------------------------- composer
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.5, 1.05);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const gradePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uVig: { value: 1.05 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float v = smoothstep(1.02, 0.28, length(vUv - 0.5) * uVig);
      c.rgb *= mix(0.68, 1.0, v);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, 1.14);
      gl_FragColor = c;
    }`,
});
composer.addPass(gradePass);

// ---------------------------------------------------------------- ui wiring
el.camBtn.addEventListener('click', () => {
  const order = ['site', 'close', 'top'];
  const next = order[(order.indexOf(cam.mode) + 1) % order.length];
  applyPreset(next);
  el.camBtn.textContent = next === 'site' ? 'VIEW' : next === 'close' ? 'BUCKET' : 'TOP';
});
el.sndBtn.addEventListener('click', () => {
  const on = rig.toggle();
  el.sndBtn.classList.toggle('off', !on);
  el.sndBtn.textContent = on ? 'SOUND' : 'MUTED';
});
document.getElementById('play').addEventListener('click', () => {
  rig.init();
  rig.on = true;
  state.running = true;
  el.start.classList.add('gone');
  banner('DIG THE PILE', 'dump it in the hopper');
});
if (AUTO) {
  el.start.classList.add('gone');
  state.running = true;
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth, innerHeight);
});

window.__dbg.hopper = hopper;
hudUpdate();
frame();
