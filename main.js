import * as THREE from './three.module.js';
import { OrbitControls } from './OrbitControls.js';
import { createWorld } from './scene.js';

const params = new URLSearchParams(location.search);
const ADAPTIVE = params.get('adaptive') !== '0';
const FIXED_DPR = parseFloat(params.get('dpr') || '0');

const canvas = document.getElementById('stage');
const ui = document.getElementById('ui');
const loader = document.getElementById('loader');
const loaderText = document.getElementById('loader-text');
const loaderFill = document.getElementById('loader-fill');
const fallback = document.getElementById('fallback');
const fallbackText = document.getElementById('fallback-text');
const btnCinema = document.getElementById('btn-cinema');
const btnFree = document.getElementById('btn-free');
const btnWish = document.getElementById('btn-wish');
const hint = document.getElementById('hint');
const grain = document.getElementById('grain');

const nextFrame = () => new Promise((resolve) => {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    resolve();
  };
  requestAnimationFrame(finish);
  setTimeout(finish, 150);
});

let failed = false;
function showFallback(message) {
  if (failed) return;
  failed = true;
  if (loader) loader.classList.add('hide');
  if (ui) ui.style.visibility = 'hidden';
  if (fallback && fallbackText) {
    fallback.hidden = false;
    fallbackText.textContent = message;
  }
  if (fallback) fallback.style.display = 'flex';
}

function setLoader(text, pct) {
  if (loaderText) loaderText.textContent = text;
  if (loaderFill) loaderFill.style.width = pct + '%';
}

/* -------------------------------------------------------------------------- */
/*  Cinematic camera path                                                     */
/* -------------------------------------------------------------------------- */

const CINE_TOTAL = 27.5;
const PHASE_DEFS = [
  {
    t0: 0, t1: 7,
    pos: [
      [13.5, 1.05, 35], [7.8, 1.35, 31], [1.2, 2.2, 27], [-5.8, 3.8, 23.5], [-9.5, 5.0, 21.0],
    ],
    tA: [0, 3.4, 0], tB: [0, 5.0, 0], fovA: 41, fovB: 41,
  },
  {
    t0: 7, t1: 13,
    pos: [
      [-9.5, 5.0, 21.0], [-10.5, 7.3, 17.2], [-4.5, 9.3, 14.2], [4.0, 9.7, 14.0], [9.6, 8.7, 15.0],
    ],
    tA: [0, 5.0, 0], tB: [0, 6.6, 0], fovA: 41, fovB: 38,
  },
  {
    t0: 13, t1: 19,
    pos: [
      [9.6, 8.7, 15.0], [8.6, 8.9, 11.0], [4.4, 9.8, 8.7], [-1.0, 10.5, 8.2], [-5.4, 10.1, 9.8],
    ],
    tA: [0, 6.6, 0], tB: [0, 9.1, 0], fovA: 38, fovB: 33,
  },
  {
    t0: 19, t1: 27.5,
    pos: [
      [-5.4, 10.1, 9.8], [-9.6, 9.2, 13.8], [-8.4, 8.2, 18.5], [-3.5, 7.2, 22.0], [0, 6.6, 24.0],
    ],
    tA: [0, 9.1, 0], tB: [0, 4.9, 0], fovA: 33, fovB: 44,
  },
];
const PHASES = PHASE_DEFS.map((p) => ({
  ...p,
  curve: new THREE.CatmullRomCurve3(p.pos.map((v) => new THREE.Vector3(v[0], v[1], v[2])), false, 'catmullrom', 0.5),
  tA: new THREE.Vector3(p.tA[0], p.tA[1], p.tA[2]),
  tB: new THREE.Vector3(p.tB[0], p.tB[1], p.tB[2]),
}));
PHASES.forEach((p) => { p.curve.arcLengthDivisions = 240; });

const IDLE_Y = 24.5;
const smoother = (t) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

function evalIdle(ti, outPos, outTarget) {
  const angle = Math.PI / 2 + ti * 0.05;
  outPos.set(Math.cos(angle) * IDLE_Y, 6.5 + Math.sin(ti * 0.13) * 1.1, Math.sin(angle) * IDLE_Y);
  outTarget.set(0, 4.9 + Math.sin(ti * 0.09) * 0.15, 0);
  return 43.5 + Math.sin(ti * 0.11) * 1.2;
}

const CINE_END_POS = new THREE.Vector3();
const CINE_END_TARGET = new THREE.Vector3();
{
  const last = PHASES[PHASES.length - 1];
  last.curve.getPointAt(1, CINE_END_POS);
  CINE_END_TARGET.copy(last.tB);
}
const CINE_END_FOV = 44;

function evalCine(t, outPos, outTarget) {
  let phase = PHASES[PHASES.length - 1];
  for (let i = 0; i < PHASES.length; i++) {
    if (t <= PHASES[i].t1) { phase = PHASES[i]; break; }
  }
  const u = Math.min(1, Math.max(0, (t - phase.t0) / (phase.t1 - phase.t0)));
  const e = u * u * (3 - 2 * u);
  phase.curve.getPointAt(e, outPos);
  outTarget.lerpVectors(phase.tA, phase.tB, e);
  return phase.fovA + (phase.fovB - phase.fovA) * e;
}

/* -------------------------------------------------------------------------- */
/*  Boot                                                                      */
/* -------------------------------------------------------------------------- */

async function boot() {
  if (!window.WebGL2RenderingContext) {
    showFallback('这台设备暂时不支持 WebGL2，无法点亮星夜。请升级系统或换一台设备再试。');
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    console.error(err);
    showFallback('无法创建 WebGL 画面，可能是浏览器关闭了硬件加速或显存不足。');
    return;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.86;
  renderer.setClearColor(0x02050c, 1);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    showFallback('图形上下文已丢失，星夜暂时熄灭了。请完全关闭页面后重新打开。');
  });

  setLoader('正在点亮极光星穹…', 16);
  await nextFrame();
  await nextFrame();

  let world;
  try {
    world = createWorld(renderer);
  } catch (err) {
    console.error(err);
    showFallback('构建星夜场景时出错：' + (err && err.message ? err.message : String(err)));
    return;
  }

  setLoader('正在凝结星尘…', 58);
  await nextFrame();
  await nextFrame();
  setLoader('正在唤醒星河…', 84);
  await nextFrame();

  /* --------------------------- Renderer sizing --------------------------- */
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const baseDpr = FIXED_DPR > 0
    ? FIXED_DPR
    : Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 2);
  const QUALITY_STEPS = [1, 0.85, 0.72];
  let qualityStep = 0;
  let renderScale = QUALITY_STEPS[0];

  const camera = new THREE.PerspectiveCamera(41, 1, 0.2, 900);
  camera.up.set(0, 1, 0);
  camera.position.set(13.5, 1.05, 35);

  /* ----------------------------- Reflection ------------------------------ */
  let reflRT = null;
  let reflW = 0;
  let reflH = 0;
  {
    const gl = renderer.getContext();
    const halfFloat = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    reflRT = new THREE.WebGLRenderTarget(256, 256, {
      type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    reflRT.texture.generateMipmaps = false;
  }

  function resizeReflection(bufW, bufH) {
    const scale = 0.62 * (coarse ? 0.92 : 1);
    let rw = Math.round(bufW * scale);
    let rh = Math.round(bufH * scale);
    const maxSide = 1400;
    const m = Math.max(rw, rh);
    if (m > maxSide) {
      rw = Math.round((rw * maxSide) / m);
      rh = Math.round((rh * maxSide) / m);
    }
    rw = Math.max(160, rw);
    rh = Math.max(160, rh);
    if (rw !== reflW || rh !== reflH) {
      reflW = rw;
      reflH = rh;
      reflRT.setSize(rw, rh);
    }
    // uRes must be the *main* drawing buffer size, because gl_FragCoord is
    // expressed in main framebuffer pixels while the lake samples this texture.
    world.setReflection(reflRT.texture, bufW, bufH);
  }

  /* ------------------------------- Resize -------------------------------- */
  let cssW = 0;
  let cssH = 0;
  let bufW = 0;
  let bufH = 0;
  let currentDpr = 1;

  function fovOffsetFor(aspect) {
    if (aspect < 0.85) return 9.5;
    if (aspect < 1.05) return 4;
    if (aspect > 1.6) return -2;
    return 0;
  }

  function applySize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = Math.max(0.7, baseDpr * renderScale);
    cssW = w;
    cssH = h;
    currentDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    bufW = Math.round(w * dpr);
    bufH = Math.round(h * dpr);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    world.setViewportMetrics(dpr, bufH);
    world.layoutSky(w / h);
    resizeReflection(bufW, bufH);
  }

  let resizeQueued = false;
  function requestResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      const changed = window.innerWidth !== cssW || window.innerHeight !== cssH
        || Math.abs(Math.max(0.7, baseDpr * renderScale) - currentDpr) > 0.001;
      if (changed) applySize();
    });
  }
  window.addEventListener('resize', requestResize);
  window.addEventListener('orientationchange', () => setTimeout(requestResize, 180));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', requestResize);

  applySize();

  /* ----------------------------- Controls -------------------------------- */
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 4.9, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.75;
  controls.minDistance = 7.5;
  controls.maxDistance = 42;
  controls.minPolarAngle = 0.34;
  controls.maxPolarAngle = 1.53;
  controls.enabled = true;

  let mode = 'cinema';
  let cineTime = 0;
  let frozenCine = null;
  const activeTarget = new THREE.Vector3(0, 3.4, 0);
  const tmpPos = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const idlePos = new THREE.Vector3();
  const idleTarget = new THREE.Vector3();
  const mirrorTarget = new THREE.Vector3();

  function updateButtons() {
    btnCinema.classList.toggle('active', mode === 'cinema');
    btnFree.classList.toggle('active', mode === 'free');
    btnCinema.setAttribute('aria-pressed', String(mode === 'cinema'));
    btnFree.setAttribute('aria-pressed', String(mode === 'free'));
  }

  function quietHint() {
    if (hint) hint.classList.add('quiet');
  }

  function enterFree() {
    if (mode === 'free') return;
    mode = 'free';
    controls.target.copy(activeTarget);
    camera.up.set(0, 1, 0);
    controls.update();
    updateButtons();
    quietHint();
  }

  function enterCinema() {
    mode = 'cinema';
    cineTime = 0;
    updateButtons();
    quietHint();
  }

  controls.addEventListener('start', () => {
    if (mode === 'cinema') enterFree();
  });

  btnCinema.addEventListener('click', () => {
    if (mode !== 'cinema') enterCinema();
    else cineTime = 0;
  });
  btnFree.addEventListener('click', () => {
    if (mode === 'cinema') enterFree();
  });

  let wishTimer = 0;
  btnWish.addEventListener('click', () => {
    world.triggerWish();
    btnWish.classList.add('active');
    clearTimeout(wishTimer);
    wishTimer = setTimeout(() => btnWish.classList.remove('active'), 1500);
    quietHint();
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Space') {
      e.preventDefault();
      btnWish.click();
    } else if (e.key === 'c' || e.key === 'C') {
      if (mode !== 'cinema') enterCinema();
    } else if (e.key === 'f' || e.key === 'F') {
      if (mode === 'cinema') enterFree();
    }
  });

  updateButtons();

  /* --------------------------- Loading reveal ---------------------------- */
  setLoader('星夜已就绪', 96);

  const clock = { t: 0, last: performance.now(), started: performance.now() };
  let frames = 0;
  let fpsFrames = 0;
  let fpsStart = performance.now();
  let lowWindows = 0;
  let revealed = false;
  let errorShown = false;

  function setQuality(step) {
    qualityStep = step;
    renderScale = QUALITY_STEPS[step];
    applySize();
  }

  function updateFov(targetFov) {
    const wanted = targetFov + fovOffsetFor(camera.aspect);
    if (Math.abs(camera.fov - wanted) > 0.01) {
      camera.fov = wanted;
      camera.updateProjectionMatrix();
    }
  }

  function frame(now) {
    if (errorShown) return;
    requestAnimationFrame(frame);
    try {
      const dtRaw = (now - clock.last) / 1000;
      clock.last = now;
      const dt = Math.min(Math.max(dtRaw, 0.001), 0.05);
      clock.t += dt;
      const t = clock.t;

      // --- camera ---------------------------------------------------------
      if (mode === 'cinema') {
        if (frozenCine !== null) cineTime = frozenCine;
        else cineTime += dt;
        let baseFov;
        if (cineTime <= CINE_TOTAL) {
          baseFov = evalCine(cineTime, tmpPos, tmpTarget);
          camera.position.copy(tmpPos);
          activeTarget.copy(tmpTarget);
        } else {
          const ti = cineTime - CINE_TOTAL;
          baseFov = evalIdle(ti, idlePos, idleTarget);
          const endFov = CINE_END_FOV;
          const blend = smoother(ti / 3.2);
          camera.position.lerpVectors(CINE_END_POS, idlePos, blend);
          activeTarget.lerpVectors(CINE_END_TARGET, idleTarget, blend);
          baseFov = endFov + (baseFov - endFov) * blend;
        }
        camera.up.set(0, 1, 0);
        camera.lookAt(activeTarget);
        updateFov(baseFov);
      } else {
        controls.update();
        activeTarget.copy(controls.target);
      }

      // --- sky composition ------------------------------------------------
      world.alignSky(camera, activeTarget);

      // --- simulate -------------------------------------------------------
      world.update(t, dt);

      // --- planar reflection ---------------------------------------------
      world.lake.visible = false;
      const mirror = world.mirrorCamera;
      mirror.position.set(camera.position.x, -camera.position.y, camera.position.z);
      mirrorTarget.set(activeTarget.x, -activeTarget.y, activeTarget.z);
      mirror.up.set(0, 1, 0);
      mirror.lookAt(mirrorTarget);
      mirror.fov = camera.fov;
      mirror.aspect = camera.aspect;
      mirror.near = camera.near;
      mirror.far = camera.far;
      mirror.updateProjectionMatrix();
      mirror.updateMatrixWorld();
      renderer.setRenderTarget(reflRT);
      renderer.render(world.scene, mirror);
      renderer.setRenderTarget(null);
      world.lake.visible = true;

      // --- main pass ------------------------------------------------------
      renderer.render(world.scene, camera);
      frames++;

      if (!revealed) {
        revealed = true;
        loader.classList.add('hide');
        ui.classList.add('ready');
        setLoader('星夜已就绪', 100);
        setTimeout(() => {
          if (loader && loader.parentNode) loader.parentNode.removeChild(loader);
        }, 1200);
        setTimeout(quietHint, 9000);
        setTimeout(makeGrain, 500);
      }

      // --- adaptive quality ----------------------------------------------
      fpsFrames++;
      const elapsed = now - fpsStart;
      if (elapsed > 2200) {
        const fps = (fpsFrames * 1000) / elapsed;
        fpsFrames = 0;
        fpsStart = now;
        if (ADAPTIVE && revealed && now - clock.started > 5500) {
          if (fps < 25) {
            lowWindows++;
            if (lowWindows >= 1 && qualityStep < QUALITY_STEPS.length - 1) {
              setQuality(qualityStep + 1);
              lowWindows = 0;
            }
          } else {
            lowWindows = 0;
          }
        }
      }
      void frames;
    } catch (err) {
      errorShown = true;
      console.error(err);
      showFallback('星夜在运行时遇到了问题：' + (err && err.message ? err.message : String(err)));
    }
  }

  // First frame: compile shaders and reveal.
  requestAnimationFrame(frame);
}

/* -------------------------------------------------------------------------- */
/*  Film grain                                                                */
/* -------------------------------------------------------------------------- */

function makeGrain() {
  if (!grain) return;
  try {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.floor(Math.random() * 255);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    grain.style.backgroundImage = `url(${c.toDataURL('image/png')})`;
  } catch (err) {
    console.warn('grain generation skipped', err);
  }
}

window.addEventListener('error', (e) => {
  if (!failed && !(e.error && e.error.message && /ResizeObserver/.test(e.error.message))) {
    console.error('window error', e.error || e.message);
  }
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('unhandled rejection', e.reason);
  if (!failed) showFallback('星夜加载失败：' + (e.reason && e.reason.message ? e.reason.message : String(e.reason)));
});

boot().catch((err) => {
  console.error(err);
  showFallback('星夜加载失败：' + (err && err.message ? err.message : String(err)));
});
