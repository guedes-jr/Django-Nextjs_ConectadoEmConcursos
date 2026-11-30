"use client";

export const AVATAR_PRESETS = [
  { id: "student-blue", emoji: "🧑🏽‍🎓", label: "Estudante azul", tone: "from-blue-700 to-blue-500" },
  { id: "student-sky", emoji: "👩🏽‍🎓", label: "Estudante céu", tone: "from-sky-700 to-cyan-500" },
  { id: "student-gold", emoji: "🧑🏻‍🎓", label: "Estudante dourado", tone: "from-amber-700 to-yellow-500" },
  { id: "student-navy", emoji: "👨🏻‍🎓", label: "Estudante marinho", tone: "from-indigo-950 to-blue-700" },
  { id: "student-green", emoji: "🧑🏾‍🎓", label: "Estudante verde", tone: "from-emerald-800 to-teal-500" },
  { id: "student-purple", emoji: "👩🏾‍🎓", label: "Estudante roxo", tone: "from-purple-800 to-fuchsia-500" },
  { id: "student-space", emoji: "🧑🏼‍🚀", label: "Estudante espacial", tone: "from-slate-700 to-blue-500" },
  { id: "student-pink", emoji: "👩🏻‍🎓", label: "Estudante rosa", tone: "from-rose-700 to-pink-400" },
  { id: "student-brown", emoji: "🧔🏽‍♂️", label: "Estudante castanho", tone: "from-amber-950 to-amber-600" },
  { id: "student-lilac", emoji: "👩🏼‍🎓", label: "Estudante lilás", tone: "from-violet-800 to-indigo-400" },
] as const;

export type AvatarPresetId = (typeof AVATAR_PRESETS)[number]["id"];

export function isAvatarPreset(value: string | null | undefined): value is AvatarPresetId {
  return AVATAR_PRESETS.some((preset) => preset.id === value);
}

export function AvatarPreset({ id, className = "" }: { id?: string | null; className?: string }) {
  const preset = AVATAR_PRESETS.find((item) => item.id === id) ?? AVATAR_PRESETS[0];
  const number = AVATAR_PRESETS.indexOf(preset) + 1;
  return <span aria-label={preset.label} role="img" className={`block overflow-hidden rounded-full ${className}`}><img src={`/avatars/av${number}.svg`} alt="" className="h-full w-full object-cover" /></span>;
}
