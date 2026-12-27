// Lazy-loaded Three.js flowing obsidian silk hero with fine champagne-gold thread detail.
// Designed for mid-range phones: 1 mesh, 1 shader program, capped DPR, pauses offscreen,
// handles context loss and live prefers-reduced-motion updates gracefully.

const THREE_CDN = "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

function hasWebGL() {
  try {
    const test = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (test.getContext("webgl2") || test.getContext("webgl"))
    );
  } catch {
    return false;
  }
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec2 uPointer;
  uniform float uScroll;

  varying vec2 vUv;
  varying vec3 vNormalDir;
  varying vec3 vWorldPos;
  varying float vCrest;

  float silkHeight(vec2 p, float t) {
    float wave1 = sin(p.x * 1.15 + t * 0.42 + cos(p.y * 0.72 - t * 0.26) * 1.1) * 0.34;
    float wave2 = sin(p.y * 1.55 - t * 0.34 + p.x * 0.55) * 0.20;
    float wave3 = cos((p.x * 2.1 - p.y * 1.65) + t * 0.58) * 0.085;
    float drape = -0.042 * (p.x * p.x * 0.085 + p.y * p.y * 0.06);

    // Subtle localized lift responding to pointer/touch
    vec2 ptr = uPointer * vec2(4.2, 2.7);
    float d = length(p - ptr);
    float ripple = exp(-d * d * 0.24) * 0.26 * sin(d * 2.4 - t * 1.4 + 0.8);

    // Gentle flattening glide as camera transitions toward the collection
    float settle = 1.0 - smoothstep(0.0, 1.0, uScroll) * 0.28;
    return (wave1 + wave2 + wave3 + drape + ripple) * settle;
  }

  void main() {
    vUv = uv;
    vec3 pos = position;
    float h = silkHeight(pos.xy, uTime);
    pos.z += h;

    // Analytic finite-difference normals for smooth mobile specular highlights
    float eps = 0.06;
    float hx = silkHeight(pos.xy + vec2(eps, 0.0), uTime);
    float hy = silkHeight(pos.xy + vec2(0.0, eps), uTime);
    vec3 tangent = normalize(vec3(eps, 0.0, hx - h));
    vec3 bitangent = normalize(vec3(0.0, eps, hy - h));
    vec3 localNormal = normalize(cross(tangent, bitangent));

    vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormalDir = normalize(normalMatrix * localNormal);
    vCrest = h;

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uFade;
  uniform vec2 uPointer;

  varying vec2 vUv;
  varying vec3 vNormalDir;
  varying vec3 vWorldPos;
  varying float vCrest;

  void main() {
    vec3 N = normalize(vNormalDir);
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Key warm ivory light gently following pointer + subtle cool rim
    vec3 L1 = normalize(vec3(0.58 + uPointer.x * 0.28, 0.74 - uPointer.y * 0.22, 0.88));
    vec3 L2 = normalize(vec3(-0.78, -0.25, 0.55));

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);

    // Broad, velvety anisotropic silk sheen (no harsh pinhole hotspot)
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float specBroad = pow(max(dot(N, H1), 0.0), 8.5);
    float specSoft = pow(max(dot(N, H1), 0.0), 26.0);
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    float fillSpec = pow(max(dot(N, H2), 0.0), 16.0);

    // Soft warm-ivory silk veil & champagne-gold zari sheen designed for the warm-white studio hero
    vec3 silkIvory = vec3(0.98, 0.96, 0.92);
    vec3 silkShadow = vec3(0.84, 0.80, 0.73);
    vec3 champagne = vec3(0.72, 0.61, 0.40);

    // Subtle woven silk micro-grain
    float weft = sin(vUv.y * 500.0) * 0.5 + 0.5;
    float warp = sin(vUv.x * 440.0) * 0.5 + 0.5;
    float microWeave = mix(0.95, 1.04, weft * 0.6 + warp * 0.4);

    // Delicate champagne-gold thread lattice & selvedge shimmer
    float lineA = abs(fract(vUv.x * 16.0 + vUv.y * 7.5) - 0.5);
    float lineB = abs(fract(vUv.x * 11.0 - vUv.y * 6.5) - 0.5);
    float threadA = smoothstep(0.010, 0.0, lineA);
    float threadB = smoothstep(0.009, 0.0, lineB);
    float selvedge1 = smoothstep(0.0020, 0.0, abs(vUv.y - 0.14));
    float selvedge2 = smoothstep(0.0014, 0.0, abs(vUv.y - 0.165));
    float goldMask = clamp(
      (threadA * 0.42 + threadB * 0.34) + (selvedge1 + selvedge2 * 0.8) * 0.75,
      0.0,
      1.0
    );

    float foldGlow = clamp(vCrest * 0.9 + 0.48, 0.0, 1.0);
    vec3 color = mix(silkShadow, silkIvory, foldGlow) * microWeave;
    color += vec3(1.0, 0.98, 0.94) * specBroad * 0.24;
    color += champagne * (rim * 0.18 + fillSpec * 0.10);

    // Gold zari threads catch the soft window light
    float glint = 0.26 + 0.74 * clamp(specBroad * 1.45 + rim * 0.55 + diff1 * 0.35, 0.0, 1.0);
    float goldAlpha = goldMask * glint * (0.65 + 0.2 * sin(uTime * 0.45 + vUv.x * 5.0));
    color = mix(color, champagne, clamp(goldAlpha * 0.9, 0.0, 0.85));

    // Gentle edge vignette + translucent silk alpha so the studio model remains crisp underneath
    float edgeX = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
    float edgeY = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
    float veilAlpha = (0.09 + foldGlow * 0.08 + goldAlpha * 0.32 + specBroad * 0.08) * edgeX * edgeY;

    gl_FragColor = vec4(color, veilAlpha * uFade);
  }
`;

export async function initHeroSilk() {
  const hero = document.querySelector(".hero");
  const canvas = document.getElementById("hero-canvas");
  if (!hero || !canvas) return;

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (motionQuery.matches || !hasWebGL()) return;

  let THREE;
  try {
    THREE = await import(THREE_CDN);
  } catch {
    // Graceful fallback to static hero backdrop if CDN is unreachable
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: window.innerWidth >= 768,
      powerPreference: "default",
    });
  } catch {
    return;
  }

  const isNarrow = window.innerWidth < 768;
  const maxDpr = isNarrow ? 1 : 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
  camera.position.set(0, -0.35, 5.2);
  camera.lookAt(0, 0, 0);

  const segX = isNarrow ? 48 : 96;
  const segY = isNarrow ? 32 : 64;
  const geometry = new THREE.PlaneGeometry(11.5, 7.6, segX, segY);

  const uniforms = {
    uTime: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uScroll: { value: 0 },
    uFade: { value: 1 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
  });

  const silk = new THREE.Mesh(geometry, material);
  silk.rotation.x = -0.34;
  silk.rotation.z = -0.05;
  scene.add(silk);

  function resize() {
    const w = hero.clientWidth || window.innerWidth;
    const h = hero.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  }

  resize();

  const targetPointer = new THREE.Vector2(0, 0);
  let targetScroll = 0;
  let currentScroll = 0;
  let inView = true;
  let pageVisible = !document.hidden;
  let contextLost = false;
  let reduced = motionQuery.matches;
  let rafId = 0;
  const clock = new THREE.Clock();

  function updateScrollTarget() {
    const rect = hero.getBoundingClientRect();
    const total = Math.max(rect.height, 1);
    targetScroll = Math.max(0, Math.min(1, -rect.top / total));
  }

  function onPointerMove(e) {
    if (reduced) return;
    const rect = hero.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
    const y = -(((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1);
    targetPointer.set(
      Math.max(-1, Math.min(1, x)),
      Math.max(-1, Math.min(1, y))
    );
  }

  function onPointerLeave() {
    targetPointer.set(0, 0);
  }

  function renderFrame() {
    rafId = 0;
    if (!inView || !pageVisible || contextLost || reduced) return;

    const elapsed = clock.getElapsedTime();
    uniforms.uTime.value = elapsed;

    // Damped pointer & scroll interpolation
    uniforms.uPointer.value.lerp(targetPointer, 0.045);
    currentScroll += (targetScroll - currentScroll) * 0.075;
    uniforms.uScroll.value = currentScroll;

    // Smooth camera glide from fabric surface down toward the collection
    const ease = currentScroll * currentScroll * (3 - 2 * currentScroll);
    camera.position.set(
      uniforms.uPointer.value.x * 0.24,
      -0.35 - ease * 1.35 + uniforms.uPointer.value.y * 0.14,
      5.2 - ease * 1.65
    );
    camera.lookAt(
      uniforms.uPointer.value.x * 0.12,
      -ease * 1.85,
      -ease * 0.4
    );

    silk.rotation.x = -0.34 - ease * 0.18;
    uniforms.uFade.value = 1 - Math.max(0, (ease - 0.55) / 0.45) * 0.65;

    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(renderFrame);
  }

  function ensureRunning() {
    if (!rafId && inView && pageVisible && !contextLost && !reduced) {
      rafId = window.requestAnimationFrame(renderFrame);
    }
  }

  function stopLoop() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  // Render first frame synchronously and fade in smoothly
  updateScrollTarget();
  renderer.render(scene, camera);
  hero.classList.add("has-webgl");

  const observer = new IntersectionObserver(
    (entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      if (inView) {
        updateScrollTarget();
        ensureRunning();
      } else {
        stopLoop();
      }
    },
    { threshold: 0.02 }
  );
  observer.observe(hero);

  function onVisibility() {
    pageVisible = !document.hidden;
    if (pageVisible) ensureRunning();
    else stopLoop();
  }

  function onContextLost(e) {
    e.preventDefault();
    contextLost = true;
    stopLoop();
    hero.classList.remove("has-webgl");
  }

  function onContextRestored() {
    contextLost = false;
    hero.classList.add("has-webgl");
    ensureRunning();
  }

  function onMotionChange(e) {
    reduced = e.matches;
    if (reduced) {
      stopLoop();
      hero.classList.remove("has-webgl");
    } else if (!contextLost) {
      hero.classList.add("has-webgl");
      ensureRunning();
    }
  }

  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("scroll", updateScrollTarget, { passive: true });
  hero.addEventListener("pointermove", onPointerMove, { passive: true });
  hero.addEventListener("pointerleave", onPointerLeave, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  motionQuery.addEventListener("change", onMotionChange);

  ensureRunning();
}
