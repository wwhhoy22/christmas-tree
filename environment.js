import * as THREE from './three.module.js';

export const TAU = Math.PI * 2;

/* -------------------------------------------------------------------------- */
/*  Deterministic randomness & JS noise (for mountains / particles)           */
/* -------------------------------------------------------------------------- */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gauss(rng) {
  // Approximate standard normal (sum of 4 uniforms, variance normalised).
  return (rng() + rng() + rng() + rng() - 2) * 1.7320508;
}

function hash2(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7 + 13.37) * 43758.5453123;
  return v - Math.floor(v);
}

export function noise2JS(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbmJS(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2JS(x * f + i * 17.3, y * f - i * 9.1);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

export function ridgedJS(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    let n = noise2JS(x * f + i * 11.7, y * f + i * 5.3);
    n = 1 - Math.abs(n * 2 - 1);
    n *= n;
    sum += amp * n;
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

/* -------------------------------------------------------------------------- */
/*  Canvas textures                                                           */
/* -------------------------------------------------------------------------- */

export function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.14, 'rgba(255,255,255,0.86)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.36)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.09)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function makeFlareTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'lighter';

  // Soft core glow.
  const core = ctx.createRadialGradient(128, 128, 0, 128, 128, 70);
  core.addColorStop(0.0, 'rgba(255,246,228,0.95)');
  core.addColorStop(0.18, 'rgba(255,228,186,0.55)');
  core.addColorStop(0.5, 'rgba(255,206,150,0.12)');
  core.addColorStop(1.0, 'rgba(255,206,150,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, 256, 256);

  // Four-point diffraction spikes, thin and tapering.
  const spike = (angle, len, width, strength) => {
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0.0, 'rgba(255,220,180,0)');
    g.addColorStop(0.38, 'rgba(255,232,200,' + (strength * 0.22) + ')');
    g.addColorStop(0.5, 'rgba(255,250,240,' + strength + ')');
    g.addColorStop(0.62, 'rgba(255,232,200,' + (strength * 0.22) + ')');
    g.addColorStop(1.0, 'rgba(255,220,180,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -width, len, 0);
    ctx.quadraticCurveTo(0, width, -len, 0);
    ctx.fill();
    ctx.restore();
  };
  spike(0, 126, 3.2, 0.62);
  spike(Math.PI / 2, 118, 3.0, 0.54);
  spike(Math.PI / 4, 62, 1.8, 0.26);
  spike(-Math.PI / 4, 62, 1.8, 0.26);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function makeNebulaTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'lighter';

  const blob = (x, y, r, color, alpha) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color.replace('A', String(alpha)));
    g.addColorStop(0.45, color.replace('A', String(alpha * 0.45)));
    g.addColorStop(1, color.replace('A', '0'));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  };

  // Soft nebula clouds in cyan, violet, rose and champagne gold.
  blob(128, 132, 100, 'rgba(70,220,255,A)', 0.26);
  blob(98, 112, 78, 'rgba(120,90,255,A)', 0.34);
  blob(158, 146, 74, 'rgba(255,120,170,A)', 0.3);
  blob(132, 96, 56, 'rgba(255,206,140,A)', 0.34);
  blob(88, 156, 52, 'rgba(90,255,205,A)', 0.28);
  blob(168, 108, 42, 'rgba(255,240,220,A)', 0.3);
  blob(128, 130, 26, 'rgba(255,250,240,A)', 0.5);

  // Fine luminous filaments.
  ctx.globalAlpha = 0.34;
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(190,245,255,0.65)' : 'rgba(255,215,170,0.6)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const r0 = 22 + i * 8;
    for (let a = 0; a <= 60; a++) {
      const th = (a / 60) * TAU * 1.4 + i * 0.7;
      const rr = r0 + Math.sin(a * 0.27 + i) * 10;
      const x = 128 + Math.cos(th) * rr;
      const y = 132 + Math.sin(th) * rr * 0.82;
      if (a === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Subtle vignette so the sprite dissolves into the glass sphere.
  const vig = ctx.createRadialGradient(128, 128, 70, 128, 128, 128);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.9)');
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function makeBrushedTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#666';
  ctx.fillRect(0, 0, 512, 128);
  const rng = mulberry32(7781);
  for (let y = 0; y < 128; y++) {
    const v = 70 + Math.floor(rng() * 95);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.3 + rng() * 0.4})`;
    ctx.fillRect(0, y, 512, 1);
    if (rng() < 0.3) {
      ctx.fillStyle = 'rgba(230,230,230,0.16)';
      ctx.fillRect(0, y, 512, 1);
    }
  }
  for (let i = 0; i < 90; i++) {
    const x = rng() * 512;
    const v = 40 + Math.floor(rng() * 150);
    ctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
    ctx.fillRect(x, 0, 1 + rng() * 3, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

/* -------------------------------------------------------------------------- */
/*  Shared GLSL helpers                                                       */
/* -------------------------------------------------------------------------- */

const GLSL_NOISE2 = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 hash22(vec2 p) {
  vec2 q = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(q) * 43758.5453123);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    s += a * noise2(p);
    p = m * p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s / 0.96875;
}
float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    s += a * noise2(p);
    p = m * p * 2.03 + vec2(7.3, 3.9);
    a *= 0.5;
  }
  return s / 0.875;
}
`;

/* -------------------------------------------------------------------------- */
/*  PMREM environment (procedural studio of aurora lights)                    */
/* -------------------------------------------------------------------------- */

function createEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(60, 32, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y * 0.5 + 0.5;
        vec3 low = vec3(0.010, 0.026, 0.052);
        vec3 mid = vec3(0.032, 0.062, 0.118);
        vec3 top = vec3(0.004, 0.007, 0.018);
        vec3 col = mix(low, mid, smoothstep(0.18, 0.62, h));
        col = mix(col, top, smoothstep(0.62, 1.0, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  env.add(new THREE.Mesh(domeGeo, domeMat));

  const blobGeo = new THREE.SphereGeometry(1, 16, 12);
  const blobs = [
    { p: [8, 5, 3], s: 4.6, c: 0x2effc1, k: 3.0 },
    { p: [-9, 4, 2], s: 3.8, c: 0xffc978, k: 2.8 },
    { p: [0, 9, -7], s: 4.2, c: 0x6c86ff, k: 2.3 },
    { p: [4, -4, 8], s: 3.4, c: 0xff8fae, k: 1.8 },
    { p: [-6, 8, -6], s: 3.4, c: 0x7a4bff, k: 2.1 },
    { p: [0, 12, 0], s: 2.4, c: 0xfff2d8, k: 4.6 },
    { p: [11, 0, -7], s: 2.8, c: 0x39b7ff, k: 1.9 },
    { p: [-12, 1, -3], s: 2.6, c: 0xffe6bd, k: 1.8 },
    { p: [0, 2, 12], s: 3.2, c: 0x6ef7ff, k: 1.5 },
  ];
  for (const b of blobs) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(b.c).multiplyScalar(b.k),
      toneMapped: false,
    });
    const m = new THREE.Mesh(blobGeo, mat);
    m.position.set(b.p[0], b.p[1], b.p[2]);
    m.scale.setScalar(b.s);
    env.add(m);
  }

  const rt = pmrem.fromScene(env, 0.035, 0.1, 100);
  env.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  pmrem.dispose();
  return rt.texture;
}

/* -------------------------------------------------------------------------- */
/*  Sky: aurora dome, stars, moon, ringed gas giant                           */
/* -------------------------------------------------------------------------- */

function skyDir(azDeg, elDeg) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const ce = Math.cos(el);
  return new THREE.Vector3(Math.sin(az) * ce, Math.sin(el), -Math.cos(az) * ce);
}

function createSky(U) {
  const geo = new THREE.SphereGeometry(250, 72, 46);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: { uTime: U.time },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vDir;
      ${GLSL_NOISE2}
      void main() {
        vec3 d = normalize(vDir);
        float el = d.y;
        float az = atan(d.x, -d.z);

        vec3 zen = vec3(0.0014, 0.0034, 0.018);
        vec3 mid = vec3(0.005, 0.016, 0.050);
        vec3 hor = vec3(0.012, 0.048, 0.084);
        vec3 col = mix(hor, mid, smoothstep(-0.03, 0.30, el));
        col = mix(col, zen, smoothstep(0.22, 0.84, el));

        // Violet band just above the horizon.
        col += vec3(0.070, 0.028, 0.155) * exp(-max(el, 0.0) * 6.5) * (0.35 + 0.3 * sin(az * 2.2 + 1.3));

        // High-altitude nebula dust.
        float n1 = fbm2(vec2(az * 2.1 + 3.0, el * 3.2 + 1.0));
        col += vec3(0.055, 0.095, 0.23) * pow(n1, 2.2) * smoothstep(0.05, 0.65, el) * 0.42;
        float n2 = fbm2(vec2(az * 3.4 - 1.4, el * 5.1 + 8.0));
        col += vec3(0.12, 0.042, 0.20) * pow(n2, 3.0) * smoothstep(0.2, 0.8, el) * 0.32;

        // Aurora borealis: four layered curtains with vertical ray structure,
        // from emerald low, through cyan, to a rose-violet crown.
        vec3 aurora = vec3(0.0);
        for (int i = 0; i < 4; i++) {
          float fi = float(i);
          float w1 = sin(az * (1.45 + fi * 0.36) + uTime * (0.042 + fi * 0.012) + fi * 1.9 + el * 2.4);
          float w2 = sin(az * (3.5 - fi * 0.30) - uTime * (0.075 + fi * 0.011) + fi * 3.1);
          float h0 = 0.078 + fi * 0.055 + 0.066 * w1 + 0.036 * w2;
          float ribbonField = fbm2(vec2(az * 1.40 + fi * 5.1 + uTime * 0.018, fi * 2.6 + 1.0 + el * 0.8));
          float ribbon = smoothstep(0.24, 0.72, ribbonField);
          float vert = smoothstep(h0, h0 + 0.028, el) * exp(-max(el - h0, 0.0) * (3.6 + fi * 0.55));
          float rays = fbm2(vec2(az * 15.0 + fi * 7.0 + uTime * 0.034, el * 2.2 - uTime * 0.022));
          rays = pow(clamp(rays * 1.30, 0.0, 1.0), 2.0);
          float folds = 0.50 + 0.50 * sin(az * 5.7 + ribbonField * 5.4 + fi * 2.0 + uTime * 0.055);
          float intens = vert * mix(0.62, 1.0, ribbon) * (0.05 + 1.02 * rays) * (0.58 + 0.42 * folds);

          vec3 cLow = vec3(0.03, 0.95, 0.50);
          vec3 cMid = vec3(0.04, 0.54, 1.0);
          vec3 cTop = vec3(0.28, 0.21, 0.96);
          vec3 cRose = vec3(1.0, 0.31, 0.62);
          vec3 c = mix(cLow, cMid, smoothstep(h0, h0 + 0.085, el));
          c = mix(c, cTop, smoothstep(h0 + 0.09, h0 + 0.30, el));
          c = mix(c, cRose, smoothstep(h0 + 0.25, h0 + 0.54, el) * (0.10 + 0.15 * fi));
          aurora += c * intens * (1.0 - fi * 0.2);
        }
        col += aurora * 0.64;

        // Horizon glow.
        col += vec3(0.024, 0.105, 0.125) * exp(-max(el, 0.0) * 11.0);
        col += vec3(0.014, 0.056, 0.046) * exp(-abs(el) * 22.0);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return mesh;
}

function createStars(U, rng) {
  const group = new THREE.Group();
  const palettes = [
    new THREE.Color('#dfeaff'),
    new THREE.Color('#ffffff'),
    new THREE.Color('#a9d4ff'),
    new THREE.Color('#ffe7c2'),
    new THREE.Color('#ffc7d6'),
  ];

  const makeLayer = (count, radius, minSize, maxSize, opacity) => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const az = rng() * TAU;
      const el = Math.acos(1 - rng() * 0.94);
      const ce = Math.cos(el);
      pos[i * 3] = Math.sin(az) * ce * radius;
      pos[i * 3 + 1] = Math.sin(el) * radius + 6;
      pos[i * 3 + 2] = -Math.cos(az) * ce * radius;
      const c = palettes[Math.floor(rng() * palettes.length)];
      const bright = 0.6 + rng() * 0.8;
      col[i * 3] = c.r * bright * 1.6;
      col[i * 3 + 1] = c.g * bright * 1.6;
      col[i * 3 + 2] = c.b * bright * 1.6;
      const u = rng();
      size[i] = minSize + (maxSize - minSize) * u * u;
      phase[i] = rng();
      speed[i] = 0.25 + rng() * 1.9;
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
      depthTest: true,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.time, uDpr: U.dpr, uOpacity: { value: opacity } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aSpeed;
        uniform float uTime;
        uniform float uDpr;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.6 + 0.4 * sin(uTime * aSpeed + aPhase * 6.28318);
          float spark = pow(max(sin(uTime * aSpeed * 1.7 + aPhase * 19.0), 0.0), 14.0);
          vColor = aColor * (0.55 + 0.95 * tw + 2.6 * spark);
          vAlpha = (0.32 + 0.5 * tw + 0.5 * spark) * uOpacity;
          gl_PointSize = aSize * uDpr * 1.25 * (0.82 + 0.34 * tw);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 9.0);
          float halo = exp(-d * d * 2.6) * 0.32;
          float a = (core + halo) * vAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vColor * (0.9 + 0.7 * core), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = -40;
    group.add(points);
  };

  makeLayer(900, 182, 1.1, 2.8, 1.0);
  makeLayer(1500, 192, 0.65, 1.6, 0.85);
  return group;
}

function createMeteors(U, rng) {
  const COUNT = 13;
  const verts = COUNT * 2;
  const pos = new Float32Array(verts * 3);
  const dir = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const tAttr = new Float32Array(verts);
  const params = new Float32Array(verts * 4); // travel distance, duration, phase, period
  const len = new Float32Array(verts);
  const palette = [
    new THREE.Color('#ffe2b0').multiplyScalar(1.75),
    new THREE.Color('#c9edff').multiplyScalar(1.75),
    new THREE.Color('#ffffff').multiplyScalar(1.65),
    new THREE.Color('#ffc0d2').multiplyScalar(1.65),
  ];
  const P = new THREE.Vector3();
  const east = new THREE.Vector3();
  const north = new THREE.Vector3();
  const travel = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    const az = rng() * TAU;
    const el = 0.24 + rng() * 0.46;
    const ce = Math.cos(el);
    P.set(Math.sin(az) * ce, Math.sin(el), -Math.cos(az) * ce).multiplyScalar(198);
    east.set(Math.cos(az), 0, Math.sin(az));
    north.set(-Math.sin(az), 0, Math.cos(az));
    const heading = rng() * TAU;
    const slope = 0.4 + rng() * 0.55;
    travel.copy(east).multiplyScalar(Math.cos(heading))
      .addScaledVector(north, Math.sin(heading) * 0.42)
      .normalize();
    travel.addScaledVector(P.clone().normalize(), -slope).normalize();

    const dist = 40 + rng() * 46;
    const duration = 0.7 + rng() * 0.85;
    const phase = rng();
    const period = 5.5 + rng() * 6.5;
    const streak = 9 + rng() * 10;
    const c = palette[Math.floor(rng() * palette.length)];

    for (let k = 0; k < 2; k++) {
      const v = i * 2 + k;
      pos[v * 3] = P.x;
      pos[v * 3 + 1] = P.y;
      pos[v * 3 + 2] = P.z;
      dir[v * 3] = travel.x;
      dir[v * 3 + 1] = travel.y;
      dir[v * 3 + 2] = travel.z;
      col[v * 3] = c.r;
      col[v * 3 + 1] = c.g;
      col[v * 3 + 2] = c.b;
      tAttr[v] = k;
      params[v * 4] = dist;
      params[v * 4 + 1] = duration;
      params[v * 4 + 2] = phase;
      params[v * 4 + 3] = period;
      len[v] = streak;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aT', new THREE.BufferAttribute(tAttr, 1));
  geo.setAttribute('aParams', new THREE.BufferAttribute(params, 4));
  geo.setAttribute('aLen', new THREE.BufferAttribute(len, 1));

  const vertexShader = /* glsl */ `
    attribute vec3 aDir;
    attribute vec3 aColor;
    attribute float aT;
    attribute vec4 aParams;
    attribute float aLen;
    uniform float uTime;
    uniform float uDpr;
    varying vec3 vColor;
    varying float vAlpha;
    varying float vT;
    void main() {
      float cycle = mod(uTime + aParams.z * aParams.w, aParams.w);
      float u = clamp(cycle / aParams.y, 0.0, 1.0);
      float visible = 1.0 - step(aParams.y, cycle);
      vec3 head = position + aDir * (u * aParams.x);
      vec3 p = head - aDir * (aLen * (1.0 - aT));
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float fade = smoothstep(0.0, 0.09, u) * (1.0 - smoothstep(0.68, 1.0, u));
      vAlpha = visible * fade;
      vT = aT;
      vColor = aColor;
      gl_PointSize = mix(0.0, 5.2, aT) * uDpr * (0.7 + 0.5 * (1.0 - u));
    }
  `;

  const lineMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: U.time, uDpr: U.dpr },
    vertexShader,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vT;
      void main() {
        float a = vAlpha * mix(0.16, 1.0, vT);
        vec3 c = vColor * (0.55 + 1.2 * vT);
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const headMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: U.time, uDpr: U.dpr },
    vertexShader,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vT;
      void main() {
        if (vT < 0.5) discard;
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 7.0);
        float halo = exp(-d * d * 2.2) * 0.28;
        float a = (core + halo) * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vColor * (1.0 + 1.5 * core), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const group = new THREE.Group();
  const lines = new THREE.LineSegments(geo, lineMat);
  lines.frustumCulled = false;
  lines.renderOrder = -35;
  const heads = new THREE.Points(geo, headMat);
  heads.frustumCulled = false;
  heads.renderOrder = -34;
  group.add(lines, heads);
  return { group };
}

function createMoon() {
  const geo = new THREE.SphereGeometry(6.0, 48, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vPos = position;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      ${GLSL_NOISE2}
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float mu = clamp(dot(n, V), 0.0, 1.0);
        float rim = pow(1.0 - mu, 3.0);
        vec3 sn = normalize(vPos);
        vec3 L = normalize(vec3(-0.48, 0.42, 0.62));
        float ndl = dot(n, L);
        float day = smoothstep(-0.10, 0.52, ndl);

        // Tri-planar noise blended on the sphere gives organic maria instead
        // of directional stripes, with no UV seam as the moon turns.
        float m1 = fbm2(sn.xy * 1.6 + 4.0);
        float m2 = fbm2(sn.yz * 1.6 + 13.0);
        float m3 = fbm2(sn.zx * 1.6 + 27.0);
        float maria = (m1 + m2 + m3) / 3.0;
        float broad = fbm2(sn.xy * 0.8 + 9.0 + sn.z);
        float fine = fbm3(sn.xy * 6.0 + sn.zx * 2.0 + 2.0);
        float crater = pow(max(fbm2(sn.yz * 3.6 + sn.x * 1.5 + 8.0) - 0.56, 0.0), 1.8) * 2.0;

        vec3 cool = vec3(0.36, 0.45, 0.64);
        vec3 warm = vec3(0.93, 0.92, 0.88);
        vec3 base = mix(cool, warm, smoothstep(0.41, 0.62, maria + (broad - 0.5) * 0.16 + fine * 0.06));
        base *= 0.44 + 0.64 * day;
        base *= 0.86 + 0.14 * sqrt(mu);
        base -= vec3(0.10, 0.12, 0.17) * crater * 0.6 * (0.35 + 0.65 * day);
        vec3 earth = vec3(0.30, 0.48, 0.82);
        base += earth * rim * 0.42;
        base += earth * (1.0 - day) * 0.035;
        base += warm * pow(max(ndl, 0.0), 8.0) * 0.06;
        gl_FragColor = vec4(base * 0.86, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

function createRingedPlanet() {
  const group = new THREE.Group();

  const planetMat = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocal;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vLocal = position;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocal;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      ${GLSL_NOISE2}
      void main() {
        float lat = vUv.y;
        vec3 sn = normalize(vLocal);
        float flow = fbm2(vec2(sn.x * 2.4 + sn.z * 1.3, sn.y * 4.2 + 1.7));
        float swirl = fbm2(vec2(sn.z * 2.2 - sn.x * 1.0, sn.y * 3.0 + 6.4));
        float warp = sin(lat * 34.0 + flow * 2.6 + sin(vUv.x * 6.28318 * 3.0 + lat * 9.0) * 0.35);
        float bands = 0.5 + 0.5 * warp;
        float fine = 0.5 + 0.5 * sin(lat * 74.0 + flow * 3.5);
        float wide = 0.5 + 0.5 * sin(lat * 15.0 + swirl * 2.2 + 0.6);
        float polar = smoothstep(0.60, 0.98, abs(lat - 0.5) * 2.0);

        vec3 cCyan = vec3(0.10, 0.34, 0.44);
        vec3 cTeal = vec3(0.16, 0.48, 0.54);
        vec3 cCream = vec3(0.90, 0.77, 0.56);
        vec3 cPeach = vec3(0.96, 0.60, 0.40);
        vec3 cViolet = vec3(0.38, 0.32, 0.64);
        vec3 col = mix(cCyan, cCream, smoothstep(0.22, 0.78, bands));
        col = mix(col, cPeach, smoothstep(0.55, 0.9, wide) * 0.52);
        col = mix(col, cTeal, smoothstep(0.34, 0.68, fbm2(vec2(sn.x * 3.0 + sn.z * 2.0, sn.y * 6.0 + 2.0))) * 0.22);
        col = mix(col, cViolet, polar * 0.5);
        col *= 0.88 + 0.18 * fine;

        vec3 n = normalize(vNormalW);
        vec3 L = normalize(vec3(-0.55, 0.32, 0.58));
        float ndl = dot(n, L);
        float day = smoothstep(-0.10, 0.58, ndl);
        col *= 0.15 + 0.95 * day;
        col += cPeach * pow(max(ndl, 0.0), 4.0) * 0.10;
        vec3 V = normalize(cameraPosition - vWorldPos);
        float limb = pow(1.0 - max(dot(n, V), 0.0), 2.6);
        col += vec3(0.36, 0.62, 0.92) * limb * 0.55;
        col += vec3(0.95, 0.72, 0.42) * pow(limb, 2.2) * day * 0.22;
        gl_FragColor = vec4(col * 0.92, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(8.6, 64, 48), planetMat);
  group.add(planet);

  const makeRingMat = (inner, outer, opacity) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uInner: { value: inner },
        uOuter: { value: outer },
        uOpacity: { value: opacity },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        void main() {
          vLocal = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uInner;
        uniform float uOuter;
        uniform float uOpacity;
        varying vec3 vLocal;
        ${GLSL_NOISE2}
        void main() {
          float rad = length(vLocal.xy);
          float t = clamp((rad - uInner) / (uOuter - uInner), 0.0, 1.0);
          float edgeFade = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.78, t);
          float ang = atan(vLocal.y, vLocal.x);
          float grains = fbm2(vec2(t * 12.0, ang * 0.9 + 2.0));
          float b1 = 0.5 + 0.5 * sin(t * 46.0 + 0.8 * sin(ang * 2.0));
          float b2 = 0.5 + 0.5 * sin(t * 118.0 + 2.1);
          float gaps = smoothstep(0.28, 0.62, fbm2(vec2(t * 5.5 + 4.0, 1.3)));
          float band = (0.35 + 0.65 * b1) * (0.65 + 0.35 * b2) * (0.55 + 0.45 * grains) * (0.35 + 0.65 * gaps);
          vec3 iceCol = vec3(0.55, 0.82, 1.0);
          vec3 goldCol = vec3(1.0, 0.84, 0.62);
          vec3 col = mix(goldCol, iceCol, smoothstep(0.18, 0.86, t + 0.12 * sin(ang * 2.0)));
          float alpha = edgeFade * (0.10 + 0.55 * band) * uOpacity;
          gl_FragColor = vec4(col * (0.85 + 0.35 * band), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

  const ringA = new THREE.Mesh(new THREE.RingGeometry(11.0, 20.2, 144, 3), makeRingMat(11.0, 20.2, 0.82));
  ringA.rotation.x = -Math.PI / 2;
  const ringB = new THREE.Mesh(new THREE.RingGeometry(21.0, 22.9, 144, 1), makeRingMat(21.0, 22.9, 0.48));
  ringB.rotation.x = -Math.PI / 2;
  group.add(ringA, ringB);

  const haloMat = new THREE.SpriteMaterial({
    map: makeGlowTexture(),
    color: 0x9fd0ff,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.set(46, 46, 1);
  group.add(halo);

  const halo2Mat = haloMat.clone();
  halo2Mat.color = new THREE.Color(0x7a6cff);
  halo2Mat.opacity = 0.07;
  const halo2 = new THREE.Sprite(halo2Mat);
  halo2.scale.set(82, 82, 1);
  group.add(halo2);

  group.rotation.set(0.36, 0.2, -0.34);
  return group;
}

/* -------------------------------------------------------------------------- */
/*  Mountain ring                                                             */
/* -------------------------------------------------------------------------- */

const MOUNTAIN_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vHeight;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vHeight = wp.y;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MOUNTAIN_FRAG = /* glsl */ `
  uniform vec3 uMoonDir;
  uniform vec3 uTreePos;
  uniform vec3 uFogColor;
  uniform float uHaze;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vHeight;
  ${GLSL_NOISE2}
  void main() {
    vec3 n = normalize(vNormalW);
    if (n.y < 0.0) n = -n;
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 toTree = uTreePos - vWorldPos;
    float treeDist = length(toTree);
    vec3 Lt = toTree / max(treeDist, 0.001);

    float cold = max(dot(n, normalize(uMoonDir)), 0.0);
    float warm = max(dot(n, Lt), 0.0);
    float treeFall = exp(-treeDist * 0.013);
    float rim = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 2.6);

    // Rock / snow variation along the slope.
    float strata = fbm2(vec2(vWorldPos.y * 0.42 + vWorldPos.x * 0.035, vWorldPos.z * 0.035 + 4.0));
    float detail = fbm2(vWorldPos.xz * 0.16 + vec2(vWorldPos.y * 0.21, 1.7));
    float snow = smoothstep(0.50, 0.98, n.y * 0.95 + 0.16 * detail + 0.07 * strata + smoothstep(3.0, 14.0, vHeight) * 0.22);

    vec3 rock = mix(vec3(0.004, 0.008, 0.020), vec3(0.015, 0.024, 0.048), strata);
    vec3 snowCold = vec3(0.11, 0.20, 0.42);
    vec3 snowWarm = vec3(0.98, 0.60, 0.24);

    vec3 col = mix(rock * (0.5 + 0.7 * cold), snowCold * (0.42 + 0.75 * cold), snow);
    // Warm aurora-tree light only grazes the faces aimed at the tree.
    float warmKey = pow(warm, 2.2) * treeFall;
    col += snowWarm * warmKey * (0.12 + 1.05 * snow);
    col *= 0.94 + 0.24 * snow;
    // Thin cold rim highlights.
    col += vec3(0.32, 0.54, 0.88) * rim * (0.16 + 0.56 * snow) * (0.30 + 0.65 * cold) * 0.90;

    // Ground mist climbing the bases.
    float mist = (1.0 - smoothstep(-1.0, 7.5, vHeight)) * 0.55;
    float haze = clamp(uHaze + mist, 0.0, 0.92);
    col = mix(col, uFogColor, haze);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buildRidge({ rIn, rPeak, rOut, peakH, seed, cols, rows, haze }) {
  const tPeak = (rPeak - rIn) / (rOut - rIn);
  const positions = [];
  const indices = [];

  for (let i = 0; i <= cols; i++) {
    const a = (i / cols) * TAU;
    const cx = Math.cos(a);
    const sz = Math.sin(a);

    const macro = 0.24 + 0.76 * ridgedJS(cx * 1.55 + seed, sz * 1.55 - seed * 0.7, 4);
    const secondary = 0.62 + 0.38 * ridgedJS(cx * 4.6 + seed * 2.3, sz * 4.6 + seed, 3);
    const peak = peakH * macro * (0.72 + 0.28 * secondary);

    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const radius = rIn + (rOut - rIn) * t;
      let prof;
      if (t < tPeak) {
        prof = Math.pow(t / tPeak, 1.32);
      } else {
        prof = Math.pow(Math.max(0, 1 - (t - tPeak) / (1 - tPeak)), 1.5);
      }
      const spur = 0.74 + 0.26 * ridgedJS(cx * 9.5 + seed + t * 2.2, sz * 9.5 + seed * 0.6 + t * 3.4, 3);
      const crag = 0.82 + 0.18 * ridgedJS(cx * 21.0 + seed * 1.7 + t * 1.5, sz * 21.0 + seed + t * 2.0, 2);
      const h = peak * Math.pow(prof, 1.04) * spur * crag;
      positions.push(radius * cx, h - 1.2, radius * sz);
    }
  }

  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j;
      const b = (i + 1) * (rows + 1) + j;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMoonDir: { value: new THREE.Vector3(-0.3, 0.5, 0.5).normalize() },
      uTreePos: { value: new THREE.Vector3(0, 5.5, 0) },
      uFogColor: { value: new THREE.Color(0.014, 0.045, 0.068) },
      uHaze: { value: haze },
    },
    vertexShader: MOUNTAIN_VERT,
    fragmentShader: MOUNTAIN_FRAG,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

/* -------------------------------------------------------------------------- */
/*  Mirror ice lake                                                           */
/* -------------------------------------------------------------------------- */

const LAKE_FRAG = /* glsl */ `
  uniform sampler2D uReflection;
  uniform vec2 uRes;
  uniform float uTime;
  uniform float uWish;
  varying vec3 vWorldPos;
  ${GLSL_NOISE2}

  float voronoiEdge(vec2 x) {
    vec2 n = floor(x);
    vec2 f = fract(x);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) { d2 = d; }
      }
    }
    return sqrt(d2) - sqrt(d1);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float r = length(p);
    float t = uTime;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float h = max(V.y, 0.0);

    // Slow liquid wobble over the frozen lake; two extra octaves keep the
    // reflection from reading as a hard, flat mirror.
    vec2 rp = p * 0.42;
    vec2 grad = vec2(
      noise2(rp + vec2(t * 0.03, 1.3)) - noise2(rp + vec2(-t * 0.03, 7.1)),
      noise2(rp * 1.13 + vec2(3.7, t * 0.026)) - noise2(rp * 1.13 + vec2(9.2, -t * 0.026))
    );
    grad += 0.55 * vec2(
      noise2(p * 1.15 + vec2(t * 0.06, 0.0)) - 0.5,
      noise2(p * 1.15 + vec2(2.0, t * 0.052)) - 0.5
    );
    grad += 0.25 * vec2(
      noise2(p * 2.6 + vec2(t * 0.1, 4.0)) - 0.5,
      noise2(p * 2.6 + vec2(8.0, -t * 0.09)) - 0.5
    );

    // Broad, soft pulse waves (faint, no hard ripple rings).
    float ph1 = r * 0.62 - t * 0.72;
    float ring1 = pow(max(sin(ph1), 0.0), 14.0) * exp(-r * 0.085);
    float ph2 = r * 0.4 - t * 0.48;
    float ring2 = pow(max(sin(ph2 + 1.9), 0.0), 22.0) * exp(-r * 0.05);

    // Mirror reflection: 3-tap soft blur + wobble so the ice stays glassy but
    // not acrylic-hard.
    vec2 uv = gl_FragCoord.xy / uRes;
    uv.y = 1.0 - uv.y;
    float wob = 0.28 + smoothstep(0.0, 0.55, h) * 1.3;
    vec2 w1 = grad * vec2(0.006, 0.020) * wob;
    vec2 w2 = grad * vec2(0.010, 0.030) * wob + vec2(0.0024, 0.0032);
    vec2 w3 = grad * vec2(0.004, 0.013) * wob - vec2(0.0018, 0.0022);
    vec3 refl = texture2D(uReflection, clamp(uv + w1, vec2(0.002), vec2(0.998))).rgb * 0.5
              + texture2D(uReflection, clamp(uv + w2, vec2(0.002), vec2(0.998))).rgb * 0.25
              + texture2D(uReflection, clamp(uv + w3, vec2(0.002), vec2(0.998))).rgb * 0.25;

    // Base deep-ice colour, softly mottled.
    float nLow = fbm2(p * 0.1 + 3.7);
    float nMid = fbm2(p * 0.36 + 11.0);
    float nBroad = fbm2(p * 0.055 + 0.6);
    vec3 ice = mix(vec3(0.004, 0.011, 0.023), vec3(0.012, 0.034, 0.055), nLow);
    ice += vec3(0.016, 0.038, 0.055) * smoothstep(0.35, 0.85, nMid) * 0.42;
    ice += vec3(0.02, 0.035, 0.06) * smoothstep(0.45, 0.85, nBroad) * 0.25;

    // Fractured plates: very soft, broken frost seams instead of hard cracks.
    float plateMask = smoothstep(0.32, 0.72, fbm2(p * 0.08 + 5.0));
    float seamBreak = smoothstep(0.28, 0.68, fbm2(p * 0.075 + vec2(17.0, 4.0)));
    float eA = voronoiEdge(p * 0.31 + vec2(4.0, 1.0));
    float eB = voronoiEdge(p * 0.69 + vec2(1.3, 8.0));
    float eC = voronoiEdge(p * 1.55 + vec2(7.7, 2.2));
    float lineA = smoothstep(0.055, 0.006, eA) * (0.35 + 0.65 * plateMask);
    float haloA = smoothstep(0.17, 0.0, eA) * (0.4 + 0.6 * plateMask);
    float lineB = smoothstep(0.04, 0.006, eB) * 0.55;
    float haloB = smoothstep(0.13, 0.0, eB) * 0.5;
    float lineC = smoothstep(0.035, 0.006, eC) * 0.25;
    float crackFade = smoothstep(92.0, 20.0, r);
    vec3 crackCol = vec3(0.22, 0.46, 0.65) * (
      (lineA * 0.09 + lineB * 0.045 + lineC * 0.02) * (0.35 + 0.65 * seamBreak) +
      (haloA * 0.055 + haloB * 0.03) * (0.25 + 0.75 * seamBreak)
    ) * crackFade;
    // Soft frost bloom inside plates.
    float frost = smoothstep(0.55, 0.88, fbm2(p * 0.30 + 21.0 + nLow * 1.2)) * 0.085 * crackFade;
    crackCol += vec3(0.15, 0.27, 0.37) * frost;

    // Faint hexagonal frost bloom near the tree — kept soft, more like light
    // diffusing through ice than an etched lattice.
    vec2 hp = p * 0.62;
    vec2 rr = vec2(1.0, 1.7320508);
    vec2 hh = rr * 0.5;
    vec2 ha = mod(hp, rr) - hh;
    vec2 hb = mod(hp - hh, rr) - hh;
    vec2 gv = dot(ha, ha) < dot(hb, hb) ? ha : hb;
    vec2 agv = abs(gv);
    float hd = max(dot(agv, vec2(0.5, 0.8660254)), agv.x);
    float hexEdge = smoothstep(0.472, 0.497, hd);
    float hexCore = smoothstep(0.13, 0.0, length(gv));
    float hexFade = smoothstep(12.0, 4.6, r) * smoothstep(2.06, 3.0, r);
    float hexPulse = 0.6 + 0.4 * sin(r * 0.8 - t * 0.85);
    vec3 hexCol = vec3(0.30, 0.76, 0.90) * (
      hexEdge * (0.025 + 0.075 * hexFade) * hexPulse +
      hexCore * hexFade * 0.30 +
      // faint inner glint in every cell
      smoothstep(0.06, 0.0, abs(agv.x - agv.y) + 0.03) * (1.0 - smoothstep(0.20, 0.40, max(agv.x, agv.y))) * hexFade * 0.045
    );

    // Warm glow sinking into the ice around the tree base.
    float glowWarm = exp(-r * 0.5);
    float glowCool = exp(-r * 0.25);
    vec3 glow = vec3(1.0, 0.66, 0.36) * glowWarm * 0.13 + vec3(0.09, 0.38, 0.40) * glowCool * 0.16;

    vec3 ringCol = vec3(0.40, 0.86, 1.0) * (ring1 * 0.26 + ring2 * 0.15);
    ringCol += vec3(1.0, 0.82, 0.58) * ring1 * hexFade * 0.10;

    float F = 0.045 + 0.955 * pow(1.0 - h, 5.0);
    float reflStrength = mix(0.22, 0.48, F);
    float rw = pow(max(sin(ph1), 0.0), 14.0);
    reflStrength += rw * 0.07 * exp(-r * 0.1);

    vec3 col = ice + refl * reflStrength + crackCol + hexCol + glow + ringCol;

    // Soft mist drifting over the ice; hides the far edge and breaks up the
    // mirror-like surface.
    float mist = smoothstep(0.42, 0.86, fbm2(p * 0.12 + vec2(t * 0.012, -t * 0.008))) * smoothstep(118.0, 24.0, r);
    col = mix(col, vec3(0.050, 0.085, 0.125), mist * 0.22);

    // Sparse wave-glint sparkles from the moon, softened.
    float glint = pow(max(noise2(p * 1.7 + vec2(t * 0.18, 3.0)) - 0.72, 0.0), 2.0) * 3.6;
    col += vec3(0.52, 0.70, 1.0) * glint * 0.11 * smoothstep(88.0, 18.0, r);

    // Add wish shimmer.
    col += vec3(0.35, 0.42, 0.55) * uWish * 0.04 * hexFade * hexPulse;

    // Atmospheric fade into the mountains.
    float fogF = smoothstep(44.0, 122.0, r);
    col = mix(col, vec3(0.010, 0.030, 0.048), fogF);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createLake() {
  const uniforms = {
    uReflection: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uWish: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: LAKE_FRAG,
  });
  const geo = new THREE.PlaneGeometry(400, 400, 1, 1);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  return { mesh, uniforms };
}

/* -------------------------------------------------------------------------- */
/*  Public: build the whole environment                                       */
/* -------------------------------------------------------------------------- */

export function buildEnvironment(renderer, scene, U) {
  const rng = mulberry32(20261225);
  scene.environment = createEnvMap(renderer);

  const sky = createSky(U);
  scene.add(sky);

  const stars = createStars(U, rng);
  scene.add(stars);

  const meteors = createMeteors(U, rng);
  scene.add(meteors.group);

  const moon = createMoon();
  scene.add(moon);
  const moonHaloMat = new THREE.SpriteMaterial({
    map: makeGlowTexture(),
    color: 0xbfe0ff,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const moonHalo = new THREE.Sprite(moonHaloMat);
  moonHalo.scale.set(42, 42, 1);
  scene.add(moonHalo);
  const moonHalo2Mat = moonHaloMat.clone();
  moonHalo2Mat.opacity = 0.085;
  moonHalo2Mat.color = new THREE.Color(0x6da8ff);
  const moonHalo2 = new THREE.Sprite(moonHalo2Mat);
  moonHalo2.scale.set(84, 84, 1);
  scene.add(moonHalo2);

  const planet = createRingedPlanet();
  planet.scale.setScalar(0.74);
  scene.add(planet);

  // Two rings of snow mountains.
  const nearRidge = buildRidge({
    rIn: 50, rPeak: 61, rOut: 82, peakH: 14.5, seed: 3.1, cols: 190, rows: 10, haze: 0.14,
  });
  const farRidge = buildRidge({
    rIn: 78, rPeak: 97, rOut: 140, peakH: 27, seed: 9.4, cols: 220, rows: 10, haze: 0.46,
  });
  scene.add(nearRidge, farRidge);
  const mountainMats = [nearRidge.material, farRidge.material];

  const lake = createLake();
  scene.add(lake.mesh);

  const moonDir = new THREE.Vector3();
  const moonPos = new THREE.Vector3();
  const planetPos = new THREE.Vector3();

  const placeMoon = (moonAz, moonEl) => {
    moonPos.copy(skyDir(moonAz, moonEl)).multiplyScalar(178);
    moon.position.copy(moonPos);
    moonHalo.position.copy(moonPos);
    moonHalo2.position.copy(moonPos);
    moonDir.copy(moonPos).normalize();
    for (const m of mountainMats) m.uniforms.uMoonDir.value.copy(moonDir);
  };

  const placePlanet = (planetAz, planetEl) => {
    planetPos.copy(skyDir(planetAz, planetEl)).multiplyScalar(176);
    planet.position.copy(planetPos);
  };

  const layoutSky = (aspect) => {
    const wide = aspect > 1.05;
    placeMoon(wide ? -19 : -6.2, wide ? 21 : 22);
    placePlanet(wide ? 18 : 6.2, wide ? 13.5 : 12.5);
  };

  // Keep the moon and the ringed planet composed in the sky as the camera
  // travels: upper-left moon, upper-right gas giant, whatever the lens sees.
  const alignSky = (camera, target) => {
    const aspect = camera.aspect || 1;
    const halfV = (camera.fov * Math.PI) / 360;
    const halfDegV = (halfV * 180) / Math.PI;
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    const halfDeg = (halfH * 180) / Math.PI;
    const relMoon = Math.min(24, Math.max(5.5, halfDeg * 0.62));
    const relPlanet = Math.min(22, Math.max(5.0, halfDeg * 0.58));
    const fx = target.x - camera.position.x;
    const fz = target.z - camera.position.z;
    const fh = Math.hypot(fx, fz);
    const pitch = fh > 1e-4 ? (Math.atan2(target.y - camera.position.y, fh) * 180) / Math.PI : 0;
    // Keep the pair high in the sky while the lens tilts down, but never
    // sink them below the horizon the mountains would hide.
    const moonEl = Math.min(70, Math.max(8.0, pitch + halfDegV * 0.42));
    const planetEl = Math.min(62, Math.max(7.5, pitch + halfDegV * 0.30));
    const viewAz = (Math.atan2(fx, -fz) * 180) / Math.PI;
    placeMoon(viewAz - relMoon, moonEl);
    placePlanet(viewAz + relPlanet, planetEl);
  };

  return {
    sky,
    stars,
    meteors,
    moon,
    moonHalo,
    moonHalo2,
    planet,
    nearRidge,
    farRidge,
    mountainMats,
    lake: lake.mesh,
    lakeMaterial: lake.mesh.material,
    lakeUniforms: lake.uniforms,
    layoutSky,
    alignSky,
    moonDir,
  };
}
