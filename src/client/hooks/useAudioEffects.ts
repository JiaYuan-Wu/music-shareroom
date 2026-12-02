import { useEffect, useRef, type RefObject } from 'react';
import type { AudioEffectPreset } from '../../shared/types';

export interface AudioEffectPresetConfig {
  id: AudioEffectPreset;
  label: string;
  lowGainDb: number;
  midGainDb: number;
  highGainDb: number;
}

export const AUDIO_EFFECT_PRESETS: Record<AudioEffectPreset, AudioEffectPresetConfig> = {
  flat: {
    id: 'flat',
    label: '原声',
    lowGainDb: 0,
    midGainDb: 0,
    highGainDb: 0,
  },
  bass: {
    id: 'bass',
    label: '重低音',
    lowGainDb: 7,
    midGainDb: -1,
    highGainDb: 1,
  },
  vocal: {
    id: 'vocal',
    label: '人声',
    lowGainDb: -2,
    midGainDb: 5,
    highGainDb: 2,
  },
  pop: {
    id: 'pop',
    label: '流行',
    lowGainDb: 3,
    midGainDb: 2,
    highGainDb: 4,
  },
  live: {
    id: 'live',
    label: '现场',
    lowGainDb: 4,
    midGainDb: -1,
    highGainDb: 5,
  },
};

interface AudioGraphNodes {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  lowFilter: BiquadFilterNode;
  midFilter: BiquadFilterNode;
  highFilter: BiquadFilterNode;
}

const audioGraphMap = new WeakMap<HTMLAudioElement, AudioGraphNodes>();

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function ensureAudioGraph(audio: HTMLAudioElement): AudioGraphNodes | null {
  const existing = audioGraphMap.get(audio);
  if (existing) return existing;

  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audio);

    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'lowshelf';
    lowFilter.frequency.value = 120;

    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'peaking';
    midFilter.frequency.value = 1000;
    midFilter.Q.value = 1;

    const highFilter = ctx.createBiquadFilter();
    highFilter.type = 'highshelf';
    highFilter.frequency.value = 6000;

    source.connect(lowFilter);
    lowFilter.connect(midFilter);
    midFilter.connect(highFilter);
    highFilter.connect(ctx.destination);

    const nodes: AudioGraphNodes = {
      ctx,
      source,
      lowFilter,
      midFilter,
      highFilter,
    };
    audioGraphMap.set(audio, nodes);
    return nodes;
  } catch {
    return null;
  }
}

export function useAudioEffects(
  audioRef: RefObject<HTMLAudioElement | null>,
  preset: AudioEffectPreset,
): void {
  const presetRef = useRef<AudioEffectPreset>(preset);
  presetRef.current = preset;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    // 默认原声（flat）且尚未挂载 AudioContext 时，保持 <audio> 原生直出，
    // 避免浏览器在未交互前将 AudioContext 置为 suspended 导致“正在播放却无声”。
    if (!audioGraphMap.has(audio) && preset === 'flat') {
      return;
    }

    const nodes = ensureAudioGraph(audio);
    if (!nodes) return;

    const config = AUDIO_EFFECT_PRESETS[preset] ?? AUDIO_EFFECT_PRESETS.flat;
    nodes.lowFilter.gain.value = config.lowGainDb;
    nodes.midFilter.gain.value = config.midGainDb;
    nodes.highFilter.gain.value = config.highGainDb;

    if (nodes.ctx.state === 'suspended') {
      void nodes.ctx.resume().catch(() => {});
    }
  }, [audioRef, preset]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const syncAndResume = () => {
      const existing = audioGraphMap.get(audio);
      if (!existing && presetRef.current === 'flat') {
        return;
      }
      const nodes = existing ?? ensureAudioGraph(audio);
      if (!nodes) return;
      const config = AUDIO_EFFECT_PRESETS[presetRef.current] ?? AUDIO_EFFECT_PRESETS.flat;
      nodes.lowFilter.gain.value = config.lowGainDb;
      nodes.midFilter.gain.value = config.midGainDb;
      nodes.highFilter.gain.value = config.highGainDb;
      if (nodes.ctx.state === 'suspended') {
        void nodes.ctx.resume().catch(() => {});
      }
    };

    audio.addEventListener('play', syncAndResume);
    audio.addEventListener('playing', syncAndResume);
    window.addEventListener('pointerdown', syncAndResume, { passive: true });
    window.addEventListener('keydown', syncAndResume, { passive: true });
    return () => {
      audio.removeEventListener('play', syncAndResume);
      audio.removeEventListener('playing', syncAndResume);
      window.removeEventListener('pointerdown', syncAndResume);
      window.removeEventListener('keydown', syncAndResume);
    };
  }, [audioRef]);
}
