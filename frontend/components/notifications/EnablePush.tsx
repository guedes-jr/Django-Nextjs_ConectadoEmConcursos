"use client";

import { useState } from "react";
import { BellRing } from "lucide-react";
import { enablePush, type PushState } from "@/lib/push";

/** Botão de ativar ou, quando não dá, a explicação do que fazer neste aparelho. */
export function EnablePush({ state, onChange }: { state: PushState; onChange: (state: PushState) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const hint = "text-sm text-slate-600 dark:text-slate-300";
  if (state.support === "install") return <p className={hint}>No iPhone e no iPad, toque em Compartilhar, depois em “Adicionar à Tela de Início”, e abra o site pelo ícone para ativar os avisos.</p>;
  if (state.support === "unsupported") return <p className={hint}>Este navegador não recebe avisos. Tente pelo Chrome, Edge ou Firefox.</p>;
  if (state.blocked) return <p className={hint}>Os avisos estão bloqueados neste navegador. Libere as notificações nas permissões do site e recarregue a página.</p>;

  const enable = async () => {
    setBusy(true);
    setMessage("");
    try {
      const result = await enablePush(state.publicKey);
      if (result === "dismissed") setMessage("Permita as notificações quando o navegador perguntar.");
      else onChange({ ...state, active: result === "active", blocked: result === "blocked" });
    } catch {
      setMessage("Não foi possível ativar os avisos. Tente de novo.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <button type="button" onClick={() => void enable()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold !text-white hover:bg-blue-700 disabled:opacity-60">
        <BellRing size={16} aria-hidden="true" /> {busy ? "Ativando…" : "Ativar avisos neste aparelho"}
      </button>
      {message && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{message}</p>}
    </div>
  );
}
