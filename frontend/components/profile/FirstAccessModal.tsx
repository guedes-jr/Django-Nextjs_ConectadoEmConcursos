"use client";

import { useState } from "react";
import { GraduationCap, Loader2 } from "lucide-react";
import { http } from "@/lib/http";
import { useMe } from "@/lib/useMe";
import { AVATAR_PRESETS, AvatarPreset, type AvatarPresetId } from "./AvatarPreset";

export function FirstAccessModal() {
  const { me, isLoading, refresh } = useMe();
  const [username, setUsername] = useState("");
  const [city, setCity] = useState("");
  const [avatarPreset, setAvatarPreset] = useState<AvatarPresetId>("student-blue");
  const [showInRanking, setShowInRanking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (isLoading || !me || me.onboarding_completed) return null;

  async function finish() {
    setSaving(true); setError("");
    try {
      await http.patch("/api/me/", { username: username.trim() || me?.username, city: city.trim(), avatar_preset: avatarPreset, show_in_ranking: showInRanking, onboarding_completed: true });
      await refresh();
    } catch (err: any) {
      const data = err?.response?.data;
      setError(data?.username?.[0] || "Não foi possível salvar suas preferências.");
    } finally { setSaving(false); }
  }

  return <div className="fixed inset-0 z-[300] grid overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm sm:place-items-center">
    <section role="dialog" aria-modal="true" aria-labelledby="first-access-title" className="my-auto w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl dark:bg-slate-900 sm:p-8">
      <GraduationCap className="mx-auto h-11 w-11 text-amber-500" aria-hidden="true" />
      <h1 id="first-access-title" className="mt-3 text-center text-2xl font-bold text-slate-900 dark:text-white">Bem-vindo ao Cálculo Mental!</h1>
      <p className="mt-1 text-center text-sm text-slate-600 dark:text-slate-300">Como podemos te chamar? Escolha também seu avatar para aparecer no ranking.</p>
      <label className="mt-5 block text-sm font-semibold text-slate-700 dark:text-slate-200">Avatar no ranking <span className="font-normal">(opcional)</span></label>
      <div className="mt-2 grid grid-cols-5 gap-2">{AVATAR_PRESETS.map((preset) => <button key={preset.id} type="button" aria-label={preset.label} aria-pressed={avatarPreset === preset.id} onClick={() => setAvatarPreset(preset.id)} className={`rounded-xl p-1 transition ${avatarPreset === preset.id ? "bg-blue-100 ring-2 ring-blue-600 dark:bg-blue-950" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}><AvatarPreset id={preset.id} className="aspect-square w-full text-3xl" /></button>)}</div>
      <label className="mt-4 block"><span className="sr-only">Seu apelido ou nome</span><input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Seu apelido / nome" className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none ring-blue-500 focus:ring-2 dark:border-slate-700 dark:bg-slate-950 dark:text-white" /></label>
      <label className="mt-3 block"><span className="sr-only">Sua cidade</span><input value={city} onChange={(e) => setCity(e.target.value)} placeholder="🏙️ Sua cidade (opcional)" className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none ring-blue-500 focus:ring-2 dark:border-slate-700 dark:bg-slate-950 dark:text-white" /></label>
      <label className="mt-4 flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"><input type="checkbox" checked={!showInRanking} onChange={(e) => setShowInRanking(!e.target.checked)} className="mt-1 h-4 w-4" /><span><strong>🔒 Perfil privado (Modo Estudo)</strong>: estudar no meu ritmo, sem participar do ranking ou competições.</span></label>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <button type="button" disabled={saving} onClick={() => void finish()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-bold text-white hover:bg-blue-700 disabled:opacity-70">{saving && <Loader2 className="h-4 w-4 animate-spin" />} 🚀 Entrar no Cálculo Mental</button>
    </section>
  </div>;
}
