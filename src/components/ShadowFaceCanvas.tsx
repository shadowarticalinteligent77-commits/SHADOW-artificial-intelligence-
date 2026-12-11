import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  type FaceState,
  type PerformanceProfile,
  getFaceAnimationTargets,
  getRenderBudget,
} from '../core/faceState';
import { buildShadowFaceRig } from '../three/faceBuilder';

interface ShadowFaceCanvasProps {
  faceState: FaceState;
  glowIntensity: number;
  performanceProfile: PerformanceProfile;
  voiceLevel?: number;
}

const _dummy = new THREE.Object3D();

function detectSoftwareWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function ShadowFaceCanvas({
  faceState,
  glowIntensity,
  performanceProfile,
  voiceLevel = 0,
}: ShadowFaceCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const stateRef = useRef<FaceState>(faceState);
  const glowRef = useRef<number>(glowIntensity);
  const profileRef = useRef<PerformanceProfile>(performanceProfile);
  const voiceRef = useRef<number>(voiceLevel);
  const pointerRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    stateRef.current = faceState;
  }, [faceState]);

  useEffect(() => {
    glowRef.current = glowIntensity;
  }, [glowIntensity]);

  useEffect(() => {
    profileRef.current = performanceProfile;
  }, [performanceProfile]);

  useEffect(() => {
    voiceRef.current = voiceLevel;
  }, [voiceLevel]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGl();
    const initialBudget = getRenderBudget(
      profileRef.current,
      isSoftwareGl,
      window.devicePixelRatio || 1,
    );

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(initialBudget.pixelRatio);
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0x050507, 1);

    const width = Math.max(container.clientWidth, 240);
    const height = Math.max(container.clientHeight, 240);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050507);
    scene.fog = new THREE.FogExp2(0x050507, 0.06);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
    camera.position.set(0, 0.1, 5.05);
    camera.lookAt(0, 0.06, 0);

    // Three-point studio + crimson rim lighting
    const hemiLight = new THREE.HemisphereLight(0x94a3b8, 0x1a0505, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1f2, 1.85);
    keyLight.position.set(2.8, 3.2, 3.5);
    scene.add(keyLight);

    const crimsonRim = new THREE.PointLight(0xef4444, 5.2, 12, 1.5);
    crimsonRim.position.set(-2.2, 1.0, -1.6);
    scene.add(crimsonRim);

    const fillCrimson = new THREE.PointLight(0x991b1b, 2.8, 10, 1.5);
    fillCrimson.position.set(2.0, -1.5, 2.2);
    scene.add(fillCrimson);

    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const rig = buildShadowFaceRig(maxAnisotropy, initialBudget.nodeCount);
    scene.add(rig.root);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const handleContextRestored = () => {
      setWebglUnavailable(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      pointerRef.current.x = THREE.MathUtils.clamp(nx, -1, 1);
      pointerRef.current.y = THREE.MathUtils.clamp(ny, -1, 1);
    };
    const handlePointerLeave = () => {
      pointerRef.current.x = 0;
      pointerRef.current.y = 0;
    };
    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerleave', handlePointerLeave);

    const handleResize = () => {
      if (!container) return;
      const nextW = Math.max(container.clientWidth, 240);
      const nextH = Math.max(container.clientHeight, 240);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastRenderTimestamp = 0;
    let currentSpread = 1;
    let currentGlow = 1.1;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function renderFrame(now: number) {
      if (disposed) return;

      const budget = getRenderBudget(
        profileRef.current,
        isSoftwareGl,
        window.devicePixelRatio || 1,
      );
      if (renderer.getPixelRatio() !== budget.pixelRatio) {
        renderer.setPixelRatio(budget.pixelRatio);
      }

      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.1);

      if (budget.animateContinuous) {
        elapsed += dt;
      }

      const targets = getFaceAnimationTargets(stateRef.current, glowRef.current);

      // Exponentially damped pointer tracking & subtle organic float
      const targetRotY = pointerRef.current.x * 0.28 + Math.sin(elapsed * 0.65) * 0.06;
      const targetRotX = pointerRef.current.y * 0.16 + Math.cos(elapsed * 0.45) * 0.03;
      rig.headGroup.rotation.y = THREE.MathUtils.damp(
        rig.headGroup.rotation.y,
        targetRotY,
        4.5,
        dt,
      );
      rig.headGroup.rotation.x = THREE.MathUtils.damp(
        rig.headGroup.rotation.x,
        targetRotX,
        4.5,
        dt,
      );
      rig.headGroup.position.y = Math.sin(elapsed * 1.4) * targets.headBobAmplitude;

      // Inner lattice & orbital rings
      rig.innerCore.rotation.y += dt * targets.coreSpinSpeed * 0.6;
      rig.innerCore.rotation.x += dt * targets.coreSpinSpeed * 0.25;
      rig.outerRing.rotation.z += dt * targets.ringSpeed * 0.55;
      rig.innerRing.rotation.z -= dt * targets.ringSpeed * 0.85;
      rig.innerRing.rotation.y += dt * targets.ringSpeed * 0.35;

      // Smoothly modulate eye/voice glow & jaw articulation
      const speakingMod =
        stateRef.current === 'speaking'
          ? 0.5 + 0.5 * Math.sin(elapsed * 14) + voiceRef.current * 0.6
          : stateRef.current === 'listening'
            ? voiceRef.current * 0.8
            : 0;

      currentGlow = THREE.MathUtils.damp(
        currentGlow,
        targets.eyeEmissive + speakingMod * 0.45,
        8,
        dt,
      );
      rig.eyeMaterial.emissiveIntensity = currentGlow;
      rig.ringGlowMaterial.emissiveIntensity = 0.5 + currentGlow * 0.35;

      const jawOffset =
        stateRef.current === 'speaking'
          ? -Math.abs(Math.sin(elapsed * 13)) * targets.jawAmplitude - voiceRef.current * 0.05
          : -targets.jawAmplitude * (0.5 + 0.5 * Math.sin(elapsed * 4));
      rig.jawGroup.position.y = THREE.MathUtils.damp(
        rig.jawGroup.position.y,
        -0.44 + jawOffset,
        14,
        dt,
      );
      const barScaleX = stateRef.current === 'speaking' ? 0.75 + Math.abs(Math.sin(elapsed * 15)) * 0.65 : 0.65;
      rig.voiceBar.scale.x = THREE.MathUtils.damp(rig.voiceBar.scale.x, barScaleX, 14, dt);

      // Halo node spread
      currentSpread = THREE.MathUtils.damp(currentSpread, targets.haloSpread, 5, dt);
      for (let i = 0; i < rig.nodeCount; i++) {
        const bx = rig.nodeBasePositions[i * 3];
        const by = rig.nodeBasePositions[i * 3 + 1];
        const bz = rig.nodeBasePositions[i * 3 + 2];
        const orbitAngle = elapsed * targets.ringSpeed * 0.22;
        const cosA = Math.cos(orbitAngle);
        const sinA = Math.sin(orbitAngle);
        _dummy.position.set(
          (bx * cosA - bz * sinA) * currentSpread,
          by + Math.sin(elapsed * 1.5 + i) * 0.03,
          (bx * sinA + bz * cosA) * currentSpread,
        );
        _dummy.rotation.set(elapsed * 0.5 + i, elapsed * 0.3, 0);
        _dummy.scale.setScalar(0.8 + (i % 3) * 0.16);
        _dummy.updateMatrix();
        rig.haloNodes.setMatrixAt(i, _dummy.matrix);
      }
      rig.haloNodes.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);
      lastRenderTimestamp = now;

      if (isSoftwareGl) {
        afterDraw(() => renderFrame(performance.now()));
      } else {
        frameId = requestAnimationFrame((nextNow) => {
          if (nextNow - lastRenderTimestamp >= budget.minFrameIntervalMs - 2) {
            renderFrame(nextNow);
          } else {
            frameId = requestAnimationFrame(renderFrame);
          }
        });
      }
    }

    frameId = requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      rig.dispose();
      envTexture.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglUnavailable) {
    return (
      <div
        data-testid="shadow-face-canvas"
        data-face-state={faceState}
        className="w-full h-full flex flex-col items-center justify-center bg-[#07070b] border border-red-900/30 rounded-2xl p-6 text-center"
      >
        <div className="w-24 h-24 rounded-full border border-red-600/50 flex items-center justify-center mb-3 bg-red-950/20">
          <div className="w-10 h-10 rotate-45 border-2 border-red-500" />
        </div>
        <p className="font-display text-sm font-semibold text-zinc-100">SHADOW Core Graphics Fallback</p>
        <p className="text-xs text-zinc-400 mt-1">WebGL context unavailable on this browser session.</p>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="shadow-face-canvas"
      data-face-state={faceState}
      aria-label={`SHADOW AI 3D core in ${faceState} state`}
      className="w-full h-full relative rounded-2xl overflow-hidden bg-[#050507]"
    />
  );
}
