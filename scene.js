import * as THREE from './three.module.js';
import {
  TAU,
  mulberry32,
  gauss,
  makeGlowTexture,
  makeFlareTexture,
  makeNebulaTexture,
  makeBrushedTexture,
  buildEnvironment,
} from './environment.js';

const STAR_Y = 9.45;

const PAL = {
  emerald: new THREE.Color('#08cf7d'),
  teal: new THREE.Color('#08b4e0'),
  ice: new THREE.Color('#8fd2ff'),
  gold: new THREE.Color('#ffac4d'),
  champagne: new THREE.Color('#ffd083'),
  rose: new THREE.Color('#ff6f9c'),
  white: new THREE.Color('#fff0d2'),
};

const LAYERS = [
  { y0: 2.55, R: 2.95, drop: 1.72, branches: 18 },
  { y0: 3.45, R: 2.63, drop: 1.56, branches: 17 },
  { y0: 4.3, R: 2.31, drop: 1.42, branches: 16 },
  { y0: 5.1, R: 1.99, drop: 1.27, branches: 15 },
  { y0: 5.83, R: 1.67, drop: 1.12, branches: 14 },
  { y0: 6.5, R: 1.34, drop: 0.97, branches: 13 },
  { y0: 7.12, R: 1.0, drop: 0.82, branches: 12 },
];

// Outer silhouette radius of the branch tiers, used to place ribbons, gifts and crystals.
const RIBBON_Y = [0.85, 1.9, 2.75, 3.6, 4.4, 5.1, 5.7, 6.3, 7.0, 8.0, 9.1];
const RIBBON_R = [3.16, 2.86, 2.56, 2.24, 1.98, 1.75, 1.51, 1.26, 1.01, 0.69, 0.39];

function envRadius(y) {
  if (y <= RIBBON_Y[0]) return RIBBON_R[0];
  for (let i = 0; i < RIBBON_Y.length - 1; i++) {
    if (y <= RIBBON_Y[i + 1]) {
      const k = (y - RIBBON_Y[i]) / (RIBBON_Y[i + 1] - RIBBON_Y[i]);
      return RIBBON_R[i] + (RIBBON_R[i + 1] - RIBBON_R[i]) * k;
    }
  }
  return RIBBON_R[RIBBON_R.length - 1];
}

const POINT_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 8.5);
    float halo = exp(-d * d * 2.2) * 0.20;
    float a = (core + halo) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor * (0.72 + 0.5 * core), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* -------------------------------------------------------------------------- */
/*  Star dust tree                                                            */
/* -------------------------------------------------------------------------- */

function createTreeParticles(rng) {
  const PER_LAYER = 7300;
  const CROWN = 2600;
  const CORE = 1500;
  const total = PER_LAYER * LAYERS.length + CROWN + CORE;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const phase = new Float32Array(total);
  const speed = new Float32Array(total);
  const kind = new Float32Array(total);

  let idx = 0;
  const write = (x, y, z, c, mul, sz, ph, sp, kd) => {
    pos[idx * 3] = x;
    pos[idx * 3 + 1] = y;
    pos[idx * 3 + 2] = z;
    col[idx * 3] = c.r * mul;
    col[idx * 3 + 1] = c.g * mul;
    col[idx * 3 + 2] = c.b * mul;
    size[idx] = sz;
    phase[idx] = ph;
    speed[idx] = sp;
    kind[idx] = kd;
    idx++;
  };

  for (let li = 0; li < LAYERS.length; li++) {
    const layer = LAYERS[li];
    const B = layer.branches;
    const phases = [];
    for (let b = 0; b < B; b++) {
      phases.push((b / B) * TAU + (rng() - 0.5) * 0.26 + li * 0.57);
    }

    for (let i = 0; i < PER_LAYER; i++) {
      const bi = Math.floor(rng() * B);
      const t = 0.035 + 0.965 * Math.pow(rng(), 0.62);
      const ang = phases[bi] + gauss(rng) * 0.052 + (rng() - 0.5) * 0.1 * (1.25 - t);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const rr = layer.R * t;
      const yTip = layer.y0 - layer.drop * Math.pow(t, 1.55);

      let x = ca * rr;
      let z = sa * rr;
      let y = yTip;

      // Soft needle fuzz around the bough.
      const lat = gauss(rng) * (0.035 + 0.085 * t);
      x += -sa * lat;
      z += ca * lat;
      y += gauss(rng) * (0.022 + 0.036 * t);

      // Secondary twig fans that droop off the main bough.
      if (rng() < 0.33) {
        const sgn = rng() < 0.5 ? -1 : 1;
        const twigLen = (0.17 + 0.44 * rng()) * (0.3 + 0.7 * t) * (layer.R / 2.8);
        const ta = ang + sgn * (0.46 + 0.28 * rng());
        x += Math.cos(ta) * twigLen;
        z += Math.sin(ta) * twigLen;
        y -= twigLen * (0.28 + 0.26 * rng());
        y += gauss(rng) * 0.028;
      }

      // Outer fronds droop; mid-bough lifts slightly.
      y -= Math.pow(t, 3.0) * 0.17 * (0.5 + rng());
      y += Math.sin(t * Math.PI) * 0.06;
      y += Math.sin(ang * 3.0 + t * 6.0 + li) * 0.028;

      const rj = Math.sqrt(x * x + z * z);
      const rn = Math.min(1, rj / layer.R);
      const tip = t > 0.8 || rn > 0.86;
      const roll = rng();
      const big = rng() < 0.03;
      let base;
      let mul;

      if (tip && rng() < 0.52) {
        if (roll < 0.48) base = PAL.gold;
        else if (roll < 0.72) base = PAL.champagne;
        else if (roll < 0.88) base = PAL.rose;
        else if (roll < 0.98) base = PAL.ice;
        else base = PAL.white;
        mul = 0.62 + 0.30 * rng();
      } else if (roll < 0.50) {
        base = PAL.emerald;
        mul = 0.22 + 0.78 * Math.pow(t, 0.72) + 0.10 * rng();
      } else if (roll < 0.72) {
        base = PAL.teal;
        mul = 0.22 + 0.78 * Math.pow(t, 0.72) + 0.10 * rng();
      } else if (roll < 0.78) {
        base = PAL.ice;
        mul = 0.26 + 0.72 * Math.pow(t, 0.72) + 0.10 * rng();
      } else if (roll < 0.91) {
        base = PAL.gold;
        mul = 0.34 + 0.62 * Math.pow(t, 0.72) + 0.10 * rng();
      } else {
        base = PAL.rose;
        mul = 0.38 + 0.56 * Math.pow(t, 0.72) + 0.10 * rng();
      }

      let sz = (0.042 + 0.064 * rng()) * (0.72 + 0.5 * t);
      let kd = tip ? 0.45 : 0.0;
      if (tip) sz *= 1.12;
      if (big) {
        base = roll < 0.08 ? PAL.white : roll < 0.70 ? PAL.gold : roll < 0.84 ? PAL.ice : PAL.rose;
        mul = 0.85 + 0.20 * rng();
        sz = 0.105 + 0.05 * rng();
        kd = 1.0;
      }
      write(x, y, z, base, mul, sz, rng(), 0.7 + rng() * 2.3, kd);
    }
  }

  // The upper crown: a slender spiral spire reaching into the crystal star.
  for (let i = 0; i < CROWN; i++) {
    const h = Math.pow(rng(), 0.86);
    const y = 7.08 + h * 1.99;
    const coneR = 0.82 * Math.pow(Math.max(0, 1 - h * 0.985), 1.12) + 0.015;
    const ang = h * TAU * 2.7 + (rng() - 0.5) * 1.3 + (rng() < 0.5 ? 0 : Math.PI);
    const rr = coneR * (0.34 + 0.66 * Math.sqrt(rng()));
    const fan = (rng() - 0.5) * 0.9;
    let x = Math.cos(ang) * rr + Math.cos(ang + fan) * rng() * 0.16 * (1 - h * 0.55);
    let z = Math.sin(ang) * rr + Math.sin(ang + fan) * rng() * 0.16 * (1 - h * 0.55);
    let yy = y + gauss(rng) * 0.085 - rr * 0.1;

    const roll = rng();
    const big = rng() < 0.04;
    let base;
    let mul;
    if (roll < 0.44) {
      base = PAL.gold;
      mul = 0.62 + 0.30 * rng();
    } else if (roll < 0.62) {
      base = PAL.champagne;
      mul = 0.62 + 0.30 * rng();
    } else if (roll < 0.76) {
      base = PAL.emerald;
      mul = 0.46 + 0.28 * rng();
    } else if (roll < 0.84) {
      base = PAL.rose;
      mul = 0.62 + 0.30 * rng();
    } else if (roll < 0.96) {
      base = PAL.ice;
      mul = 0.58 + 0.30 * rng();
    } else {
      base = PAL.white;
      mul = 0.68 + 0.28 * rng();
    }
    let sz = (0.04 + 0.055 * rng()) * (0.78 + 0.4 * (1 - h));
    let kd = 0.35;
    if (big) {
      base = roll < 0.55 ? PAL.gold : roll < 0.75 ? PAL.champagne : roll < 0.9 ? PAL.white : PAL.ice;
      mul = 0.95 + 0.18 * rng();
      sz = 0.10 + 0.05 * rng();
      kd = 1.0;
    }
    write(x, yy, z, base, mul, sz, rng(), 0.7 + rng() * 2.4, kd);
  }

  // Dense emerald core so the heart of the tree glows without any dark trunk.
  for (let i = 0; i < CORE; i++) {
    const y = 1.05 + Math.pow(rng(), 1.15) * 4.4;
    const maxR = 0.62 * (1 - (y - 1.05) / 7.8) + 0.04;
    const rr = maxR * Math.sqrt(rng());
    const ang = rng() * TAU;
    const roll = rng();
    const base = roll < 0.50 ? PAL.emerald : roll < 0.75 ? PAL.teal : roll < 0.90 ? PAL.gold : PAL.rose;
    const mul = 0.42 + 0.36 * rng() + 0.15 * ((y - 1.05) / 4.4);
    write(
      Math.cos(ang) * rr,
      y + gauss(rng) * 0.05,
      Math.sin(ang) * rr,
      base,
      mul,
      0.05 + 0.045 * rng(),
      rng(),
      0.5 + 1.2 * rng(),
      0.0
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWish: { value: 0 }, uViewport: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      attribute float aKind;
      uniform float uTime;
      uniform float uWish;
      uniform float uViewport;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float y = p.y;
        float swayA = sin(uTime * 0.52 + y * 0.38 + aPhase * 4.0) * 0.016 * (0.35 + y * 0.085);
        float swayB = cos(uTime * 0.44 + y * 0.27 + aPhase * 3.1) * 0.013 * (0.35 + y * 0.085);
        p.x += swayA;
        p.z += swayB;
        float breath = 1.0 + 0.007 * sin(uTime * 0.8 + y * 0.25);
        p.xz *= breath;
        p.y += 0.011 * sin(uTime * 0.68 + aPhase * 6.28318 + y * 0.42);

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.72 + 0.28 * sin(uTime * aSpeed + aPhase * 6.28318);
        float spark = pow(max(sin(uTime * aSpeed * 1.37 + aPhase * 23.0), 0.0), 9.0);
        float breathe = 0.74 + 0.26 * sin(uTime * 0.55 + position.y * 0.35 + aPhase * 3.0);
        vColor = aColor * (0.24 + 0.16 * tw + 0.50 * spark + aKind * 0.45 * tw)
               * (1.0 + uWish * (0.5 + spark * 1.2));
        vAlpha = (0.12 + 0.09 * tw + 0.18 * spark + 0.16 * aKind) * breathe;
        gl_PointSize = aSize * uViewport * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1)
                     * (0.78 + 0.18 * spark + 0.12 * aKind);
        gl_PointSize = clamp(gl_PointSize, 1.0, 34.0);
      }
    `,
    fragmentShader: POINT_FRAG,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return { points, count: total };
}

/* -------------------------------------------------------------------------- */
/*  Rising star dust streams                                                  */
/* -------------------------------------------------------------------------- */

function createRisingDust(rng) {
  const COUNT = 4200;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const speed = new Float32Array(COUNT);
  const drift = new Float32Array(COUNT);

  for (let i = 0; i < COUNT; i++) {
    const layer = LAYERS[Math.floor(rng() * LAYERS.length)];
    const t = 0.6 + 0.4 * rng();
    const ang = rng() * TAU;
    const r = layer.R * t * (0.92 + 0.14 * rng());
    let y = layer.y0 - layer.drop * Math.pow(t, 1.55) - Math.pow(t, 3) * 0.1;
    y += gauss(rng) * 0.09;
    pos[i * 3] = Math.cos(ang) * r;
    pos[i * 3 + 1] = Math.max(0.8, y);
    pos[i * 3 + 2] = Math.sin(ang) * r;

    const roll = rng();
    let c;
    if (roll < 0.40) c = PAL.gold;
    else if (roll < 0.62) c = PAL.champagne;
    else if (roll < 0.78) c = PAL.rose;
    else if (roll < 0.90) c = PAL.emerald;
    else c = PAL.ice;
    const b = 0.46 + 0.30 * rng();
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;

    size[i] = 0.026 + 0.042 * rng();
    phase[i] = rng();
    speed[i] = 0.8 + 0.7 * rng();
    drift[i] = rng();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aDrift', new THREE.BufferAttribute(drift, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWish: { value: 0 }, uViewport: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      attribute float aDrift;
      uniform float uTime;
      uniform float uWish;
      uniform float uViewport;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float life = fract(aPhase + uTime * (0.040 + 0.032 * aSpeed));
        float fade = smoothstep(0.0, 0.14, life) * (1.0 - smoothstep(0.64, 1.0, life));
        float climb = life * (3.2 + aDrift * 3.8);
        float r0 = length(position.xz);
        float ang = atan(position.z, position.x) + uTime * 0.04 + life * (2.1 + aDrift * 2.5);
        float radius = r0 * (0.86 - 0.38 * life) + 0.10 + 0.20 * sin(life * 12.0 + aPhase * 18.0);
        vec3 p = vec3(cos(ang) * radius, position.y + climb, sin(ang) * radius);
        p.x += sin(uTime * 0.7 + aPhase * 33.0 + life * 8.0) * (0.1 + 0.22 * life);
        p.z += cos(uTime * 0.6 + aPhase * 27.0 + life * 7.0) * (0.1 + 0.22 * life);

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.55 + 0.45 * sin(uTime * (1.3 + aSpeed) + aPhase * 31.0);
        vColor = aColor * (0.48 + 0.42 * tw) * (1.0 + uWish * 0.6);
        vAlpha = fade * (0.18 + 0.26 * tw);
        gl_PointSize = aSize * (0.62 + 0.55 * sin(life * 3.14159))
                     * (1.0 + 0.4 * tw) * uViewport * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
        gl_PointSize = clamp(gl_PointSize, 1.0, 20.0);
      }
    `,
    fragmentShader: POINT_FRAG,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return points;
}

/* -------------------------------------------------------------------------- */
/*  Twin spiral ribbons                                                       */
/* -------------------------------------------------------------------------- */

const RIBBON_SEGMENTS = 460;
const RIBBON_TURNS = 3.65;
const RIBBON_Y0 = 0.95;
const RIBBON_Y1 = 8.82;
const RIBBON_WIDTH = 0.22;

function ribbonCenter(t, phase) {
  const y = RIBBON_Y0 + (RIBBON_Y1 - RIBBON_Y0) * t;
  const ang = phase + t * RIBBON_TURNS * TAU;
  const r = envRadius(y) + 0.08 + 0.035 * Math.sin(t * 21.0 + phase * 2.0);
  return { x: Math.cos(ang) * r, y: y + 0.025 * Math.sin(t * 15.0 + phase), z: Math.sin(ang) * r, ang };
}

function createRibbons(rng) {
  const group = new THREE.Group();
  const ribbons = [
    { phase: 0.0, colorA: 0x14e0b4, colorB: 0xffbd5a, uPhase: 0.0, beadA: '#6ff2d2', beadB: '#ffd08a' },
    { phase: Math.PI, colorA: 0xff6f9f, colorB: 0xffd08a, uPhase: 0.42, beadA: '#ff9fbc', beadB: '#ffd9a8' },
  ];

  for (const rb of ribbons) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const center = [];
    for (let i = 0; i <= RIBBON_SEGMENTS; i++) {
      const t = i / RIBBON_SEGMENTS;
      center.push(ribbonCenter(t, rb.phase));
    }
    for (let i = 0; i <= RIBBON_SEGMENTS; i++) {
      const t = i / RIBBON_SEGMENTS;
      const p = center[i];
      const pPrev = center[Math.max(0, i - 1)];
      const pNext = center[Math.min(RIBBON_SEGMENTS, i + 1)];
      const tx = pNext.x - pPrev.x;
      const ty = pNext.y - pPrev.y;
      const tz = pNext.z - pPrev.z;
      // side = tangent x radial (lies mostly vertical, hugging the cone)
      const rx = Math.cos(p.ang);
      const rz = Math.sin(p.ang);
      let sx = ty * rz - tz * 0;
      let sy = tz * rx - tx * rz;
      let sz = tx * 0 - ty * rx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl;
      sy /= sl;
      sz /= sl;
      const hw = RIBBON_WIDTH * 0.5 * (0.85 + 0.15 * Math.sin(t * 9.0));
      positions.push(p.x + sx * hw, p.y + sy * hw, p.z + sz * hw);
      positions.push(p.x - sx * hw, p.y - sy * hw, p.z - sz * hw);
      uvs.push(t, 1.0, t, 0.0);
      if (i < RIBBON_SEGMENTS) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uWish: { value: 0 },
        uPhase: { value: rb.uPhase },
        uColorA: { value: new THREE.Color(rb.colorA) },
        uColorB: { value: new THREE.Color(rb.colorB) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWish;
        uniform float uPhase;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec2 vUv;
        void main() {
          float t = vUv.x;
          float across = vUv.y * 2.0 - 1.0;
          float edge = exp(-across * across * 6.0) * (1.0 - smoothstep(0.5, 1.0, abs(across)));
          float pulseA = pow(0.5 + 0.5 * sin((t * 9.0 - uTime * 1.55 + uPhase) * 6.28318), 4.0);
          float pulseB = pow(0.5 + 0.5 * sin((t * 23.0 - uTime * 3.6 + uPhase * 2.1) * 6.28318), 8.0);
          float streak = 0.64 + 0.36 * sin(t * 210.0 - uTime * 5.0 + across * 2.0 + uPhase * 9.0);
          float shimmer = 0.86 + 0.14 * sin(uTime * 2.3 + t * 37.0 + across * 4.0);
          vec3 col = mix(uColorA, uColorB, clamp(t * 0.85 + 0.15 * across, 0.0, 1.0));
          float energy = 0.32 + pulseA * 0.82 + pulseB * 0.42 + pulseA * across * across * 0.50;
          float alpha = edge * (0.09 + 0.24 * pulseA + 0.09 * pulseB + 0.040 * streak) * shimmer * (1.0 + uWish * 0.55);
          gl_FragColor = vec4(col * energy * streak * (1.0 + uWish * 0.9), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    group.add(mesh);

    // Luminous beads traveling along each ribbon.
    const COUNT = 720;
    const bpos = new Float32Array(COUNT * 3);
    const bcol = new Float32Array(COUNT * 3);
    const bsize = new Float32Array(COUNT);
    const bphase = new Float32Array(COUNT);
    const bt = new Float32Array(COUNT);
    const cA = new THREE.Color(rb.beadA);
    const cB = new THREE.Color(rb.beadB);
    for (let i = 0; i < COUNT; i++) {
      const t = (i + rng()) / COUNT;
      const p = ribbonCenter(t, rb.phase);
      const rr = envRadius(p.y);
      bpos[i * 3] = p.x + (rng() - 0.5) * 0.28;
      bpos[i * 3 + 1] = p.y + (rng() - 0.5) * 0.28;
      bpos[i * 3 + 2] = p.z + (rng() - 0.5) * 0.28;
      const c = cA.clone().lerp(cB, t);
      const bright = 0.46 + rng() * 0.30;
      bcol[i * 3] = c.r * bright;
      bcol[i * 3 + 1] = c.g * bright;
      bcol[i * 3 + 2] = c.b * bright;
      bsize[i] = 0.028 + 0.045 * rng() * rng();
      bphase[i] = rng();
      bt[i] = t;
      void rr;
    }
    const bgeo = new THREE.BufferGeometry();
    bgeo.setAttribute('position', new THREE.BufferAttribute(bpos, 3));
    bgeo.setAttribute('aColor', new THREE.BufferAttribute(bcol, 3));
    bgeo.setAttribute('aSize', new THREE.BufferAttribute(bsize, 1));
    bgeo.setAttribute('aPhase', new THREE.BufferAttribute(bphase, 1));
    bgeo.setAttribute('aT', new THREE.BufferAttribute(bt, 1));
    const bmat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uWish: { value: 0 },
        uViewport: { value: 800 },
        uPhase: { value: rb.uPhase },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aT;
        uniform float uTime;
        uniform float uWish;
        uniform float uViewport;
        uniform float uPhase;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float pulse = pow(0.5 + 0.5 * sin((aT * 9.0 - uTime * 1.55 + uPhase) * 6.28318), 3.0);
          float tw = 0.5 + 0.5 * sin(uTime * 2.8 + aPhase * 37.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * (0.7 + 1.2 * tw) * (1.0 + 0.9 * pulse)
                       * uViewport * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
          gl_PointSize = clamp(gl_PointSize, 1.0, 20.0);
          vColor = aColor * (0.36 + 0.82 * pulse + 0.36 * tw) * (1.0 + uWish * 0.8);
          vAlpha = 0.15 + 0.26 * pulse + 0.09 * tw;
        }
      `,
      fragmentShader: POINT_FRAG,
    });
    const beads = new THREE.Points(bgeo, bmat);
    beads.frustumCulled = false;
    beads.renderOrder = 4;
    group.add(beads);
  }

  return group;
}

/* -------------------------------------------------------------------------- */
/*  Glass nebula baubles                                                      */
/* -------------------------------------------------------------------------- */

function createGlassBaubles(rng, glowTex, nebulaTex) {
  const group = new THREE.Group();
  const baubles = [];
  const tints = ['#9ef3ff', '#c9a6ff', '#ffb5cf', '#ffe0ad', '#9fffe0', '#bcd7ff'];
  const tintColors = tints.map((t) => new THREE.Color(t));
  const COUNT = 16;

  for (let i = 0; i < COUNT; i++) {
    const y = 1.85 + (((i * 5 + 3) % COUNT) / (COUNT - 1)) * 6.2 + (rng() - 0.5) * 0.28;
    const ang = i * 2.39996 + 0.65;
    const r = envRadius(y) + 0.2 + rng() * 0.18;
    const hero = i % 5 === 0;
    const size = hero ? 0.3 + rng() * 0.06 : 0.18 + Math.pow(rng(), 1.4) * 0.09;
    const tint = tintColors[i % tintColors.length];

    const orb = new THREE.Group();
    orb.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: tint.clone(),
      metalness: 0,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.05,
      specularIntensity: 0.8,
      specularColor: tint.clone().lerp(new THREE.Color(0xffffff), 0.45),
      reflectivity: 0.7,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(size, 28, 20), glassMat);
    sphere.renderOrder = 1;
    orb.add(sphere);

    const inner = new THREE.Group();
    const spriteMat = new THREE.SpriteMaterial({
      map: nebulaTex,
      color: tint.clone().lerp(new THREE.Color(0xffffff), 0.25),
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.setScalar(size * 2.9);
    sprite.renderOrder = 2;
    inner.add(sprite);

    const swirlMat = new THREE.MeshBasicMaterial({
      color: tint.clone().multiplyScalar(1.15),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const swirl = new THREE.Mesh(new THREE.TorusGeometry(size * 0.47, size * 0.042, 6, 28), swirlMat);
    swirl.rotation.x = 1.05;
    swirl.rotation.y = i * 0.7;
    swirl.renderOrder = 2;
    inner.add(swirl);

    // Tiny champagne cap ring for a jewellery feel.
    const cap = new THREE.Mesh(
      new THREE.TorusGeometry(size * 0.3, size * 0.045, 6, 20),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xffd28a).multiplyScalar(1.25),
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.y = size * 0.92;
    cap.renderOrder = 2;
    orb.add(cap);

    orb.add(inner);
    group.add(orb);
    baubles.push({
      orb,
      inner,
      swirl,
      sprite,
      baseY: y,
      phase: rng() * TAU,
      spin: (0.1 + rng() * 0.25) * (rng() < 0.5 ? -1 : 1),
      innerSpin: 0.5 + rng() * 0.8,
      size,
      pulsePhase: rng() * TAU,
    });
  }

  void glowTex;
  return { group, baubles };
}

/* -------------------------------------------------------------------------- */
/*  Holographic crystal prisms                                                */
/* -------------------------------------------------------------------------- */

const HOLO_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const HOLO_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uWish;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocal;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(N, V));
    float fres = pow(1.0 - ndv, 2.0);
    float inner = pow(max(ndv, 0.0), 3.0);
    float hue = 0.5 + 0.2 * sin(vLocal.y * 5.0 + vLocal.x * 3.0 + vLocal.z * 2.0 + uTime * 0.24)
              + 0.1 * sin(vLocal.x * 9.0 - vLocal.y * 4.0 - uTime * 0.36);
    vec3 rainbow = 0.55 + 0.45 * cos(6.28318 * (hue + vec3(0.0, 0.33, 0.67)));
    vec3 base = mix(vec3(0.10, 0.55, 0.72), rainbow, 0.72);
    vec3 col = base * (0.20 + 0.58 * inner) + vec3(0.7, 0.92, 1.0) * fres * 0.68;
    float facet = 0.82 + 0.18 * sin(vLocal.y * 14.0 + uTime * 0.8 + vLocal.x * 6.0);
    col *= facet * (1.0 + uWish * 0.8);
    float alpha = clamp((0.09 + 0.34 * fres + 0.12 * inner) * (1.0 + uWish * 0.5), 0.0, 0.78);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createHoloCrystals(rng) {
  const group = new THREE.Group();
  const geos = [
    new THREE.OctahedronGeometry(1, 0),
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.TetrahedronGeometry(1, 0),
  ];
  const holoMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWish: { value: 0 } },
    vertexShader: HOLO_VERT,
    fragmentShader: HOLO_FRAG,
  });
  const edgeMats = [
    new THREE.LineBasicMaterial({ color: new THREE.Color(0xa9f6ff).multiplyScalar(1.1), transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending }),
    new THREE.LineBasicMaterial({ color: new THREE.Color(0xffdfae).multiplyScalar(1.05), transparent: true, opacity: 0.40, depthWrite: false, blending: THREE.AdditiveBlending }),
    new THREE.LineBasicMaterial({ color: new THREE.Color(0xffb4cd).multiplyScalar(1.05), transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending }),
  ];
  const crystals = [];
  const COUNT = 26;

  for (let i = 0; i < COUNT; i++) {
    const y = 1.55 + rng() * 7.05;
    const ang = i * 2.39996 + 0.35 + (rng() - 0.5) * 0.5;
    const r = envRadius(y) + 0.65 + rng() * 1.4;
    const s = 0.085 + Math.pow(rng(), 1.5) * 0.15;
    const gi = Math.floor(rng() * geos.length);
    const holder = new THREE.Group();
    holder.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);

    const mesh = new THREE.Mesh(geos[gi], holoMat);
    mesh.scale.set(s * (0.8 + rng() * 0.5), s * (0.8 + rng() * 0.7), s * (0.8 + rng() * 0.5));
    mesh.renderOrder = 4;
    holder.add(mesh);

    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geos[gi], 1), edgeMats[i % edgeMats.length]);
    edges.scale.copy(mesh.scale);
    edges.renderOrder = 5;
    holder.add(edges);

    holder.rotation.set(rng() * TAU, rng() * TAU, rng() * TAU);
    group.add(holder);
    crystals.push({
      holder,
      mesh,
      baseY: y,
      phase: rng() * TAU,
      amp: 0.08 + rng() * 0.12,
      sx: (rng() - 0.5) * 0.5,
      sy: (rng() - 0.5) * 0.6,
      sz: (rng() - 0.5) * 0.4,
    });
  }

  return { group, crystals };
}

/* -------------------------------------------------------------------------- */
/*  Crystal star, gyroscope orbits, light pillar                              */
/* -------------------------------------------------------------------------- */

function starShape(outer, inner) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createStar(glowTex, flareTex) {
  const starGroup = new THREE.Group();
  starGroup.position.set(0, STAR_Y, 0);

  const starGeo = new THREE.ExtrudeGeometry(starShape(0.72, 0.31), {
    depth: 0.2,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 1,
  });
  starGeo.center();

  const starMat = new THREE.MeshPhysicalMaterial({
    color: 0xfff1d8,
    metalness: 0.08,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.45,
    specularIntensity: 1.0,
    reflectivity: 1.0,
    emissive: 0xffc36b,
    emissiveIntensity: 0.34,
    flatShading: true,
    transparent: true,
    opacity: 0.93,
    depthWrite: false,
  });
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starMesh.renderOrder = 6;
  starGroup.add(starMesh);

  const innerGeo = new THREE.ExtrudeGeometry(starShape(0.46, 0.19), {
    depth: 0.12,
    bevelEnabled: false,
    curveSegments: 1,
  });
  innerGeo.center();
  const innerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfff0cc).multiplyScalar(1.75),
    toneMapped: true,
  });
  const innerStar = new THREE.Mesh(innerGeo, innerMat);
  innerStar.renderOrder = 5;
  starGroup.add(innerStar);

  const haloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xffdfa6,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.set(3.6, 3.6, 1);
  halo.renderOrder = 7;
  starGroup.add(halo);

  const halo2Mat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xa9e8ff,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const halo2 = new THREE.Sprite(halo2Mat);
  halo2.scale.set(7.6, 7.6, 1);
  halo2.renderOrder = 7;
  starGroup.add(halo2);

  // Thin diffraction flare: rotating 4-point star gleam around the crown.
  const flareMat = new THREE.SpriteMaterial({
    map: flareTex,
    color: 0xfff0d2,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    rotation: 0.18,
  });
  const flare = new THREE.Sprite(flareMat);
  flare.scale.set(6.4, 6.4, 1);
  flare.renderOrder = 8;
  starGroup.add(flare);

  const flare2Mat = new THREE.SpriteMaterial({
    map: flareTex,
    color: 0x9fdcff,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    rotation: -0.45,
  });
  const flare2 = new THREE.Sprite(flare2Mat);
  flare2.scale.set(10.5, 10.5, 1);
  flare2.renderOrder = 7;
  starGroup.add(flare2);

  return {
    starGroup, starMesh, innerStar, innerMat, halo, haloMat, halo2, halo2Mat,
    flare, flareMat, flare2, flare2Mat,
  };
}

function createOrbitRings(glowTex) {
  void glowTex;
  const group = new THREE.Group();
  const defs = [
    {
      radius: 1.06, tube: 0.019, colorA: 0xffcf8a, colorB: 0xfff4de, phase: 0.0,
      tiltX: 1.12, tiltZ: 0.36, speed: 0.38, precession: 0.23,
      beacons: 2, beaconColor: 0xffd9a4, beaconSpeed: 0.95, beaconSize: 0.065,
    },
    {
      radius: 1.32, tube: 0.021, colorA: 0x6ff5ff, colorB: 0xd8fbff, phase: 1.7,
      tiltX: 0.62, tiltZ: -0.52, speed: -0.28, precession: -0.19,
      beacons: 3, beaconColor: 0xa6f6ff, beaconSpeed: 1.2, beaconSize: 0.058,
    },
    {
      radius: 1.6, tube: 0.016, colorA: 0xffb1c8, colorB: 0xffe2b2, phase: 3.3,
      tiltX: 1.42, tiltZ: 0.92, speed: 0.21, precession: 0.15,
      beacons: 2, beaconColor: 0xffc8d6, beaconSpeed: 0.72, beaconSize: 0.052,
    },
  ];

  const rings = [];
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const g = new THREE.Group();
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uWish: { value: 0 },
        uPhase: { value: d.phase },
        uColorA: { value: new THREE.Color(d.colorA) },
        uColorB: { value: new THREE.Color(d.colorB) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWish;
        uniform float uPhase;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec2 vUv;
        void main() {
          float flow = pow(0.5 + 0.5 * sin((vUv.x * 3.0 - uTime * 0.85 + uPhase) * 6.28318), 3.0);
          float fine = 0.72 + 0.28 * sin(vUv.x * 62.0 + vUv.y * 6.28318 * 2.0 + uTime * 2.0);
          vec3 col = mix(uColorA, uColorB, 0.5 + 0.5 * sin(vUv.x * 12.566 + uPhase * 3.0));
          float glow = 0.42 + 1.15 * flow;
          gl_FragColor = vec4(col * glow * (1.0 + uWish * 1.1), (0.34 + 0.32 * flow) * fine);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const torus = new THREE.Mesh(new THREE.TorusGeometry(d.radius, d.tube, 8, 220), mat);
    torus.renderOrder = 8;
    g.add(torus);

    const beaconMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(d.beaconColor).multiplyScalar(1.6),
      toneMapped: true,
    });
    const beaconGeo = new THREE.OctahedronGeometry(d.beaconSize, 0);
    const beacons = [];
    for (let b = 0; b < d.beacons; b++) {
      const m = new THREE.Mesh(beaconGeo, beaconMat);
      m.renderOrder = 9;
      g.add(m);
      beacons.push({ mesh: m, offset: (b / d.beacons) * TAU + i * 1.3 });
    }

    group.add(g);
    rings.push({ ...d, group: g, torus, beacons });
  }
  return { group, rings };
}

function createBeams() {
  const group = new THREE.Group();
  const makeMat = (alpha, tintA, tintB) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uWish: { value: 0 },
        uAlpha: { value: alpha },
        uTintA: { value: new THREE.Color(tintA) },
        uTintB: { value: new THREE.Color(tintB) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWish;
        uniform float uAlpha;
        uniform vec3 uTintA;
        uniform vec3 uTintB;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vNormalW);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float facing = abs(dot(N, V));
          float edge = pow(facing, 1.7);
          float vert = smoothstep(0.0, 0.055, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
          float ang = atan(vWorldPos.x, vWorldPos.z);
          float rays = 0.64 + 0.36 * sin(ang * 7.0 + sin(vUv.y * 9.0 - uTime * 0.7) * 2.0 + uTime * 0.25);
          float flicker = 0.82 + 0.18 * sin(uTime * 2.1 + vUv.y * 16.0);
          vec3 col = mix(uTintA, uTintB, smoothstep(0.0, 0.62, vUv.y));
          float a = edge * vert * (0.070 + 0.105 * rays) * flicker * (0.82 + uWish * 0.95) * uAlpha;
          gl_FragColor = vec4(col * (0.80 + uWish * 1.5), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

  const H = 36;
  const wide = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 0.38, H, 56, 1, true), makeMat(1.0, 0xffd9a4, 0x7acbff));
  wide.position.y = STAR_Y + 0.2 + H * 0.5;
  wide.renderOrder = 10;
  group.add(wide);

  const H2 = 42;
  const narrow = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 0.12, H2, 40, 1, true), makeMat(0.85, 0xfff0d2, 0x9fe6ff));
  narrow.position.y = STAR_Y + 0.2 + H2 * 0.5;
  narrow.renderOrder = 10;
  group.add(narrow);

  return { group, mats: [wide.material, narrow.material] };
}

/* -------------------------------------------------------------------------- */
/*  Base, magic circle, gifts                                                 */
/* -------------------------------------------------------------------------- */

const MAGIC_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uWish;
  varying vec2 vLocal;
  float ringLine(float r, float radius, float width) {
    return smoothstep(width, 0.0, abs(r - radius));
  }
  void main() {
    float r = length(vLocal);
    float ang = atan(vLocal.y, vLocal.x);
    float line1 = ringLine(r, 2.36, 0.012) + ringLine(r, 2.24, 0.006);
    float dash = step(0.42, fract(ang / 6.28318 * 48.0 + uTime * 0.012));
    float ticks = dash * smoothstep(0.02, 0.0, abs(r - 2.3)) * 0.8;
    float arcs = ringLine(r, 1.9 + 0.05 * sin(ang * 6.0 + uTime * 0.3), 0.013)
               * (0.35 + 0.65 * step(0.0, sin(ang * 3.0 - uTime * 0.25)));
    float inner = ringLine(r, 1.38, 0.008) + ringLine(r, 0.95, 0.006);
    float spokes = smoothstep(0.016, 0.0, abs(sin(ang * 12.0 + uTime * 0.05)))
                 * smoothstep(1.92, 1.9, r) * smoothstep(1.0, 1.1, r) * 0.18;
    float glyphs = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float ga = ang + fi * 2.094 + uTime * (0.05 + fi * 0.01);
      float gr = 1.62 + 0.08 * sin(ang * 5.0 + fi * 2.0 + uTime * 0.4);
      float gm = smoothstep(0.05, 0.0, abs(r - gr)) * smoothstep(0.45, 0.15, abs(sin(ga * 4.0 + fi * 1.7)));
      glyphs += gm;
    }
    float pulse = 0.62 + 0.38 * sin(uTime * 1.1 - r * 2.0);
    vec3 col = mix(vec3(0.45, 0.9, 1.0), vec3(1.0, 0.8, 0.52), smoothstep(1.2, 2.4, r));
    float alpha = (line1 * 0.85 + ticks * 0.5 + arcs * 0.6 + inner * 0.5 + spokes * 0.5 + glyphs * 0.45) * pulse;
    gl_FragColor = vec4(col * (0.85 + uWish * 1.3), clamp(alpha, 0.0, 0.85));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createBase(rng, brushedTex) {
  const group = new THREE.Group();

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x17202c,
    metalness: 0.95,
    roughness: 0.46,
    roughnessMap: brushedTex,
    envMapIntensity: 1.5,
  });
  const obsMat = new THREE.MeshPhysicalMaterial({
    color: 0x05070c,
    metalness: 0.88,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.9,
  });

  const addCyl = (geo, mat, y) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    group.add(m);
    return m;
  };

  addCyl(new THREE.CylinderGeometry(3.44, 3.58, 0.14, 96, 1), metalMat, 0.07);
  addCyl(new THREE.CylinderGeometry(3.17, 3.44, 0.1, 96, 1), metalMat, 0.19);
  addCyl(new THREE.CylinderGeometry(2.97, 3.17, 0.26, 96, 1), metalMat, 0.36);
  addCyl(new THREE.CylinderGeometry(2.6, 2.74, 0.08, 96, 1), obsMat, 0.525);
  addCyl(new THREE.CylinderGeometry(2.52, 2.6, 0.025, 96, 1), obsMat, 0.57);

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0x8a6a40, metalness: 0.95, roughness: 0.28, envMapIntensity: 1.6,
  });
  const rim1 = addCyl(new THREE.TorusGeometry(3.47, 0.022, 8, 160), brassMat, 0.145);
  rim1.rotation.x = Math.PI / 2;
  const rim2 = addCyl(new THREE.TorusGeometry(3.17, 0.02, 8, 160), brassMat, 0.245);
  rim2.rotation.x = Math.PI / 2;
  const rim3 = addCyl(new THREE.TorusGeometry(2.68, 0.024, 8, 160), brassMat, 0.57);
  rim3.rotation.x = Math.PI / 2;

  const glowRing = (radius, y, hex, tube = 0.017) => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(1.35), toneMapped: true });
    const m = addCyl(new THREE.TorusGeometry(radius, tube, 8, 160), mat, y);
    m.rotation.x = Math.PI / 2;
    return m;
  };
  glowRing(3.3, 0.158, 0x8ff0ff, 0.016);
  glowRing(2.92, 0.495, 0xffd7a0, 0.018);
  glowRing(2.58, 0.612, 0xffb1c8, 0.013);

  // Magic circle on the obsidian top.
  const magicMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWish: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: MAGIC_FRAG,
  });
  const magic = new THREE.Mesh(new THREE.CircleGeometry(2.56, 96), magicMat);
  magic.rotation.x = -Math.PI / 2;
  magic.position.y = 0.612;
  magic.renderOrder = 2;
  group.add(magic);

  // Small jewel beacons around the rim.
  const jewelMats = [
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9ff4ff).multiplyScalar(1.5), toneMapped: true }),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd7a0).multiplyScalar(1.5), toneMapped: true }),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb9d0).multiplyScalar(1.45), toneMapped: true }),
  ];
  const jewelGeo = new THREE.OctahedronGeometry(0.052, 0);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU + 0.1;
    const m = new THREE.Mesh(jewelGeo, jewelMats[i % 3]);
    m.position.set(Math.cos(a) * 2.82, 0.64, Math.sin(a) * 2.82);
    m.scale.y = 1.4;
    group.add(m);
  }

  void rng;
  return { group, magicMat };
}

function createGifts(rng) {
  const group = new THREE.Group();
  const defs = [
    { x: 4.15, z: 1.88, w: 1.18, h: 0.88, d: 1.06, rot: 0.38, body: 0x223450, metal: 0.92, rough: 0.16, ribbon: '#ffb3c8', trim: 0xffd7a0 },
    { x: -4.2, z: 2.02, w: 1.04, h: 0.80, d: 0.98, rot: -0.42, body: 0x0d3d32, metal: 0.78, rough: 0.2, ribbon: '#ffd9a2', trim: 0xffd7a0 },
    { x: 2.98, z: 3.7, w: 0.84, h: 0.64, d: 0.80, rot: 0.15, body: 0x18263a, metal: 0.9, rough: 0.17, ribbon: '#8ff4ff', trim: 0x9ff4ff },
    { x: -2.92, z: 3.56, w: 0.94, h: 0.68, d: 0.84, rot: 0.28, body: 0x3a1826, metal: 0.86, rough: 0.17, ribbon: '#ffe2ad', trim: 0xffd7a0 },
    { x: -4.74, z: -0.72, w: 1.08, h: 0.94, d: 0.98, rot: 0.92, body: 0x1d2c40, metal: 0.92, rough: 0.15, ribbon: '#8ff4ff', trim: 0x9ff4ff },
    { x: 4.68, z: -0.94, w: 0.94, h: 0.72, d: 0.94, rot: -0.72, body: 0x0e3a30, metal: 0.8, rough: 0.2, ribbon: '#ffaec6', trim: 0xffb8d0 },
  ];

  for (const d of defs) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: d.body,
      metalness: d.metal,
      roughness: d.rough,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 2.0,
    });
    const ribbonColor = new THREE.Color(d.ribbon);
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: ribbonColor,
      metalness: 0.3,
      roughness: 0.3,
      emissive: ribbonColor.clone().multiplyScalar(0.6),
      emissiveIntensity: 0.9,
      envMapIntensity: 1.3,
    });
    const trimMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(d.trim).multiplyScalar(1.1),
      transparent: true,
      opacity: 0.5,
    });

    const boxGeo = new THREE.BoxGeometry(d.w, d.h, d.d);
    const box = new THREE.Mesh(boxGeo, bodyMat);
    box.position.y = 0.03 + d.h * 0.5;
    g.add(box);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), trimMat);
    edges.position.copy(box.position);
    g.add(edges);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.05, d.h * 0.14, d.d + 0.05), bodyMat);
    lid.position.y = 0.03 + d.h * 0.95;
    g.add(lid);

    const rw = Math.max(0.09, d.w * 0.155);
    const rd = Math.max(0.09, d.d * 0.155);
    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(rw, d.h + 0.03, d.d + 0.018), ribbonMat);
    rib1.position.y = 0.03 + d.h * 0.5;
    const rib2 = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.018, d.h + 0.03, rw), ribbonMat);
    rib2.position.y = 0.03 + d.h * 0.5;
    const ribD = new THREE.Mesh(new THREE.BoxGeometry(rw, d.h + 0.03, rd * 2.1), ribbonMat);
    void ribD;
    g.add(rib1, rib2);

    // Bow loops laid on the lid.
    const bowGeo = new THREE.TorusGeometry(rw * 1.1, rw * 0.32, 8, 20);
    for (const sgn of [-1, 1]) {
      const loop = new THREE.Mesh(bowGeo, ribbonMat);
      loop.rotation.x = Math.PI / 2;
      loop.rotation.z = sgn * 0.28;
      loop.position.set(sgn * rw * 1.0, 0.03 + d.h + 0.065, 0);
      g.add(loop);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(rw * 0.46, 12, 10), ribbonMat);
    knot.position.set(0, 0.03 + d.h + 0.08, 0);
    g.add(knot);

    g.position.set(d.x, 0.02, d.z);
    g.rotation.y = d.rot;
    group.add(g);
    void rng;
  }

  return group;
}

/* -------------------------------------------------------------------------- */
/*  Ground mist, snow, wish burst                                             */
/* -------------------------------------------------------------------------- */

function createMist(rng) {
  const COUNT = 1350;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const drift = new Float32Array(COUNT);
  const palette = [PAL.teal, PAL.ice, PAL.gold, PAL.emerald, PAL.rose, PAL.champagne];
  for (let i = 0; i < COUNT; i++) {
    const ang = rng() * TAU;
    const r = 2.7 + Math.pow(rng(), 0.72) * 7.0;
    pos[i * 3] = Math.cos(ang) * r;
    pos[i * 3 + 1] = 0.05 + Math.pow(rng(), 1.4) * 0.65;
    pos[i * 3 + 2] = Math.sin(ang) * r;
    const roll = rng();
    const c = roll < 0.34 ? PAL.teal : roll < 0.6 ? PAL.ice : roll < 0.78 ? PAL.gold : roll < 0.9 ? PAL.emerald : palette[4 + Math.floor(rng() * 2)];
    const b = 0.75 + rng() * 0.5;
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;
    size[i] = 0.32 + Math.pow(rng(), 1.3) * 0.8;
    phase[i] = rng();
    drift[i] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aDrift', new THREE.BufferAttribute(drift, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWish: { value: 0 }, uViewport: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aDrift;
      uniform float uTime;
      uniform float uWish;
      uniform float uViewport;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float ang = atan(position.z, position.x) + uTime * (0.024 + aDrift * 0.05);
        float rad = length(position.xz) + sin(uTime * 0.2 + aPhase * 6.28318) * 0.34;
        vec3 p = vec3(cos(ang) * rad, position.y + 0.11 * sin(uTime * 0.5 + aPhase * 12.0), sin(ang) * rad);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.6 + 0.4 * sin(uTime * 0.8 + aPhase * 17.0);
        vColor = aColor * (0.8 + 0.5 * tw) * (1.0 + uWish * 0.6);
        vAlpha = (0.034 + 0.034 * tw) * smoothstep(12.0, 4.0, rad) * smoothstep(2.0, 3.2, rad);
        gl_PointSize = aSize * (0.85 + 0.25 * tw) * uViewport * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
        gl_PointSize = clamp(gl_PointSize, 2.0, 280.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 2.8) * (1.0 - smoothstep(0.82, 1.0, d)) * vAlpha;
        if (a < 0.002) discard;
        gl_FragColor = vec4(vColor * 0.9, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return points;
}

function createSnow(rng) {
  const COUNT = 1300;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const speed = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const ang = rng() * TAU;
    const r = Math.sqrt(rng()) * 34;
    pos[i * 3] = Math.cos(ang) * r;
    pos[i * 3 + 1] = rng() * 24;
    pos[i * 3 + 2] = Math.sin(ang) * r;
    const c = rng() < 0.7 ? PAL.ice : rng() < 0.5 ? PAL.white : PAL.rose;
    const b = 0.85 + rng() * 0.35;
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;
    size[i] = 0.026 + 0.052 * rng();
    phase[i] = rng();
    speed[i] = 0.55 + rng() * 0.7;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWish: { value: 0 }, uViewport: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      uniform float uTime;
      uniform float uWish;
      uniform float uViewport;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float y = mod(position.y - uTime * aSpeed, 24.0);
        float x = position.x + sin(uTime * 0.32 + aPhase * 6.28318) * 0.9;
        float z = position.z + cos(uTime * 0.27 + aPhase * 5.0) * 0.7;
        vec3 p = vec3(x, y, z);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.6 + 0.4 * sin(uTime * 1.7 + aPhase * 23.0);
        vAlpha = smoothstep(0.0, 1.5, y) * (1.0 - smoothstep(20.0, 24.0, y)) * (0.18 + 0.22 * tw) * (1.0 + uWish * 0.4);
        vColor = aColor * (0.9 + 0.35 * tw);
        gl_PointSize = aSize * (0.8 + 0.3 * tw) * uViewport * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
        gl_PointSize = clamp(gl_PointSize, 1.0, 16.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 5.0) * (1.0 - smoothstep(0.7, 1.0, d)) * vAlpha;
        gl_FragColor = vec4(vColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return points;
}

function createBokeh(rng) {
  const COUNT = 120;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const drift = new Float32Array(COUNT);
  const palette = [PAL.gold, PAL.champagne, PAL.ice, PAL.rose, PAL.white, PAL.teal];
  for (let i = 0; i < COUNT; i++) {
    const ang = rng() * TAU;
    const r = 4.2 + Math.pow(rng(), 0.8) * 14.5;
    pos[i * 3] = Math.cos(ang) * r;
    pos[i * 3 + 1] = rng() * 13;
    pos[i * 3 + 2] = Math.sin(ang) * r;
    const c = palette[Math.floor(rng() * palette.length)];
    const b = 0.7 + rng() * 0.6;
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;
    size[i] = 0.3 + Math.pow(rng(), 1.6) * 0.85;
    phase[i] = rng();
    drift[i] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aDrift', new THREE.BufferAttribute(drift, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uWish: { value: 0 }, uViewport: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aDrift;
      uniform float uTime;
      uniform float uWish;
      uniform float uViewport;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float ang = atan(position.z, position.x) + uTime * (0.022 + aDrift * 0.04);
        float rad = length(position.xz) + sin(uTime * 0.19 + aPhase * 6.28318) * 0.7;
        float y = mod(position.y + uTime * (0.1 + aDrift * 0.2), 13.0);
        vec3 p = vec3(cos(ang) * rad, y, sin(ang) * rad);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.55 + 0.45 * sin(uTime * 0.7 + aPhase * 23.0);
        float fade = smoothstep(0.0, 2.0, y) * (1.0 - smoothstep(10.5, 13.0, y));
        vColor = aColor * (0.9 + 0.5 * tw) * (1.0 + uWish * 0.5);
        vAlpha = (0.028 + 0.05 * tw) * fade * (1.0 + uWish * 0.5);
        gl_PointSize = aSize * (0.85 + 0.3 * tw) * uViewport * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
        gl_PointSize = clamp(gl_PointSize, 4.0, 150.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 2.4) * (1.0 - smoothstep(0.72, 1.0, d)) * vAlpha;
        if (a < 0.002) discard;
        gl_FragColor = vec4(vColor * 0.9, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return points;
}

function createWishBurst(rng) {
  const COUNT = 900;
  const pos = new Float32Array(COUNT * 3);
  const dir = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const speed = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const drift = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    pos[i * 3] = (rng() - 0.5) * 0.25;
    pos[i * 3 + 1] = STAR_Y + 0.1 + (rng() - 0.5) * 0.25;
    pos[i * 3 + 2] = (rng() - 0.5) * 0.25;
    let dx = rng() * 2 - 1;
    let dy = rng() * 2 - 1;
    let dz = rng() * 2 - 1;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    dy = dy * 0.9 + 0.38;
    const ly = Math.hypot(dx, dy, dz) || 1;
    dir[i * 3] = dx / ly;
    dir[i * 3 + 1] = dy / ly;
    dir[i * 3 + 2] = dz / ly;
    const roll = rng();
    const c = roll < 0.4 ? PAL.gold : roll < 0.58 ? PAL.champagne : roll < 0.76 ? PAL.ice : roll < 0.88 ? PAL.white : roll < 0.95 ? PAL.rose : PAL.emerald;
    const b = 1.0 + rng() * 0.6;
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;
    size[i] = 0.045 + 0.085 * rng();
    speed[i] = 2.0 + 6.8 * rng();
    phase[i] = rng();
    drift[i] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aDrift', new THREE.BufferAttribute(drift, 1));
  const uniforms = {
    uTime: { value: 0 },
    uWishT: { value: 0 },
    uWishActive: { value: 0 },
    uViewport: { value: 800 },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aDir;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aSpeed;
      attribute float aPhase;
      attribute float aDrift;
      uniform float uTime;
      uniform float uWishT;
      uniform float uWishActive;
      uniform float uViewport;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float t = uWishT;
        float life = clamp(t / (2.9 + aPhase * 2.4), 0.0, 1.0);
        float drag = 1.0 - exp(-t * (0.78 + aPhase * 0.45));
        vec3 dir = normalize(aDir);
        vec3 p = position + dir * (aSpeed * drag * 3.7);
        float sw = t * (0.9 + aDrift * 0.8);
        float horiz = atan(dir.z, dir.x);
        p.x += sin(horiz + sw * 2.4 + aPhase * 6.0) * 0.95 * drag;
        p.z += cos(horiz + sw * 2.4 + aPhase * 6.0) * 0.95 * drag;
        p.y -= t * t * 0.33 * (0.5 + aPhase);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.64 + 0.36 * sin(uTime * 3.1 + aPhase * 41.0);
        float fade = (1.0 - smoothstep(0.52, 1.0, life)) * smoothstep(0.0, 0.045, t);
        vAlpha = uWishActive * fade * (0.5 + 0.5 * tw);
        vColor = aColor * (0.85 + 0.7 * tw) * uWishActive;
        gl_PointSize = aSize * (0.68 + 0.55 * (1.0 - life))
                     * (0.9 + 0.25 * tw) * uViewport * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
        gl_PointSize = clamp(gl_PointSize, 1.0, 36.0);
      }
    `,
    fragmentShader: POINT_FRAG,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 12;
  return { points, uniforms };
}

/* -------------------------------------------------------------------------- */
/*  World assembly                                                            */
/* -------------------------------------------------------------------------- */

export function createWorld(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x02050c);

  const U = {
    time: { value: 0 },
    wish: { value: 0 },
    viewport: { value: 800 },
    dpr: { value: 1 },
  };

  const env = buildEnvironment(renderer, scene, U);
  const rng = mulberry32(0x5eedc0de);
  const glowTex = makeGlowTexture();
  const flareTex = makeFlareTexture();
  const nebulaTex = makeNebulaTexture();
  const brushedTex = makeBrushedTexture();

  /* ----------------------------- Lights ---------------------------------- */
  const hemi = new THREE.HemisphereLight(0x86b4ff, 0x081220, 0.32);
  scene.add(hemi);

  const moonLight = new THREE.DirectionalLight(0x9cc4ff, 1.05);
  moonLight.position.copy(env.moonDir).multiplyScalar(80).add(new THREE.Vector3(0, 20, 0));
  scene.add(moonLight);

  const fillLight = new THREE.DirectionalLight(0xffe4c2, 0.24);
  fillLight.position.set(7, 9, 15);
  scene.add(fillLight);

  const starLight = new THREE.PointLight(0xffd69c, 58, 36, 2);
  starLight.position.set(0, STAR_Y + 0.1, 0);
  scene.add(starLight);

  const emeraldLight = new THREE.PointLight(0x3fe8c2, 28, 22, 2);
  emeraldLight.position.set(0.5, 4.3, 3.2);
  scene.add(emeraldLight);

  const roseLight = new THREE.PointLight(0xff9ab4, 18, 16, 2);
  roseLight.position.set(-3.2, 1.7, 3.0);
  scene.add(roseLight);

  /* --------------------------- Tree particles ---------------------------- */
  const tree = createTreeParticles(rng);
  tree.points.material.uniforms.uTime = U.time;
  tree.points.material.uniforms.uWish = U.wish;
  tree.points.material.uniforms.uViewport = U.viewport;
  scene.add(tree.points);

  const rising = createRisingDust(rng);
  rising.material.uniforms.uTime = U.time;
  rising.material.uniforms.uWish = U.wish;
  rising.material.uniforms.uViewport = U.viewport;
  scene.add(rising);

  /* ------------------------------ Ribbons -------------------------------- */
  const ribbons = createRibbons(rng);
  ribbons.traverse((o) => {
    if (o.material && o.material.uniforms) {
      const u = o.material.uniforms;
      u.uTime = U.time;
      u.uWish = U.wish;
      if (u.uViewport) u.uViewport = U.viewport;
    }
  });
  scene.add(ribbons);

  /* --------------------------- Glass baubles ----------------------------- */
  const glass = createGlassBaubles(rng, glowTex, nebulaTex);
  scene.add(glass.group);

  /* -------------------------- Holographic crystals ----------------------- */
  const holo = createHoloCrystals(rng);
  holo.group.traverse((o) => {
    if (o.material && o.material.uniforms) {
      o.material.uniforms.uTime = U.time;
      o.material.uniforms.uWish = U.wish;
    }
  });
  scene.add(holo.group);

  /* ------------------------------ Star ----------------------------------- */
  const star = createStar(glowTex, flareTex);
  scene.add(star.starGroup);

  const orbits = createOrbitRings(glowTex);
  orbits.rings.forEach((r) => {
    r.torus.material.uniforms.uTime = U.time;
    r.torus.material.uniforms.uWish = U.wish;
    r.group.position.copy(star.starGroup.position);
  });
  scene.add(orbits.group);

  const beams = createBeams();
  beams.mats.forEach((m) => {
    m.uniforms.uTime = U.time;
    m.uniforms.uWish = U.wish;
  });
  scene.add(beams.group);

  /* ------------------------- Base, gifts, trunk -------------------------- */
  const base = createBase(rng, brushedTex);
  base.magicMat.uniforms.uTime = U.time;
  base.magicMat.uniforms.uWish = U.wish;
  scene.add(base.group);

  const gifts = createGifts(rng);
  scene.add(gifts);

  /* ------------------------------ Atmosphere ----------------------------- */
  const mist = createMist(rng);
  mist.material.uniforms.uTime = U.time;
  mist.material.uniforms.uWish = U.wish;
  mist.material.uniforms.uViewport = U.viewport;
  scene.add(mist);

  const snow = createSnow(rng);
  snow.material.uniforms.uTime = U.time;
  snow.material.uniforms.uWish = U.wish;
  snow.material.uniforms.uViewport = U.viewport;
  scene.add(snow);

  const bokeh = createBokeh(rng);
  bokeh.material.uniforms.uTime = U.time;
  bokeh.material.uniforms.uWish = U.wish;
  bokeh.material.uniforms.uViewport = U.viewport;
  scene.add(bokeh);

  const wish = createWishBurst(rng);
  wish.uniforms.uTime = U.time;
  wish.uniforms.uViewport = U.viewport;
  scene.add(wish.points);

  env.lakeUniforms.uTime = U.time;
  env.lakeUniforms.uWish = U.wish;

  const mirrorCamera = new THREE.PerspectiveCamera(40, 1, 0.2, 900);

  /* ------------------------------ Update --------------------------------- */
  let wishT = -1;
  let wishPulse = 0;

  function triggerWish() {
    wishT = 0;
    wishPulse = 1;
    wish.uniforms.uWishActive.value = 1;
    wish.uniforms.uWishT.value = 0;
  }

  function update(t, dt) {
    U.time.value = t;

    if (wishT >= 0) {
      wishT += dt;
      if (wishT > 6.6) {
        wishT = -1;
        wish.uniforms.uWishActive.value = 0;
      } else {
        wish.uniforms.uWishT.value = wishT;
      }
    }
    wishPulse *= Math.exp(-dt * 0.72);
    if (wishPulse < 0.0005) wishPulse = 0;
    U.wish.value = wishPulse;

    // Star, rings and beacons.
    const bob = Math.sin(t * 0.9) * 0.035;
    star.starGroup.position.y = STAR_Y + bob;
    star.starMesh.rotation.y = t * 0.32;
    star.starMesh.rotation.x = 0.05 + Math.sin(t * 0.5) * 0.04;
    star.innerStar.rotation.z = t * 0.14;
    const innerPulse = 1.0 + 0.06 * Math.sin(t * 2.3) + wishPulse * 0.14;
    star.innerStar.scale.setScalar(innerPulse);
    star.halo.scale.setScalar(3.6 + 0.3 * Math.sin(t * 1.7) + wishPulse * 2.0);
    star.halo2.scale.setScalar(7.6 + 0.45 * Math.sin(t * 1.1 + 1.0) + wishPulse * 2.8);
    star.haloMat.opacity = 0.32 + 0.07 * Math.sin(t * 1.9) + wishPulse * 0.22;
    star.halo2Mat.opacity = 0.13 + 0.035 * Math.sin(t * 1.3) + wishPulse * 0.12;
    star.flare.scale.setScalar(6.4 + 0.5 * Math.sin(t * 1.35) + wishPulse * 2.4);
    star.flareMat.opacity = 0.46 + 0.14 * Math.sin(t * 1.55) + wishPulse * 0.26;
    star.flareMat.rotation = 0.18 + t * 0.045;
    star.flare2.scale.setScalar(10.5 + 0.8 * Math.sin(t * 1.05 + 1.2) + wishPulse * 3.0);
    star.flare2Mat.opacity = 0.2 + 0.07 * Math.sin(t * 1.2 + 0.6) + wishPulse * 0.14;
    star.flare2Mat.rotation = -0.45 - t * 0.028;

    for (const r of orbits.rings) {
      r.group.position.copy(star.starGroup.position);
      r.group.rotation.set(
        r.tiltX + Math.sin(t * r.precession + r.phase) * 0.14,
        r.phase + t * r.speed * (1.0 + wishPulse * 1.6),
        r.tiltZ + Math.cos(t * r.precession * 0.8 + r.phase) * 0.12
      );
      for (const b of r.beacons) {
        const a = t * r.beaconSpeed + b.offset;
        b.mesh.position.set(Math.cos(a) * r.radius, Math.sin(a) * r.radius, 0);
        b.mesh.rotation.y = t * 1.8 + b.offset;
        b.mesh.rotation.x = t * 1.3;
      }
    }

    // Glass nebula baubles drift and slowly spin.
    for (const b of glass.baubles) {
      b.orb.position.y = b.baseY + Math.sin(t * 0.62 + b.phase) * 0.085;
      b.orb.rotation.y = t * b.spin;
      b.inner.rotation.y = -t * b.innerSpin * 1.5;
      b.inner.rotation.x = Math.sin(t * 0.5 + b.phase) * 0.55;
      b.swirl.rotation.z = t * b.innerSpin;
      const pulse = 1.0 + 0.055 * Math.sin(t * 1.4 + b.pulsePhase) + wishPulse * 0.1;
      b.inner.scale.setScalar(pulse);
    }

    // Crystals tumble and float.
    for (const c of holo.crystals) {
      c.holder.position.y = c.baseY + Math.sin(t * 0.68 + c.phase) * c.amp;
      c.holder.rotation.x += dt * c.sx * (1.0 + wishPulse * 1.2);
      c.holder.rotation.y += dt * c.sy * (1.0 + wishPulse * 1.2);
      c.holder.rotation.z += dt * c.sz;
    }

    // Lights breathe with the tree.
    starLight.position.set(0, star.starGroup.position.y + 0.1, 0);
    starLight.intensity = 55 + 12 * Math.sin(t * 2.1) + 5 * Math.sin(t * 5.3) + wishPulse * 120;
    emeraldLight.intensity = 25 + 4 * Math.sin(t * 1.3) + wishPulse * 14;
    roseLight.intensity = 16 + 3 * Math.sin(t * 1.1 + 1.0) + wishPulse * 8;

    env.planet.rotation.y += dt * 0.02;
    env.moon.rotation.y += dt * 0.006;
  }

  function setViewportMetrics(dpr, viewportHeight) {
    U.dpr.value = dpr;
    U.viewport.value = viewportHeight;
  }

  function setReflection(texture, width, height) {
    env.lakeUniforms.uReflection.value = texture;
    env.lakeUniforms.uRes.value.set(width, height);
  }

  function layoutSky(aspect) {
    env.layoutSky(aspect);
  }

  function alignSky(camera, target) {
    env.alignSky(camera, target);
  }

  return {
    scene,
    update,
    triggerWish,
    setViewportMetrics,
    setReflection,
    layoutSky,
    alignSky,
    mirrorCamera,
    lake: env.lake,
    env,
    starY: STAR_Y,
    counts: { tree: tree.count, rising: 4200, crystals: holo.crystals.length, baubles: glass.baubles.length },
  };
}
