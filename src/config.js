// Sandshift 3D — shared constants and helpers.

export const FIELD = { x0: -8.25, z0: -6.0, nx: 110, nz: 80, cell: 0.15 };
export const FIELD_W = FIELD.nx * FIELD.cell; // 16.5 m
export const FIELD_D = FIELD.nz * FIELD.cell; // 12.0 m
export const FIELD_X1 = FIELD.x0 + FIELD_W;
export const FIELD_Z1 = FIELD.z0 + FIELD_D;

export const MAT = { SAND: 0, CLAY: 1, GRAVEL: 2, SNOW: 3 };

// repose is the angle of repose in degrees: how steep the material stands.
// dig is a multiplier on how fast a bucket bites it. pour is how fast it flows out.
export const MATERIALS = [
  { key: 'sand', name: 'Sand', hex: 0xe0b87c, repose: 34, dig: 1.0, pour: 1.0, sfx: 'soft', rough: 0.96 },
  { key: 'clay', name: 'Clay', hex: 0x9c5f3c, repose: 52, dig: 0.52, pour: 0.55, sfx: 'sticky', rough: 0.86 },
  { key: 'gravel', name: 'Gravel', hex: 0x8d8a84, repose: 41, dig: 0.78, pour: 1.15, sfx: 'coarse', rough: 0.98 },
  { key: 'snow', name: 'Snow', hex: 0xecf2f8, repose: 26, dig: 1.35, pour: 1.25, sfx: 'snow', rough: 0.78 },
];
export const MAT_COUNT = MATERIALS.length;

export const BUCKET_EXC = 1.6; // m3
export const BUCKET_LOADER = 2.1; // m3
export const TRUCK_BED = 7.0; // m3
export const HOPPER_CAP = 14.0; // m3 the hopper can show

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// load containers are Float32Array(MAT_COUNT) of volumes per material
export const newLoad = () => new Float32Array(MAT_COUNT);
export const loadTotal = (l) => {
  let s = 0;
  for (let i = 0; i < l.length; i++) s += l[i];
  return s;
};
export const loadDominant = (l) => {
  let best = 0,
    bi = 0;
  for (let i = 0; i < l.length; i++)
    if (l[i] > best) {
      best = l[i];
      bi = i;
    }
  return { mat: bi, vol: best };
};
