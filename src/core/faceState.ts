export type FaceState = 'idle' | 'listening' | 'thinking' | 'speaking';
export type PerformanceProfile = 'balanced' | 'battery' | 'reduced';

export interface FaceAnimationTargets {
  ringSpeed: number;
  coreSpinSpeed: number;
  eyeEmissive: number;
  jawAmplitude: number;
  headBobAmplitude: number;
  haloSpread: number;
}

export interface RenderBudget {
  targetFps: number;
  minFrameIntervalMs: number;
  pixelRatio: number;
  enableShadows: boolean;
  nodeCount: number;
  animateContinuous: boolean;
}

export function getFaceAnimationTargets(
  state: FaceState,
  glowIntensity: number,
): FaceAnimationTargets {
  const clampedGlow = Math.max(0.2, Math.min(2, glowIntensity));

  switch (state) {
    case 'listening':
      return {
        ringSpeed: 0.9,
        coreSpinSpeed: 1.35,
        eyeEmissive: 1.8 * clampedGlow,
        jawAmplitude: 0.015,
        headBobAmplitude: 0.03,
        haloSpread: 1.08,
      };
    case 'thinking':
      return {
        ringSpeed: 2.1,
        coreSpinSpeed: 2.8,
        eyeEmissive: 1.55 * clampedGlow,
        jawAmplitude: 0.0,
        headBobAmplitude: 0.018,
        haloSpread: 0.96,
      };
    case 'speaking':
      return {
        ringSpeed: 1.25,
        coreSpinSpeed: 1.7,
        eyeEmissive: 2.0 * clampedGlow,
        jawAmplitude: 0.14,
        headBobAmplitude: 0.045,
        haloSpread: 1.12,
      };
    case 'idle':
    default:
      return {
        ringSpeed: 0.35,
        coreSpinSpeed: 0.5,
        eyeEmissive: 1.05 * clampedGlow,
        jawAmplitude: 0.0,
        headBobAmplitude: 0.022,
        haloSpread: 1.0,
      };
  }
}

export function getRenderBudget(
  profile: PerformanceProfile,
  isSoftwareGl: boolean,
  devicePixelRatio = 1,
): RenderBudget {
  if (isSoftwareGl) {
    return {
      targetFps: 12,
      minFrameIntervalMs: 80,
      pixelRatio: 1,
      enableShadows: false,
      nodeCount: 28,
      animateContinuous: profile !== 'reduced',
    };
  }

  if (profile === 'reduced') {
    return {
      targetFps: 15,
      minFrameIntervalMs: 66,
      pixelRatio: 1,
      enableShadows: false,
      nodeCount: 24,
      animateContinuous: false,
    };
  }

  if (profile === 'battery') {
    return {
      targetFps: 30,
      minFrameIntervalMs: 33,
      pixelRatio: Math.min(devicePixelRatio, 1.25),
      enableShadows: false,
      nodeCount: 36,
      animateContinuous: true,
    };
  }

  return {
    targetFps: 60,
    minFrameIntervalMs: 16,
    pixelRatio: Math.min(devicePixelRatio, 2),
    enableShadows: true,
    nodeCount: 48,
    animateContinuous: true,
  };
}
