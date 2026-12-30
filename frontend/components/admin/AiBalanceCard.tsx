"use client";

import { useEffect, useState } from "react";
import { type AiBalance, aiBalance } from "@/lib/backoffice";
import { Notice } from "@/components/admin/Notice";
import { adminError } from "@/components/admin/useAdminListing";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Só aparece para administradores e com as discursivas ligadas. */
export function AiBalanceCard() {
  const [data, setData] = useState<AiBalance | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Editores não têm acesso: para eles, o quadro simplesmente não existe.
  useEffect(() => { aiBalance.get().then(setData).catch(() => setData(null)); }, []);
  if (!data?.enabled) return null;

  async function check() {
    setBusy(true); setError(null);
    try { setData(await aiBalance.check()); } catch (reason) { setError(adminError(reason, "Não foi possível verificar o saldo.")); } finally { setBusy(false); }
  }
  const alert = ["low", "empty", "refused"].includes(data.state);
  return (
    <Card className="space-y-3 p-5" role="region" aria-label="Saldo da IA">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Saldo do OpenRouter (discursivas)</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {data.label}{data.remaining !== null && `: US$ ${data.remaining.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            {data.checked_at && ` · verificado em ${new Date(data.checked_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`}
          </p>
        </div>
        <Button variant="outline" disabled={busy} onClick={() => void check()}>{busy ? "Verificando…" : "Verificar agora"}</Button>
      </div>
      {alert && <Notice kind="error">{data.message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </Card>
  );
}
