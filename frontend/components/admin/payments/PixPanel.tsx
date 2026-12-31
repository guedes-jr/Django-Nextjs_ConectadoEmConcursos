"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/admin/Notice";
import { adminError } from "@/components/admin/useAdminListing";
import { type Gateway, type PixCharge, gatewayNames, moment, money, payments } from "@/lib/payments";
import { Field, SelectField, plainButton, primaryButton } from "./fields";

const empty = { amount: "", description: "", hours: 24, name: "", email: "", tax_id: "" };

export function PixPanel({ gateway, sandbox, missing }: { gateway: Gateway; sandbox: boolean; missing: string[] }) {
  const [form, setForm] = useState(empty);
  const [rows, setRows] = useState<PixCharge[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const current = rows.find((row) => row.id === openId);
  const waiting = current?.status === "open";
  const update = useCallback((next: PixCharge) => setRows((list) => list.map((row) => row.id === next.id ? next : row)), []);

  useEffect(() => { payments.pix(gateway).then(setRows).catch((reason) => setError(adminError(reason, "Não foi possível carregar os Pix gerados."))); }, [gateway]);
  // Com o QR Code aberto, confere sozinho a cada dez segundos.
  useEffect(() => {
    if (!openId || !waiting) return;
    const timer = setInterval(() => { if (!document.hidden) payments.refreshPix(openId).then(update).catch(() => undefined); }, 10000);
    return () => clearInterval(timer);
  }, [openId, waiting, update]);

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); } catch (reason) { setError(adminError(reason, fallback)); } finally { setBusy(false); }
  }
  function generate(event: FormEvent) {
    event.preventDefault();
    const amount = form.amount.trim().replace(/\./g, "").replace(",", ".");
    void run(async () => {
      const created = await payments.createPix({ gateway, amount, description: form.description.trim(), hours: form.hours,
        ...(gateway === "stripe" ? { name: form.name.trim(), email: form.email.trim(), tax_id: form.tax_id.trim() } : {}) });
      setRows((list) => [created, ...list]); setOpenId(created.id); setForm(empty);
    }, "Não foi possível gerar o Pix.");
  }
  const refresh = (id: string) => run(async () => update(await payments.refreshPix(id)), "Não foi possível consultar o Pix.");
  const cancel = (id: string) => { if (window.confirm("Cancelar este Pix? O código deixará de funcionar.")) void run(async () => update(await payments.cancelPix(id)), "Não foi possível cancelar o Pix."); };
  const copy = (code: string) => run(async () => { await navigator.clipboard.writeText(code); setMessage("Código copiado."); }, "Não foi possível copiar. Selecione o código e copie manualmente.");

  return <section aria-label={`Pix avulso ${gatewayNames[gateway]}`} className="min-w-0 space-y-4 rounded-xl border bg-white p-5 dark:bg-slate-900">
    <div><h3 className="font-semibold">Gerar Pix avulso</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Para cobranças fora dos planos. O pagamento não libera acesso a nenhum plano nem entra no relatório de vendas.</p></div>
    {missing.length > 0 ? <Notice kind="info">Para gerar Pix aqui, salve primeiro: {missing.join(", ")}.</Notice> : <form onSubmit={generate} className="space-y-4">
      {sandbox && <Notice kind="info">Ambiente de homologação: este Pix é de teste e não recebe dinheiro.</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valor (R$)" required inputMode="decimal" pattern="\d{1,3}(\.?\d{3})*(,\d{1,2})?" title="Use vírgula para os centavos, como 49,90" placeholder="49,90" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
        <SelectField label="Validade" value={form.hours} onChange={(event) => setForm({ ...form, hours: Number(event.target.value) })}><option value={1}>1 hora</option><option value={24}>1 dia</option><option value={72}>3 dias</option><option value={168}>7 dias</option></SelectField>
      </div>
      <Field label="Descrição" required maxLength={60} placeholder="Aula particular" hint="Pode aparecer para quem paga." value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
      {gateway === "stripe" && <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Nome do pagador" maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <Field label="E-mail do pagador" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        <Field label="CPF ou CNPJ" inputMode="numeric" maxLength={18} hint="A Stripe pode exigir. Não fica salvo aqui." value={form.tax_id} onChange={(event) => setForm({ ...form, tax_id: event.target.value })} />
      </div>}
      <button disabled={busy} className={primaryButton}>{busy ? "Aguarde…" : "Gerar Pix"}</button>
    </form>}
    {error && <div role="alert"><Notice kind="error">{error}</Notice></div>}
    <p role="status" className="text-sm">{message}</p>

    {current && <div role="group" aria-label="Pix selecionado" className="space-y-3 rounded-lg border p-4">
      <p><strong className="text-lg">{money(current.amount)}</strong> · {current.description}</p>
      <p className="text-sm">Situação: <strong>{current.status_label}</strong>{current.status === "open" && ` · válido até ${moment(current.expires_at)}`}{current.paid_at && ` em ${moment(current.paid_at)}`}{current.sandbox && " · teste"}</p>
      {current.status === "open" && <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.qr} alt="QR Code do Pix" className="mx-auto w-56 max-w-full rounded-lg" />
        <label className="block text-sm font-medium">Pix copia e cola<textarea readOnly rows={3} value={current.code} onFocus={(event) => event.target.select()} className="mt-1 block w-full rounded-lg border border-slate-300! bg-transparent p-3 text-xs break-all dark:border-slate-500!" /></label>
        <div className="flex flex-wrap gap-3"><button type="button" onClick={() => void copy(current.code)} className={primaryButton}>Copiar código</button><button type="button" disabled={busy} onClick={() => void refresh(current.id)} className={plainButton}>Verificar pagamento</button><button type="button" disabled={busy} onClick={() => cancel(current.id)} className={plainButton}>Cancelar Pix</button></div>
      </>}
    </div>}

    {rows.length > 0 && <div><h4 className="text-sm font-semibold">Últimos Pix gerados</h4><ul className="mt-2 divide-y">
      {rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
        <span className="min-w-0 break-words"><strong>{money(row.amount)}</strong> · {row.description}<br /><span className="text-xs text-slate-600 dark:text-slate-400">{moment(row.created_at)} · {row.status_label}{row.sandbox && " · teste"}</span></span>
        {row.status !== "failed" && <button type="button" onClick={() => { setOpenId(row.id); void refresh(row.id); }} disabled={busy} className={plainButton} aria-label={`Abrir Pix de ${money(row.amount)}, ${row.description}`}>Abrir</button>}
      </li>)}
    </ul></div>}
  </section>;
}
