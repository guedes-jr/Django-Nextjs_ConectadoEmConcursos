"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { http } from "@/lib/http";
import { formatDate } from "@/lib/backoffice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmAction } from "@/components/admin/ConfirmAction";
import { Notice } from "@/components/admin/Notice";

type Row = { id: number; user_id: number; username: string; plan: string; reason: string; comment: string; created_at: string; undone: boolean; refund_status: "" | "pending" | "sent" | "done"; amount: number | null; method: "" | "pix" | "boleto" | "card"; charge: string };
type Data = { refunds: Row[]; recent: Row[] };
const url = "/api/backoffice/cancellations/";
const methods = { "": "Página da Efí", pix: "Pix", boleto: "Boleto", card: "Cartão" };
const brl = (value: number | null) => (value ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Só aparece para administradores com permissão financeira. */
export function Refunds() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<{ row: Row; action: "efi" | "done" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setData((await http.get<Data>(url)).data); setFailed(false); }
    catch (reason) { if ((reason as { response?: { status?: number } }).response?.status !== 403) setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function confirm() {
    if (!asking) return;
    setBusy(true); setError(null);
    try { await http.post(`${url}${asking.row.id}/refund/`, { action: asking.action }, { timeout: 60000 }); setAsking(null); }
    catch (reason) { setError((reason as { response?: { data?: { detail?: string } } }).response?.data?.detail ?? "Não recebemos a resposta. Confira no painel da Efí antes de tentar de novo."); }
    finally { setBusy(false); void load(); }
  }
  if (failed) return <Notice kind="error">Não foi possível carregar os cancelamentos. <Button variant="ghost" size="sm" onClick={() => void load()}>Tentar novamente</Button></Notice>;
  if (!data || (!data.refunds.length && !data.recent.length)) return null;
  const line = (row: Row) => <><Link href={`/admin/usuarios/${row.user_id}`} className="font-medium hover:underline">{row.username}</Link> · {row.plan} · {formatDate(row.created_at)}{(row.reason || row.comment) && <p className="text-sm break-words text-slate-600 dark:text-slate-300">{[row.reason, row.comment].filter(Boolean).join(": ")}</p>}</>;
  return <Card className="min-w-0 space-y-4 p-5" role="region" aria-label="Cancelamentos e reembolsos">
    <h2 className="font-semibold">Cancelamentos e reembolsos</h2>
    {data.refunds.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300! bg-amber-50 p-4 text-slate-900 dark:border-amber-700! dark:bg-amber-950 dark:text-slate-50">
      <div className="min-w-0 text-sm">{line(row)}<p className="mt-1 font-semibold">Devolver {brl(row.amount)} · {methods[row.method]} · cobrança {row.charge}</p>{row.refund_status === "sent" && <p className="mt-1">Estorno enviado à Efí. Ele é concluído aqui quando a Efí confirmar.</p>}</div>
      <div className="flex flex-wrap gap-2">{row.method === "card" && row.refund_status === "pending" && <Button size="sm" onClick={() => { setError(null); setAsking({ row, action: "efi" }); }}>Estornar no cartão</Button>}
        <Button size="sm" variant="outline" onClick={() => { setError(null); setAsking({ row, action: "done" }); }}>Já devolvi pela Efí</Button></div>
    </div>)}
    {data.recent.length > 0 && <details className="text-sm"><summary className="min-h-8 cursor-pointer font-medium">Últimos cancelamentos ({data.recent.length})</summary><ul className="mt-2 space-y-3">{data.recent.map((row) => <li key={row.id}>{line(row)}<p className="text-slate-600 dark:text-slate-300">{row.refund_status === "done" ? `Reembolso de ${brl(row.amount)} concluído` : row.undone ? "O aluno desistiu de cancelar" : "Cancelamento no fim do período"}</p></li>)}</ul></details>}
    <ConfirmAction open={!!asking} busy={busy} error={error} onClose={() => setAsking(null)} onConfirm={() => void confirm()}
      title={asking?.action === "efi" ? `Estornar ${brl(asking.row.amount)}?` : "Registrar reembolso já feito?"}
      description={asking?.action === "efi" ? `A Efí vai devolver o valor total da cobrança ${asking.row.charge} no cartão de ${asking.row.username}. Não é possível desfazer.` : `Use só depois de devolver ${brl(asking?.row.amount ?? 0)} no painel da Efí, na cobrança ${asking?.row.charge}. Este botão não movimenta dinheiro.`} />
  </Card>;
}
