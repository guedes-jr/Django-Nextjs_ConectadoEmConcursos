"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Sound = "key" | "correct" | "wrong" | "timeout" | "level" | "warning";
const preferenceKey = "mental-sounds-enabled";
const notes: Record<Sound, { frequencies: number[]; duration: number; volume: number }> = {
  key: { frequencies: [520], duration: 0.035, volume: 0.025 },
  correct: { frequencies: [660, 880], duration: 0.09, volume: 0.07 },
  wrong: { frequencies: [330, 220], duration: 0.12, volume: 0.07 },
  timeout: { frequencies: [440, 330, 220], duration: 0.13, volume: 0.07 },
  level: { frequencies: [523, 659, 784, 1047], duration: 0.11, volume: 0.07 },
  warning: { frequencies: [440], duration: 0.08, volume: 0.04 },
};

export function useMentalSounds() {
  const [enabled, setEnabled] = useState(true);
  const context = useRef<AudioContext | null>(null);

  useEffect(() => {
    try { if (localStorage.getItem(preferenceKey) === "false") setEnabled(false); } catch { /* A preferência é opcional. */ }
    return () => { if (context.current) void context.current.close(); };
  }, []);

  const unlock = useCallback(() => {
    try {
      if (!context.current) context.current = new AudioContext();
      if (context.current.state === "suspended") void context.current.resume().catch(() => {});
    } catch { /* O treino continua mesmo sem áudio. */ }
  }, []);

  const play = useCallback((sound: Sound) => {
    if (!enabled) return;
    try {
      const audio = context.current;
      if (!audio || audio.state !== "running") return;
      const { frequencies, duration, volume } = notes[sound];
      frequencies.forEach((frequency, index) => {
        const start = audio.currentTime + index * duration;
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        oscillator.connect(gain); gain.connect(audio.destination);
        oscillator.start(start); oscillator.stop(start + duration);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      });
    } catch { /* Áudio indisponível não interrompe a partida. */ }
  }, [enabled]);

  const toggle = useCallback(() => {
    const next = !enabled;
    if (next) unlock();
    setEnabled(next);
    try { localStorage.setItem(preferenceKey, String(next)); } catch { /* A preferência é opcional. */ }
  }, [enabled, unlock]);

  return { enabled, unlock, play, toggle };
}
