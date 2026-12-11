import {
  CLOUD_MODEL_CATALOG,
  LOCAL_MODEL_CATALOG,
  VIVO_Y29_TARGET,
  evaluateModelRamFit,
} from '../core/ramBudget';

interface ModelsPanelProps {
  selectedCloudModelId: string;
  onSelectCloudModel: (id: string) => void;
}

export function ModelsPanel({
  selectedCloudModelId,
  onSelectCloudModel,
}: ModelsPanelProps) {
  const sampleEvaluation = evaluateModelRamFit(1650);

  return (
    <section aria-label="AI Models" className="space-y-4">
      {/* Device RAM Guardrail Overview */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-zinc-100">
            Target Device RAM Budget
          </h2>
          <p className="text-xs text-zinc-400 font-mono-tabular">
            {VIVO_Y29_TARGET.deviceName} · {(VIVO_Y29_TARGET.totalRamMb / 1024).toFixed(0)} GB Total
            RAM · ~{(sampleEvaluation.availableForAiMb / 1024).toFixed(1)} GB Safe AI Window
          </p>
        </div>
        <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
          Android OS and the SHADOW UI reserve roughly 3.4 GB RAM. Only quantized 1B–2B local
          models are permitted on-device so Android does not terminate the assistant.
        </p>
      </div>

      {/* Cloud Models */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-zinc-100">
            Cloud Models (Google AI Studio)
          </h3>
          <span className="text-xs text-red-400">Backend Proxy · Phase 3 Pending</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {CLOUD_MODEL_CATALOG.map((model) => {
            const selected = model.id === selectedCloudModelId;
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => onSelectCloudModel(model.id)}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  selected
                    ? 'bg-red-950/35 border-red-600/70'
                    : 'bg-[#07070b] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-zinc-100">
                    {model.name}
                  </span>
                  <span className="text-xs text-zinc-400 font-mono-tabular">
                    {selected ? 'Default Selected' : model.latencyTier}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{model.summary}</p>
                <p className="text-xs text-zinc-500 mt-2">{model.provider}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Downloadable Local Models */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-zinc-100">
            Downloadable Offline Models (Hugging Face GGUF)
          </h3>
          <span className="text-xs text-zinc-400">Local Engine · Phase 5 Pending</span>
        </div>

        <div className="divide-y divide-white/10">
          {LOCAL_MODEL_CATALOG.map((model) => {
            const evalResult = evaluateModelRamFit(model.ramRequiredMb);
            const fitColor =
              evalResult.fit === 'safe'
                ? 'text-zinc-200'
                : evalResult.fit === 'tight'
                  ? 'text-amber-400'
                  : 'text-red-400';

            return (
              <div
                key={model.id}
                className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="font-display text-sm font-semibold text-zinc-100">
                      {model.name}
                    </span>
                    <span className="text-xs text-zinc-400 font-mono-tabular">
                      {model.quantization} · {model.diskSizeMb} MB disk · {model.ramRequiredMb} MB RAM
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">{model.summary}</p>
                  <p className={`text-xs mt-1 ${fitColor}`}>{evalResult.reason}</p>
                </div>

                <div className="shrink-0 text-xs font-mono-tabular text-zinc-400">
                  {evalResult.fit === 'unsafe'
                    ? 'Blocked (>6GB Limit)'
                    : 'Not Downloaded (Phase 5)'}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
