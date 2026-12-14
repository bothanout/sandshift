// Sandshift 3D — renderer, sky, lights, procedural textures, site dressing, dust.

import * as THREE from '../vendor/three.module.js';
import { RoomEnvironment } from '../vendor/addons/environments/RoomEnvironment.js';
import { EffectComposer } from '../vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/addons/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/addons/postprocessing/ShaderPass.js';
import { FIELD, FIELD_W, FIELD_D, FIELD_X1, FIELD_Z1 } from './config.js';

// ---------------------------------------------------------------- helpers
export function roundedBox(w, h, d, r = 0.06, seg = 3) {
  const rr = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  const sw = w - rr * 2,
    sh = h - rr * 2;
  const s = new THREE.Shape();
  const x = -sw / 2,
    y = -sh / 2;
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
    depth: Math.max(0.01, d - rr * 2),
    bevelEnabled: true,
    bevelThickness: rr,
    bevelSize: rr,
    bevelSegments: seg,
    curveSegments: seg + 1,
  });
  geo.translate(0, 0, -(d - rr * 2) / 2);
  geo.computeVertexNormals();
  return geo;
}

function canvasTexture(draw, size = 512, repeat = [1, 1], srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// neutral grain so per-vertex material colours do the tinting
function grainTextures() {
  const S = 512;
  const albedo = canvasTexture(
    (g) => {
      g.fillStyle = '#e8e8e8';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 520; i++) {
        const x = Math.random() * S,
          y = Math.random() * S,
          r = 4 + Math.random() * 22;
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        const warm = Math.random() < 0.5;
        grd.addColorStop(0, warm ? 'rgba(180,180,180,0.18)' : 'rgba(255,255,255,0.18)');
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(x, y, r, 0, 6.2832);
        g.fill();
      }
      const img = g.getImageData(0, 0, S, S);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = (Math.random() - 0.5) * 40;
        d[i] += n;
        d[i + 1] += n;
        d[i + 2] += n;
      }
      g.putImageData(img, 0, 0);
      for (let i = 0; i < 1400; i++) {
        const x = Math.random() * S,
          y = Math.random() * S;
        g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(120,120,120,0.45)';
        g.fillRect(x, y, 1 + Math.random() * 1.7, 1 + Math.random() * 1.7);
      }
    },
    S,
    [16, 12]
  );

  // height -> normal map for the grain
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
      const nx = -dx * 2.2,
        ny = -dy * 2.2,
        nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const o = (y * S + x) * 4;
      nimg.data[o] = (nx / len) * 0.5 * 255 + 127.5;
      nimg.data[o + 1] = (ny / len) * 0.5 * 255 + 127.5;
      nimg.data[o + 2] = (nz / len) * 0.5 * 255 + 127.5;
      nimg.data[o + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0);
  const normal = new THREE.CanvasTexture(nc);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.repeat.set(16, 12);
  normal.anisotropy = 8;
  return { albedo, normal };
}

function groundTexture() {
  return canvasTexture(
    (g) => {
      g.fillStyle = '#45433c';
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 9000; i++) {
        const v = 46 + Math.random() * 62;
        g.fillStyle = `rgba(${v},${v - 2},${v - 6},${0.25 + Math.random() * 0.4})`;
        g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 2);
      }
      for (let i = 0; i < 90; i++) {
        g.strokeStyle = `rgba(28,26,24,${0.1 + Math.random() * 0.18})`;
        g.lineWidth = 1 + Math.random() * 2;
        g.beginPath();
        const x = Math.random() * 512,
          y = Math.random() * 512;
        g.moveTo(x, y);
        g.lineTo(x + (Math.random() - 0.5) * 90, y + (Math.random() - 0.5) * 90);
        g.stroke();
      }
    },
    512,
    [64, 64]
  );
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------- dust
export class Dust {
  constructor(scene, n = 260) {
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
      transparent: true,
      depthWrite: false,
      fog: false,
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
    const p = this.pos,
      v = this.vel,
      l = this.life;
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

// ---------------------------------------------------------------- shared machine materials
export const MATS = {
  paint: new THREE.MeshPhysicalMaterial({
    color: 0xf0a11c,
    metalness: 0.32,
    roughness: 0.36,
    clearcoat: 0.55,
    clearcoatRoughness: 0.3,
    envMapIntensity: 1.1,
  }),
  paintBlue: new THREE.MeshPhysicalMaterial({
    color: 0x2f6ea8,
    metalness: 0.3,
    roughness: 0.4,
    clearcoat: 0.5,
    clearcoatRoughness: 0.35,
    envMapIntensity: 1.0,
  }),
  paintRed: new THREE.MeshPhysicalMaterial({
    color: 0xb63a2c,
    metalness: 0.3,
    roughness: 0.42,
    clearcoat: 0.5,
    clearcoatRoughness: 0.35,
    envMapIntensity: 1.0,
  }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.75, roughness: 0.45 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.15, roughness: 0.82 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x8b929a, metalness: 1, roughness: 0.32 }),
  bucket: new THREE.MeshStandardMaterial({ color: 0x8d9399, metalness: 0.85, roughness: 0.5 }),
  lip: new THREE.MeshStandardMaterial({ color: 0x767c82, metalness: 1, roughness: 0.3 }),
  glass: new THREE.MeshPhysicalMaterial({
    color: 0x0d1a24,
    metalness: 0.1,
    roughness: 0.06,
    transparent: true,
    opacity: 0.62,
    envMapIntensity: 2.2,
  }),
  glow: new THREE.MeshStandardMaterial({ color: 0xffb42e, emissive: 0xff8a00, emissiveIntensity: 1.6 }),
  wire: new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.6, roughness: 0.6 }),
};

export function shadowify(obj) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return obj;
}

// ---------------------------------------------------------------- world
export class World {
  constructor(host) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xcfd9e2, 90, 240);
    this.camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 500);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.32;

    this.sunDir = new THREE.Vector3(0.42, 0.62, 0.66).normalize();
    this.buildSky();
    this.buildLights();
    this.TEX = { grain: grainTextures(), ground: groundTexture() };
    this.buildGround();
    this.dust = new Dust(this.scene);
    this.quality = 'high';
    this.composer = null;
    this.setQuality('high');
  }

  buildSky() {
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(240, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: new THREE.Color(0x2456a0) },
          uHorizon: { value: new THREE.Color(0xcfd9e2) },
          uSun: { value: this.sunDir.clone() },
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
    this.scene.add(this.sky);
    this.scene.background = new THREE.Color(0xcfd9e2);
  }

  buildLights() {
    const sun = new THREE.DirectionalLight(0xfff2da, 2.7);
    sun.position.copy(this.sunDir).multiplyScalar(30);
    sun.target.position.set(0, 0, -2);
    this.scene.add(sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 70;
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.028;
    sun.shadow.radius = 1.6;
    sun.shadow.camera.updateProjectionMatrix();
    this.scene.add(sun);
    this.sun = sun;
    this.scene.add(new THREE.HemisphereLight(0x9dc0ee, 0x54452f, 0.35));
    const bounce = new THREE.DirectionalLight(0xffd0a0, 0.3);
    bounce.position.set(-14, 6, -12);
    this.scene.add(bounce);
  }

  buildGround() {
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.TEX.ground,
      roughness: 0.94,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.ground = ground;

    // concrete pad the machines work from
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x6e6c66, roughness: 0.86, metalness: 0.04 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(FIELD_W + 2.4, 0.2, FIELD_D + 2.4), concreteMat);
    slab.position.set(FIELD.x0 + FIELD_W / 2, 0.02, FIELD.z0 + FIELD_D / 2);
    slab.receiveShadow = true;
    this.scene.add(slab);

    // curb walls around the site
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x9a968d, roughness: 0.8, metalness: 0.04 });
    const x0 = FIELD.x0 - 0.35,
      x1 = FIELD_X1 + 0.35,
      z0 = FIELD.z0 - 0.35,
      z1 = FIELD_Z1 + 0.35;
    const wall = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.26, d), curbMat);
      m.position.set(x, 0.13, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    };
    wall(x1 - x0 + 0.3, 0.3, (x0 + x1) / 2, z0);
    wall(x1 - x0 + 0.3, 0.3, (x0 + x1) / 2, z1);
    wall(0.3, z1 - z0, x0, (z0 + z1) / 2);
    wall(0.3, z1 - z0, x1, (z0 + z1) / 2);
  }

  setQuality(q) {
    this.quality = q;
    const high = q === 'high';
    const dpr = Math.min(window.devicePixelRatio || 1, high ? 2 : 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(innerWidth, innerHeight);
    if (this.sun) {
      const size = high ? 2048 : 1024;
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
    if (high) {
      if (!this.composer) this.buildComposer();
    } else {
      this.composer = null;
    }
  }

  buildComposer() {
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.5, 1.05);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    const grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uVig: { value: 1.05 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; varying vec2 vUv;
        void main(){
          vec4 c = texture2D(tDiffuse, vUv);
          float v = smoothstep(1.02, 0.2, length(vUv - 0.5) * uVig);
          c.rgb *= mix(0.84, 1.0, v);
          float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
          c.rgb = mix(vec3(l), c.rgb, 1.14);
          gl_FragColor = c;
        }`,
    });
    composer.addPass(grade);
    this.composer = composer;
  }

  resize() {
    const w = innerWidth,
      h = innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
      if (this.bloom) this.bloom.setSize(w, h);
    }
  }

  render(dt) {
    this.sky.position.copy(this.camera.position);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}

export { FIELD, FIELD_W, FIELD_D };
