import { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type { PerformanceProfile } from '../core/faceState';
import type { SqliteDiagnostics } from '../core/syncProtocol';
import {
  getConfiguredBackendBaseUrl,
  saveConfiguredBackendBaseUrl,
} from '../core/apiConfig';
import { getAndroidBridgeStatus, requestNativeAction } from '../native/androidBridge';
import { AuthSyncCard } from './AuthSyncCard';

interface SettingsPanelProps {
  performanceProfile: PerformanceProfile;
  onPerformanceProfileChange: (profile: PerformanceProfile) => void;
  glowIntensity: number;
  onGlowIntensityChange: (val: number) => void;
  voiceSpeed: number;
  onVoiceSpeedChange: (val: number) => void;
  voicePitch: number;
  onVoicePitchChange: (val: number) => void;
  voiceVolume: number;
  onVoiceVolumeChange: (val: number) => void;
  serverHealthLabel: string;
  onRefreshHealth: () => Promise<void>;
  sqliteDiagnostics: SqliteDiagnostics;
  supabaseConfigured: boolean;
  user: User | null;
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string, displayName: string) => Promise<string | null>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

const PROFILES: Array<{ value: PerformanceProfile; label: string; detail: string }> = [
  {
    value: 'balanced',
    label: 'Balanced (60 FPS)',
    detail: 'Smooth 3D rendering when plugged in or normal battery.',
  },
  {
    value: 'battery',
    label: 'Battery Saver (30 FPS)',
    detail: 'Recommended for Vivo Y29 5G daily use; lowers pixel scale and GPU load.',
  },
  {
    value: 'reduced',
    label: 'Reduced Motion',
    detail: 'Pauses continuous 3D orbital animation to save maximum battery.',
  },
];

export function SettingsPanel({
  performanceProfile,
  onPerformanceProfileChange,
  glowIntensity,
  onGlowIntensityChange,
  voiceSpeed,
  onVoiceSpeedChange,
  voicePitch,
  onVoicePitchChange,
  voiceVolume,
  onVoiceVolumeChange,
  serverHealthLabel,
  onRefreshHealth,
  sqliteDiagnostics,
  supabaseConfigured,
  user,
  isOnline,
  isSyncing,
  lastSyncedAt,
  syncError,
  onSignIn,
  onSignUp,
  onSignOut,
  onSyncNow,
}: SettingsPanelProps) {
  const androidBridge = getAndroidBridgeStatus();
  const [bridgeCheckMessage, setBridgeCheckMessage] = useState<string>('');
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [backendUrlInput, setBackendUrlInput] = useState<string>(() =>
    getConfiguredBackendBaseUrl(),
  );
  const [backendUrlStatus, setBackendUrlStatus] = useState<string>('');

  const handleVerifyServer = async () => {
    setCheckingHealth(true);
    await onRefreshHealth();
    setCheckingHealth(false);
  };

  const handleSaveBackendUrl = async () => {
    try {
      const saved = saveConfiguredBackendBaseUrl(backendUrlInput);
      setBackendUrlInput(saved);
      setBackendUrlStatus(
        saved
          ? `Backend URL saved: ${saved}`
          : 'Cleared custom URL (using local same-origin /api).',
      );
      await onRefreshHealth();
    } catch (err) {
      setBackendUrlStatus(err instanceof Error ? err.message : 'Invalid URL.');
    }
  };

  const handleTestNativeBridge = async () => {
    const res = await requestNativeAction('Open Android Settings');
    setBridgeCheckMessage(res.reason);
  };

  return (
    <section aria-label="System Settings" className="space-y-4">
      <AuthSyncCard
        sqliteDiagnostics={sqliteDiagnostics}
        supabaseConfigured={supabaseConfigured}
        user={user}
        isOnline={isOnline}
        isSyncing={isSyncing}
        lastSyncedAt={lastSyncedAt}
        syncError={syncError}
        onSignIn={onSignIn}
        onSignUp={onSignUp}
        onSignOut={onSignOut}
        onSyncNow={onSyncNow}
      />

      {/* Performance & 3D Core */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-4">
        <h2 className="font-display text-lg font-semibold text-zinc-100">
          Device Optimization & 3D Core
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PROFILES.map((item) => {
            const active = performanceProfile === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => onPerformanceProfileChange(item.value)}
                className={`text-left p-4 rounded-xl border transition-colors min-h-[44px] ${
                  active
                    ? 'bg-red-950/40 border-red-600/70'
                    : 'bg-[#07070b] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="font-display text-sm font-semibold text-zinc-100">
                  {item.label}
                </div>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{item.detail}</p>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 pt-2 border-t border-white/10">
          <div>
            <div className="flex justify-between text-xs text-zinc-300 mb-2">
              <label htmlFor="glow-slider">3D Visor Glow</label>
              <span className="font-mono-tabular">{glowIntensity.toFixed(1)}x</span>
            </div>
            <input
              id="glow-slider"
              type="range"
              min={0.4}
              max={1.8}
              step={0.1}
              value={glowIntensity}
              onChange={(e) => onGlowIntensityChange(Number(e.target.value))}
              className="w-full accent-red-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs text-zinc-300 mb-2">
              <label htmlFor="voice-volume-slider">Voice Volume</label>
              <span className="font-mono-tabular">{Math.round(voiceVolume * 100)}%</span>
            </div>
            <input
              id="voice-volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={voiceVolume}
              onChange={(e) => onVoiceVolumeChange(Number(e.target.value))}
              className="w-full accent-red-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs text-zinc-300 mb-2">
              <label htmlFor="voice-rate-slider">Voice Speed</label>
              <span className="font-mono-tabular">{voiceSpeed.toFixed(1)}x</span>
            </div>
            <input
              id="voice-rate-slider"
              type="range"
              min={0.7}
              max={1.5}
              step={0.1}
              value={voiceSpeed}
              onChange={(e) => onVoiceSpeedChange(Number(e.target.value))}
              className="w-full accent-red-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs text-zinc-300 mb-2">
              <label htmlFor="voice-pitch-slider">Voice Pitch</label>
              <span className="font-mono-tabular">{voicePitch.toFixed(1)}</span>
            </div>
            <input
              id="voice-pitch-slider"
              type="range"
              min={0.6}
              max={1.4}
              step={0.1}
              value={voicePitch}
              onChange={(e) => onVoicePitchChange(Number(e.target.value))}
              className="w-full accent-red-600 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Express Backend & Capacitor Bridge Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-zinc-100">
            Backend Server & Key Safety
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Status: <span className="text-zinc-200">{serverHealthLabel}</span>
          </p>
          <p className="text-xs text-zinc-400 leading-relaxed">
            API keys remain strictly server-side in environment variables and are never sent to the
            browser or packaged into the APK.
          </p>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <label htmlFor="backend-url-input" className="block text-xs text-zinc-300">
              Hosted Express URL (Optional for Android APK)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="backend-url-input"
                type="url"
                value={backendUrlInput}
                onChange={(e) => setBackendUrlInput(e.target.value)}
                placeholder="Same-origin /api (or https://your-shadow-server)"
                className="flex-1 min-w-[200px] min-h-[42px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
              />
              <button
                type="button"
                onClick={handleSaveBackendUrl}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-zinc-100"
              >
                Save URL
              </button>
            </div>
            {backendUrlStatus && <p className="text-xs text-red-300">{backendUrlStatus}</p>}
          </div>

          <button
            type="button"
            onClick={handleVerifyServer}
            disabled={checkingHealth}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-sm font-medium text-zinc-100 transition-colors"
          >
            {checkingHealth ? 'Checking...' : 'Verify Express Backend'}
          </button>
        </div>

        <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-zinc-100">
            Capacitor Android Readiness
          </h3>
          <p className="text-xs text-zinc-400 font-mono-tabular">
            Package: {androidBridge.packageId} · Runtime: {androidBridge.platform} ·{' '}
            {androidBridge.targetDevice}
          </p>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Staged native modules ({androidBridge.stagedVoiceFiles.length} files in{' '}
            <span className="font-mono-tabular text-zinc-300">android-native/</span>): Kotlin voice
            plugin, foreground wake-word service, Gradle overlay, and 5.1 MB INT8 Sherpa-ONNX model.
          </p>
          <button
            type="button"
            onClick={handleTestNativeBridge}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-sm font-medium text-zinc-100 transition-colors"
          >
            Check Android Bridge
          </button>
          {bridgeCheckMessage && (
            <p className="text-xs text-red-400">{bridgeCheckMessage}</p>
          )}
        </div>
      </div>
    </section>
  );
}
