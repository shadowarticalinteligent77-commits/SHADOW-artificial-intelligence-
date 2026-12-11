export type RamFitStatus = 'safe' | 'tight' | 'unsafe';

export interface RamEvaluation {
  fit: RamFitStatus;
  totalRamMb: number;
  reservedForOsAndUiMb: number;
  availableForAiMb: number;
  headroomAfterLoadMb: number;
  reason: string;
}

export interface LocalModelSpec {
  id: string;
  name: string;
  quantization: string;
  repoId: string;
  diskSizeMb: number;
  ramRequiredMb: number;
  summary: string;
}

export interface CloudModelSpec {
  id: string;
  name: string;
  provider: string;
  latencyTier: string;
  summary: string;
}

export const VIVO_Y29_TARGET = {
  deviceName: 'Vivo Y29 5G',
  totalRamMb: 6144,
  osAndUiReserveMb: 3400,
};

export function evaluateModelRamFit(
  ramRequiredMb: number,
  totalRamMb = VIVO_Y29_TARGET.totalRamMb,
  reservedForOsAndUiMb = VIVO_Y29_TARGET.osAndUiReserveMb,
): RamEvaluation {
  const availableForAiMb = Math.max(0, totalRamMb - reservedForOsAndUiMb);
  const headroomAfterLoadMb = availableForAiMb - ramRequiredMb;

  if (ramRequiredMb <= 0) {
    return {
      fit: 'safe',
      totalRamMb,
      reservedForOsAndUiMb,
      availableForAiMb,
      headroomAfterLoadMb,
      reason: 'Zero local RAM footprint.',
    };
  }

  if (headroomAfterLoadMb >= 800) {
    return {
      fit: 'safe',
      totalRamMb,
      reservedForOsAndUiMb,
      availableForAiMb,
      headroomAfterLoadMb,
      reason: `Fits comfortably within 6GB RAM with ${headroomAfterLoadMb} MB safety buffer.`,
    };
  }

  if (headroomAfterLoadMb >= 250) {
    return {
      fit: 'tight',
      totalRamMb,
      reservedForOsAndUiMb,
      availableForAiMb,
      headroomAfterLoadMb,
      reason: `Usable only when background apps are closed (${headroomAfterLoadMb} MB buffer left).`,
    };
  }

  return {
    fit: 'unsafe',
    totalRamMb,
    reservedForOsAndUiMb,
    availableForAiMb,
    headroomAfterLoadMb,
    reason: `Exceeds safe 6GB RAM budget by ${Math.abs(headroomAfterLoadMb)} MB and risks Android OOM kill.`,
  };
}

export const CLOUD_MODEL_CATALOG: CloudModelSpec[] = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    provider: 'Google AI Studio (via Express Proxy)',
    latencyTier: 'Fast & Capable',
    summary: 'Primary free-tier cloud brain for daily conversation, reasoning, and SHADOW tasks.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash Lite',
    provider: 'Google AI Studio (via Express Proxy)',
    latencyTier: 'Ultra-Low Latency',
    summary: 'Lightweight cloud model optimized for rapid short answers and low data usage.',
  },
];

export const LOCAL_MODEL_CATALOG: LocalModelSpec[] = [
  {
    id: 'llama-3.2-1b-q4',
    name: 'Llama 3.2 1B Instruct',
    quantization: 'Q4_K_M (GGUF)',
    repoId: 'bartowski/Llama-3.2-1B-Instruct-GGUF',
    diskSizeMb: 775,
    ramRequiredMb: 1200,
    summary: 'Lightest offline assistant model for fast replies on 6GB RAM devices.',
  },
  {
    id: 'qwen-2.5-1.5b-q4',
    name: 'Qwen 2.5 1.5B Instruct',
    quantization: 'Q4_K_M (GGUF)',
    repoId: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
    diskSizeMb: 1120,
    ramRequiredMb: 1650,
    summary: 'Balanced 1.5B offline model with strong instruction following.',
  },
  {
    id: 'gemma-2-2b-q4',
    name: 'Gemma 2 2B Instruct',
    quantization: 'Q4_K_M (GGUF)',
    repoId: 'bartowski/gemma-2-2b-it-GGUF',
    diskSizeMb: 1680,
    ramRequiredMb: 2350,
    summary: 'Higher-quality offline reasoning; close heavy apps before loading.',
  },
  {
    id: 'llama-3.1-8b-q4',
    name: 'Llama 3.1 8B Instruct',
    quantization: 'Q4_K_M (GGUF)',
    repoId: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF',
    diskSizeMb: 4920,
    ramRequiredMb: 5600,
    summary: 'Blocked on Vivo Y29 5G (6GB RAM) to prevent out-of-memory crashes.',
  },
];
