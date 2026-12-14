// Sandshift 3D — the material field.
//
// A height field over the dig site. Every cell carries a material, and each material
// has its own angle of repose, so sand slumps, clay stands steep and snow runs away.
// Digging takes volume out and hands it to the caller (a bucket); pouring puts it back
// and paints the receiving cells with the poured material.

import * as THREE from '../vendor/three.module.js';
import { FIELD, MATERIALS, MAT_COUNT, clamp, smoothstep } from './config.js';

export class SandField {
  constructor(scene, tex) {
    this.nx = FIELD.nx;
    this.nz = FIELD.nz;
    this.cell = FIELD.cell;
    this.vx = this.nx + 1;
    this.vz = this.nz + 1;
    this.ox = FIELD.x0;
    this.oz = FIELD.z0;
    this.w = this.nx * this.cell;
    this.d = this.nz * this.cell;
    this.h = new Float32Array(this.vx * this.vz);
    this.mat = new Uint8Array(this.nx * this.nz);
    // per material: the biggest height step that still stands between two cells
    this.slope = MATERIALS.map((m) => Math.tan((m.repose * Math.PI) / 180) * this.cell);
    this.vmax = new Float32Array(this.vx * this.vz);
    this.dirtyColor = true;
    this.palette = MATERIALS.map((m) => new THREE.Color().setHex(m.hex, THREE.SRGBColorSpace));
    this.build(scene, tex);
  }

  idx(i, j) {
    return j * this.vx + i;
  }
  wx(i) {
    return this.ox + i * this.cell;
  }
  wz(j) {
    return this.oz + j * this.cell;
  }
  inside(x, z) {
    return x > this.ox + 0.1 && x < this.ox + this.w - 0.1 && z > this.oz + 0.1 && z < this.oz + this.d - 0.1;
  }

  build(scene, tex) {
    const { vx, vz } = this;
    const pos = new Float32Array(vx * vz * 3);
    const nor = new Float32Array(vx * vz * 3);
    const uv = new Float32Array(vx * vz * 2);
    const col = new Float32Array(vx * vz * 3);
    let p = 0,
      u = 0;
    for (let j = 0; j < vz; j++) {
      for (let i = 0; i < vx; i++) {
        pos[p] = this.wx(i);
        pos[p + 1] = 0;
        pos[p + 2] = this.wz(j);
        nor[p] = 0;
        nor[p + 1] = 1;
        nor[p + 2] = 0;
        p += 3;
        uv[u++] = i / (vx - 1);
        uv[u++] = j / (vz - 1);
        col[(j * vx + i) * 3] = 1;
        col[(j * vx + i) * 3 + 1] = 1;
        col[(j * vx + i) * 3 + 2] = 1;
      }
    }
    const index = new Uint32Array(this.nx * this.nz * 6);
    let k = 0;
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const a = j * vx + i,
          b = a + 1,
          c = a + vx,
          dd = c + 1;
        index[k++] = a;
        index[k++] = c;
        index[k++] = b;
        index[k++] = b;
        index[k++] = c;
        index[k++] = dd;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 40);
    this.geo = geo;
    this.mat3 = new THREE.MeshStandardMaterial({
      map: tex.albedo,
      normalMap: tex.normal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      vertexColors: true,
      roughness: 0.97,
      metalness: 0.0,
    });
    this.mesh = new THREE.Mesh(geo, this.mat3);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }

  // ---------------------------------------------------------------- terrain setup
  reset(spec) {
    const base = spec.base === undefined ? 0.06 : spec.base;
    for (let j = 0; j < this.vz; j++) {
      for (let i = 0; i < this.vx; i++) {
        const x = this.wx(i),
          z = this.wz(j);
        let h = base + 0.03 * Math.sin(x * 1.7) * Math.cos(z * 1.3);
        for (const p of spec.piles || []) {
          const d = Math.hypot(x - p.x, z - p.z);
          h += p.h * smoothstep(p.r, p.r * 0.18, d);
        }
        // taper the very edge so the material sits inside the curb
        const ex = Math.min(x - this.ox, this.ox + this.w - x);
        const ez = Math.min(z - this.oz, this.oz + this.d - z);
        h *= smoothstep(0.0, 0.5, Math.min(ex, ez));
        this.h[this.idx(i, j)] = Math.max(0.02, h);
      }
    }
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = this.wx(i),
          z = this.wz(j);
        let m = spec.baseMat === undefined ? 0 : spec.baseMat;
        for (const p of spec.piles || []) {
          const d = Math.hypot(x - p.x, z - p.z);
          if (d < p.r * 0.96) m = p.mat;
        }
        this.mat[j * this.nx + i] = m;
      }
    }
    for (let it = 0; it < 90; it++) this.relax(1);
    this.dirtyColor = true;
    this.updateGeometry();
  }

  // ---------------------------------------------------------------- queries
  heightAt(x, z) {
    const fx = (x - this.ox) / this.cell,
      fz = (z - this.oz) / this.cell;
    const i = clamp(Math.floor(fx), 0, this.nx - 1),
      j = clamp(Math.floor(fz), 0, this.nz - 1);
    const tx = clamp(fx - i, 0, 1),
      tz = clamp(fz - j, 0, 1);
    const h00 = this.h[this.idx(i, j)],
      h10 = this.h[this.idx(i + 1, j)];
    const h01 = this.h[this.idx(i, j + 1)],
      h11 = this.h[this.idx(i + 1, j + 1)];
    return lerp2(lerp2(h00, h10, tx), lerp2(h01, h11, tx), tz);
  }

  materialAt(x, z) {
    const i = clamp(Math.floor((x - this.ox) / this.cell), 0, this.nx - 1);
    const j = clamp(Math.floor((z - this.oz) / this.cell), 0, this.nz - 1);
    return this.mat[j * this.nx + i];
  }

  volume() {
    let v = 0;
    for (let k = 0; k < this.h.length; k++) v += this.h[k];
    return v * this.cell * this.cell;
  }

  // total material volume sitting inside a rectangle
  regionVolume(x0, z0, x1, z1) {
    let v = 0;
    const i0 = clamp(Math.floor((x0 - this.ox) / this.cell), 0, this.nx - 1);
    const i1 = clamp(Math.ceil((x1 - this.ox) / this.cell), 0, this.nx - 1);
    const j0 = clamp(Math.floor((z0 - this.oz) / this.cell), 0, this.nz - 1);
    const j1 = clamp(Math.ceil((z1 - this.oz) / this.cell), 0, this.nz - 1);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) v += this.h[this.idx(i, j)];
    }
    return v * this.cell * this.cell;
  }

  // how much of a rectangular patch has been cleared down to `floor`
  clearedFraction(x0, z0, x1, z1, floor) {
    let inside = 0,
      done = 0;
    const i0 = clamp(Math.floor((x0 - this.ox) / this.cell), 0, this.nx - 1);
    const i1 = clamp(Math.ceil((x1 - this.ox) / this.cell), 0, this.nx - 1);
    const j0 = clamp(Math.floor((z0 - this.oz) / this.cell), 0, this.nz - 1);
    const j1 = clamp(Math.ceil((z1 - this.oz) / this.cell), 0, this.nz - 1);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const h = this.h[this.idx(i, j)];
        inside++;
        if (h <= floor) done++;
      }
    }
    return inside ? done / inside : 0;
  }

  // ---------------------------------------------------------------- edit
  // cut a round bite out of the surface down to floorY, adding what came out to `out`
  // (a Float32Array(MAT_COUNT)); returns the volume removed
  dig(x, z, radius, floorY, budget, out) {
    const { cell } = this;
    const i0 = clamp(Math.floor((x - radius - this.ox) / cell), 0, this.nx);
    const i1 = clamp(Math.ceil((x + radius - this.ox) / cell), 0, this.nx);
    const j0 = clamp(Math.floor((z - radius - this.oz) / cell), 0, this.nz);
    const j1 = clamp(Math.ceil((z + radius - this.oz) / cell), 0, this.nz);
    let removed = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = this.wx(i) - x,
          dz = this.wz(j) - z;
        const r = Math.hypot(dx, dz);
        if (r > radius) continue;
        const k = this.idx(i, j);
        const h = this.h[k];
        if (h <= floorY + 0.004) continue;
        const m = this.mat[clamp(j, 0, this.nz - 1) * this.nx + clamp(i, 0, this.nx - 1)];
        const bite = (h - floorY) * (1 - 0.55 * (r / radius) ** 2) * MATERIALS[m].dig;
        let vol = bite * cell * cell;
        if (removed + vol > budget) {
          const cut = (budget - removed) / (cell * cell);
          if (cut <= 0) return removed;
          this.h[k] = h - cut;
          if (out) out[m] += budget - removed;
          return budget;
        }
        this.h[k] = h - bite;
        removed += vol;
        if (out) out[m] += vol;
      }
    }
    return removed;
  }

  // pour material onto the surface; returns the volume actually placed
  add(x, z, radius, volume, mat) {
    const { cell } = this;
    const i0 = clamp(Math.floor((x - radius - this.ox) / cell), 0, this.nx);
    const i1 = clamp(Math.ceil((x + radius - this.ox) / cell), 0, this.nx);
    const j0 = clamp(Math.floor((z - radius - this.oz) / cell), 0, this.nz);
    const j1 = clamp(Math.ceil((z + radius - this.oz) / cell), 0, this.nz);
    const cells = [];
    let wsum = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = this.wx(i) - x,
          dz = this.wz(j) - z;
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
      const prev = this.h[k];
      this.h[k] = Math.min(4.6, prev + per * cells[n + 1]);
      // the top layer takes the new material once it is thick enough to show
      const gain = this.h[k] - prev;
      if (gain > 0.012) {
        const i = k % this.vx,
          j = (k - i) / this.vx;
        const ci = clamp(i, 0, this.nx - 1),
          cj = clamp(j, 0, this.nz - 1);
        this.mat[cj * this.nx + ci] = mat;
        this.dirtyColor = true;
      }
    }
    return volume;
  }

  relax(iters) {
    const { vx, vz, h, vmax } = this;
    const rate = 0.42;
    for (let it = 0; it < iters; it++) {
      for (let j = 1; j < vz - 1; j++) {
        for (let i = 1; i < vx - 1; i++) {
          const k = j * vx + i;
          const maxDiff = vmax[k];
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
        const hl = h[i > 0 ? k - 1 : k],
          hr = h[i < vx - 1 ? k + 1 : k];
        const hu = h[j > 0 ? k - vx : k],
          hd = h[j < vz - 1 ? k + vx : k];
        const nxv = (hl - hr) / (2 * cell);
        const nzv = (hu - hd) / (2 * cell);
        const len = Math.hypot(nxv, 1, nzv);
        nor[p] = nxv / len;
        nor[p + 1] = 1 / len;
        nor[p + 2] = nzv / len;
        p += 3;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    if (this.dirtyColor) {
      const col = this.geo.attributes.color.array;
      for (let j = 0; j < vz; j++) {
        for (let i = 0; i < vx; i++) {
          const k = j * vx + i;
          const ci = clamp(i, 0, this.nx - 1),
            cj = clamp(j, 0, this.nz - 1);
          const m = this.mat[cj * this.nx + ci];
          const c = this.palette[m];
          col[k * 3] = c.r;
          col[k * 3 + 1] = c.g;
          col[k * 3 + 2] = c.b;
          this.vmax[k] = this.slope[m];
        }
      }
      this.geo.attributes.color.needsUpdate = true;
      this.dirtyColor = false;
    }
  }
}

function lerp2(a, b, t) {
  return a + (b - a) * t;
}

export { MAT_COUNT };
