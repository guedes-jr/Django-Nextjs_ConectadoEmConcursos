"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { EnablePush } from "@/components/notifications/EnablePush";
import { disablePush, getPreferences, getPushState, sendTestPush, setPreference, type NotificationPreference, type PushState } from "@/lib/push";

const TOPICS = [
  { category: "studies", title: "Revisões vencidas", description: "Um lembrete por dia, só quando houver questões para revisar." },
  { category: "concursos", title: "Prazo de inscrição", description: "Nos três dias finais e no último dia dos concursos que você acompanha." },
  { category: "billing", title: "Fim do plano", description: "Três dias antes e no último dia do período pago ou do teste." },
];

export function PushSettings() {
  const [state, setState] = useState<PushState | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreference[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([getPushState(), getPreferences()])
      .then(([push, values]) => { if (active) { setState(push); setPreferences(values); } })
      .catch(() => { /* O restante do perfil continua disponível. */ });
    return () => { active = false; };
  }, []);

  if (!state?.publicKey) return null;

  const run = async (action: () => Promise<string>, failure: string) => {
    setBusy(true);
    setMessage("");
    try { setMessage(await action()); } catch { setMessage(failure); } finally { setBusy(false); }
  };
  const secondary = "min-h-11 rounded-lg border !border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:!border-slate-500 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <section aria-labelledby="push-title" className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h2 id="push-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">Avisos no celular</h2>
      <p className="mb-4 mt-1 text-sm text-slate-500 dark:text-slate-400">Receba lembretes mesmo com o site fechado. Ative em cada aparelho que quiser usar.</p>
      {state.active ? (
        <div className="space-y-5">
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Avisos ativos neste aparelho.</p>
          {TOPICS.map((topic) => (
            <div key={topic.category} className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{topic.title}</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">{topic.description}</p>
              </div>
              <Switch
                aria-label={topic.title}
                disabled={busy}
                checked={preferences.find((item) => item.category === topic.category)?.enabled ?? true}
                onCheckedChange={(checked) => void run(async () => { setPreferences(await setPreference(topic.category, checked)); return ""; }, "Não foi possível salvar. Tente de novo.")}
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} className={secondary} onClick={() => void run(async () => { await sendTestPush(); return "Aviso de teste enviado. Ele deve aparecer em instantes."; }, "Não foi possível enviar o teste. Tente mais tarde ou ative os avisos de novo.")}>Enviar aviso de teste</button>
            <button type="button" disabled={busy} className={secondary} onClick={() => void run(async () => { await disablePush(); setState({ ...state, active: false }); return "Avisos desativados neste aparelho."; }, "Não foi possível desativar. Tente de novo.")}>Desativar neste aparelho</button>
          </div>
        </div>
      ) : <EnablePush state={state} onChange={(next) => { setMessage(""); setState(next); }} />}
      {message && <p role="status" className="mt-3 text-sm text-slate-700 dark:text-slate-200">{message}</p>}
    </section>
  );
}
