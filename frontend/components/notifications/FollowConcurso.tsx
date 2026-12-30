"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { EnablePush } from "@/components/notifications/EnablePush";
import { followConcurso } from "@/lib/concursos";
import { getPushState, type PushState } from "@/lib/push";

export function FollowConcurso({ concurso, initial }: { concurso: number; initial: boolean }) {
  const [following, setFollowing] = useState(initial);
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    getPushState().then((state) => { if (active) setPush(state); }).catch(() => { /* Sem avisos, a página continua útil. */ });
    return () => { active = false; };
  }, []);
  if (!push?.publicKey) return null;

  const toggle = async () => {
    setBusy(true);
    setError("");
    try { setFollowing(await followConcurso(concurso, !following)); } catch { setError("Não foi possível salvar. Tente de novo."); } finally { setBusy(false); }
  };
  const Icon = following ? BellOff : Bell;
  return (
    <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
      <button type="button" onClick={() => void toggle()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg border !border-blue-600 px-4 text-sm font-semibold !text-blue-700 hover:bg-blue-50 disabled:opacity-60 dark:!border-blue-400 dark:!text-blue-300 dark:hover:bg-blue-950">
        <Icon size={16} aria-hidden="true" /> {following ? "Parar de acompanhar" : "Avisar do prazo de inscrição"}
      </button>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {following && push.active && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Você será avisado neste aparelho nos três dias finais e no último dia de inscrição.</p>}
      {following && !push.active && <div className="space-y-2"><p className="text-sm font-medium">Falta ativar os avisos para receber o lembrete:</p><EnablePush state={push} onChange={setPush} /></div>}
    </div>
  );
}
