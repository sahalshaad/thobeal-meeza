"use client";

import { useEffect, useRef } from "react";

export function HeroSilk() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const hero = canvas?.closest(".hero");
    if (!canvas || !hero) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motionQuery.matches) return;

    let disposed = false;
    let rafId = 0;
    let cleanup: (() => void) | null = null;

    const boot = async () => {
      try {
        const test = document.createElement("canvas");
        if (!window.WebGLRenderingContext || !(test.getContext("webgl2") || test.getContext("webgl"))) return;
        const THREE = await import("three");
        if (disposed) return;

        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: window.innerWidth >= 768,
          powerPreference: "default",
        });
        const isNarrow = window.innerWidth < 768;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isNarrow ? 1 : 1.5));

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
        camera.position.set(0, -0.35, 5.2);
        camera.lookAt(0, 0, 0);

        const geometry = new THREE.PlaneGeometry(11.5, 7.6, isNarrow ? 40 : 80, isNarrow ? 28 : 56);
        const uniforms = {
          uTime: { value: 0 },
          uPointer: { value: new THREE.Vector2(0, 0) },
          uScroll: { value: 0 },
          uFade: { value: 1 },
        };

        const material = new THREE.ShaderMaterial({
          uniforms,
          transparent: true,
          depthWrite: false,
          vertexShader: `
            uniform float uTime;
            uniform vec2 uPointer;
            uniform float uScroll;
            varying vec2 vUv;
            varying vec3 vNormalDir;
            varying vec3 vWorldPos;
            varying float vCrest;
            float silkHeight(vec2 p, float t) {
              float w1 = sin(p.x * 1.15 + t * 0.42 + cos(p.y * 0.72 - t * 0.26) * 1.1) * 0.34;
              float w2 = sin(p.y * 1.55 - t * 0.34 + p.x * 0.55) * 0.20;
              float w3 = cos((p.x * 2.1 - p.y * 1.65) + t * 0.58) * 0.085;
              float drape = -0.042 * (p.x * p.x * 0.085 + p.y * p.y * 0.06);
              vec2 ptr = uPointer * vec2(4.2, 2.7);
              float d = length(p - ptr);
              float ripple = exp(-d * d * 0.24) * 0.26 * sin(d * 2.4 - t * 1.4 + 0.8);
              float settle = 1.0 - smoothstep(0.0, 1.0, uScroll) * 0.28;
              return (w1 + w2 + w3 + drape + ripple) * settle;
            }
            void main() {
              vUv = uv;
              vec3 pos = position;
              float h = silkHeight(pos.xy, uTime);
              pos.z += h;
              float eps = 0.06;
              float hx = silkHeight(pos.xy + vec2(eps, 0.0), uTime);
              float hy = silkHeight(pos.xy + vec2(0.0, eps), uTime);
              vec3 localNormal = normalize(cross(normalize(vec3(eps, 0.0, hx - h)), normalize(vec3(0.0, eps, hy - h))));
              vec4 wp = modelMatrix * vec4(pos, 1.0);
              vWorldPos = wp.xyz;
              vNormalDir = normalize(normalMatrix * localNormal);
              vCrest = h;
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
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
              vec3 L1 = normalize(vec3(0.58 + uPointer.x * 0.28, 0.74 - uPointer.y * 0.22, 0.88));
              float diff1 = max(dot(N, L1), 0.0);
              vec3 H1 = normalize(L1 + V);
              float specBroad = pow(max(dot(N, H1), 0.0), 8.5);
              float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
              vec3 silkIvory = vec3(0.98, 0.96, 0.92);
              vec3 silkShadow = vec3(0.84, 0.80, 0.73);
              vec3 champagne = vec3(0.72, 0.61, 0.40);
              float lineA = abs(fract(vUv.x * 16.0 + vUv.y * 7.5) - 0.5);
              float threadA = smoothstep(0.010, 0.0, lineA);
              float selvedge = smoothstep(0.0020, 0.0, abs(vUv.y - 0.14));
              float goldMask = clamp(threadA * 0.42 + selvedge * 0.75, 0.0, 1.0);
              float foldGlow = clamp(vCrest * 0.9 + 0.48, 0.0, 1.0);
              vec3 color = mix(silkShadow, silkIvory, foldGlow);
              color += vec3(1.0, 0.98, 0.94) * specBroad * 0.24 + champagne * rim * 0.18;
              float goldAlpha = goldMask * (0.26 + 0.74 * clamp(specBroad * 1.45 + diff1 * 0.35, 0.0, 1.0));
              color = mix(color, champagne, clamp(goldAlpha * 0.9, 0.0, 0.85));
              float edgeX = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
              float edgeY = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
              float alpha = (0.09 + foldGlow * 0.08 + goldAlpha * 0.32 + specBroad * 0.08) * edgeX * edgeY;
              gl_FragColor = vec4(color, alpha * uFade);
            }
          `,
        });

        const silk = new THREE.Mesh(geometry, material);
        silk.rotation.x = -0.34;
        silk.rotation.z = -0.05;
        scene.add(silk);

        const resize = () => {
          const w = hero.clientWidth || window.innerWidth;
          const h = hero.clientHeight || window.innerHeight;
          renderer.setSize(w, h, false);
          camera.aspect = w / Math.max(h, 1);
          camera.updateProjectionMatrix();
        };
        resize();

        const targetPointer = new THREE.Vector2(0, 0);
        const clock = new THREE.Clock();
        let inView = true;

        const frame = () => {
          if (disposed || !inView || document.hidden) return;
          uniforms.uTime.value = clock.getElapsedTime();
          uniforms.uPointer.value.lerp(targetPointer, 0.05);
          renderer.render(scene, camera);
          rafId = requestAnimationFrame(frame);
        };

        const observer = new IntersectionObserver((entries) => {
          inView = entries.some((en) => en.isIntersecting);
          if (inView && !rafId) rafId = requestAnimationFrame(frame);
        });
        observer.observe(hero);

        const onPointer = (e: Event) => {
          const pe = e as PointerEvent;
          const rect = hero.getBoundingClientRect();
          targetPointer.set(
            ((pe.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
            -(((pe.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1)
          );
        };
        const onLeave = () => targetPointer.set(0, 0);

        window.addEventListener("resize", resize, { passive: true });
        hero.addEventListener("pointermove", onPointer, { passive: true });
        hero.addEventListener("pointerleave", onLeave, { passive: true });
        hero.classList.add("has-webgl");
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(frame);

        cleanup = () => {
          observer.disconnect();
          window.removeEventListener("resize", resize);
          hero.removeEventListener("pointermove", onPointer);
          hero.removeEventListener("pointerleave", onLeave);
          hero.classList.remove("has-webgl");
          geometry.dispose();
          material.dispose();
          renderer.dispose();
        };
      } catch {
        // Static hero image remains visible
      }
    };

    const t = window.setTimeout(boot, 120);
    return () => {
      disposed = true;
      window.clearTimeout(t);
      if (rafId) cancelAnimationFrame(rafId);
      cleanup?.();
    };
  }, []);

  return <canvas ref={canvasRef} id="hero-canvas" aria-hidden="true" />;
}
