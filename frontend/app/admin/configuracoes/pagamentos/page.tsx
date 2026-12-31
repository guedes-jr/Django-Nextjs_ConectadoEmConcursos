"use client";

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Notice } from "@/components/admin/Notice";
import { Environment, Field, SecretField, SelectField, plainButton, primaryButton } from "@/components/admin/payments/fields";
import { PixPanel } from "@/components/admin/payments/PixPanel";
import { adminError } from "@/components/admin/useAdminListing";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type Gateway, type Providers, type SalesConfig, gatewayNames, moment, payments } from "@/lib/payments";

const tabs: Gateway[] = ["efi", "asaas", "stripe"];
const card = "min-w-0 space-y-4 rounded-xl border bg-white p-5 dark:bg-slate-900";
const small = "text-sm text-slate-600 dark:text-slate-300";

async function readBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

export default function PaymentSettingsPage() {
  const [sales, setSales] = useState<SalesConfig | null>(null);
  const [providers, setProviders] = useState<Providers | null>(null);
  const [choice, setChoice] = useState<{ gateway: Gateway; enabled: boolean }>({ gateway: "efi", enabled: false });
  const [efi, setEfi] = useState({ sandbox: true, notification_url: "", client_id: "", client_secret: "", pix_key: "", payee_code: "", password: "" });
  const [certificate, setCertificate] = useState<File | null>(null);
  const [asaas, setAsaas] = useState({ sandbox: false, pix_key: "", api_key: "", webhook_token: "" });
  const [stripe, setStripe] = useState({ secret_key: "", webhook_secret: "" });
  const [tab, setTab] = useState<Gateway>("efi");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function showSales(data: SalesConfig) {
    setSales(data); setChoice({ gateway: data.gateway, enabled: data.enabled });
  }
  function showProviders(data: Providers) {
    setProviders(data);
    setAsaas({ sandbox: data.asaas.sandbox, pix_key: data.asaas.pix_key, api_key: "", webhook_token: "" });
    setStripe({ secret_key: "", webhook_secret: "" });
  }
  useEffect(() => {
    Promise.all([payments.sales(), payments.providers()]).then(([saved, list]) => {
      showSales(saved); showProviders(list); setTab(saved.gateway);
      setEfi({ sandbox: saved.sandbox, notification_url: saved.notification_url, client_id: "", client_secret: "", pix_key: list.efi.pix_key, payee_code: list.efi.payee_code, password: "" });
    }).catch((reason) => setError(adminError(reason, "Não foi possível carregar as integrações de pagamento.")));
  }, []);

  async function run(action: () => Promise<string>, fallback: string) {
    setBusy(true); setError(""); setMessage("");
    try { setMessage(await action()); } catch (reason) { setError(adminError(reason, fallback)); } finally { setBusy(false); }
  }
  const submit = (action: () => Promise<string>) => (event: FormEvent) => { event.preventDefault(); void run(action, "Não foi possível salvar."); };
  const filled = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
  // Cada formulário envia só o que é dele; o resto segue como está salvo.
  const saved = () => ({ gateway: sales!.gateway, enabled: sales!.enabled, sandbox: sales!.sandbox, notification_url: sales!.notification_url });

  const saveSales = async () => { showSales(await payments.saveSales({ ...saved(), ...choice })); return choice.enabled ? `Novas compras habilitadas pela ${gatewayNames[choice.gateway]}.` : "Novas compras desativadas."; };
  const saveEfi = async () => {
    const pix = { pix_key: efi.pix_key.trim(), payee_code: efi.payee_code.trim(), ...(certificate ? { certificate: await readBase64(certificate), certificate_password: efi.password } : {}) };
    const data = await payments.saveSales({ ...saved(), sandbox: efi.sandbox, notification_url: efi.notification_url, ...filled({ client_id: efi.client_id, client_secret: efi.client_secret }) });
    setSales(data); setEfi((value) => ({ ...value, client_id: "", client_secret: "", notification_url: data.notification_url }));
    setProviders(await payments.saveProvider("efi", pix));
    setEfi((value) => ({ ...value, password: "" })); setCertificate(null);
    return "Configuração salva. Teste a conexão para conferir as credenciais.";
  };
  const saveAsaas = async () => { showProviders(await payments.saveProvider("asaas", { sandbox: asaas.sandbox, pix_key: asaas.pix_key.trim(), ...filled({ api_key: asaas.api_key, webhook_token: asaas.webhook_token }) })); return "Configuração do Asaas salva."; };
  const saveStripe = async () => { showProviders(await payments.saveProvider("stripe", filled(stripe))); return "Configuração da Stripe salva."; };
  const test = (action: () => Promise<{ detail: string }>) => () => void run(async () => (await action()).detail, "Não foi possível testar a conexão.");

  const panel = (gateway: Gateway, form: ReactNode) => <TabsContent key={gateway} value={gateway} className="space-y-6">
    {form}
    <PixPanel gateway={gateway} sandbox={providers![gateway].sandbox} missing={providers![gateway].pix_missing} />
  </TabsContent>;

  return <main className="mx-auto w-full min-w-0 max-w-3xl space-y-6">
    <header><h1 className="text-2xl font-bold">Integrações de pagamento</h1><p className={`mt-2 ${small}`}>Escolha quem recebe os planos, configure cada provedor e gere Pix avulsos. Acesso restrito a superadministradores.</p></header>
    {error && <div role="alert"><Notice kind="error">{error}</Notice></div>}
    {message && <div role="status"><Notice kind="success">{message}</Notice></div>}
    {!sales || !providers ? !error && <p role="status">Carregando integrações de pagamento...</p> : <>
      <form onSubmit={submit(saveSales)} className={card}>
        <h2 className="font-semibold">Venda dos planos</h2>
        <SelectField label="Provedor para novas compras" value={choice.gateway} onChange={(event) => setChoice({ ...choice, gateway: event.target.value as Gateway })}>{tabs.map((item) => <option key={item} value={item}>{gatewayNames[item]}</option>)}</SelectField>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={choice.enabled} onChange={(event) => setChoice({ ...choice, enabled: event.target.checked })} />Habilitar novas compras no site</label>
        <p className={small}>Só um provedor vende os planos por vez. O Pix avulso funciona em qualquer aba, mesmo com as compras desativadas.</p>
        <button disabled={busy} className={primaryButton}>Salvar venda dos planos</button>
      </form>

      <Tabs value={tab} onValueChange={(value) => { setTab(value as Gateway); setError(""); setMessage(""); }}>
        <TabsList aria-label="Provedores de pagamento" className="flex! w-full">
          {tabs.map((item) => <TabsTrigger key={item} value={item} className="min-h-11 flex-1">{gatewayNames[item]}</TabsTrigger>)}
        </TabsList>

        {panel("efi", <form onSubmit={submit(saveEfi)} className={card}>
          <h2 className="font-semibold">Efí — Pix, boleto e cartão</h2>
          <p className={small}>As credenciais são criptografadas e não voltam a ser exibidas.</p>
          <Environment sandbox={efi.sandbox} onChange={(sandbox) => setEfi({ ...efi, sandbox })} />
          <SecretField label="Client ID" saved={sales.has_client_id} value={efi.client_id} onChange={(client_id) => setEfi({ ...efi, client_id })} />
          <SecretField label="Client Secret" saved={sales.has_client_secret} value={efi.client_secret} maxLength={1024} onChange={(client_secret) => setEfi({ ...efi, client_secret })} />
          <Field label="URL pública de notificação" type="url" maxLength={600} value={efi.notification_url} onChange={(event) => setEfi({ ...efi, notification_url: event.target.value })} placeholder="https://seu-dominio/api/billing/efi/notifications/" hint="Usada na venda dos planos. Termina em /api/billing/efi/notifications/." />
          <Field label="Identificador de conta (cartão no site)" maxLength={64} value={efi.payee_code} onChange={(event) => setEfi({ ...efi, payee_code: event.target.value })} hint="Na Efí, em API > Introdução. Sem ele, o cartão é pago na página da Efí." />
          <fieldset className="min-w-0 space-y-4 rounded-lg border p-4"><legend className="px-2 text-sm font-semibold">Para o Pix avulso</legend>
            <p className={small}>No painel da Efí, habilite a API Pix na aplicação (escopos cob.read e cob.write) e gere um certificado do mesmo ambiente.</p>
            <Field label="Chave Pix da conta Efí" maxLength={77} value={efi.pix_key} onChange={(event) => setEfi({ ...efi, pix_key: event.target.value })} />
            <Field key={providers.efi.certificate_expires ?? "novo"} label="Certificado da API Pix" type="file" accept=".p12,.pfx,.pem" onChange={(event) => setCertificate(event.target.files?.[0] ?? null)}
              hint={providers.efi.certificate_expires ? `Certificado salvo, válido até ${moment(providers.efi.certificate_expires)}. Envie outro só para trocar.` : "Arquivo .p12 baixado da Efí."} />
            <Field label="Senha do certificado (se houver)" type="password" autoComplete="new-password" maxLength={256} value={efi.password} onChange={(event) => setEfi({ ...efi, password: event.target.value })} />
          </fieldset>
          <div className="flex flex-wrap gap-3"><button disabled={busy} className={primaryButton}>Salvar configuração</button>
            <button type="button" disabled={busy || !sales.has_client_id || !sales.has_client_secret} onClick={test(payments.testEfi)} className={plainButton}>Testar conexão Efí salva</button>
            <button type="button" disabled={busy || !providers.efi.has_certificate} onClick={test(() => payments.testProvider("efi"))} className={plainButton}>Testar API Pix</button></div>
          <p className={small}>O primeiro teste confere a venda dos planos; o segundo, o Pix avulso. Nenhum cria cobrança.</p>
        </form>)}

        {panel("asaas", <form onSubmit={submit(saveAsaas)} className={card}>
          <h2 className="font-semibold">Asaas — Pix e cartão</h2>
          <p className={small}>{providers.asaas.source === "admin" ? "Usando as credenciais salvas neste painel." : "Usando as variáveis do servidor. Ao salvar uma chave aqui, ela passa a valer."}</p>
          <Environment sandbox={asaas.sandbox} onChange={(sandbox) => setAsaas({ ...asaas, sandbox })} />
          <SecretField label="Chave da API" saved={providers.asaas.has_api_key} value={asaas.api_key} onChange={(api_key) => setAsaas({ ...asaas, api_key })} />
          <Field label="Chave Pix da conta Asaas" maxLength={77} value={asaas.pix_key} onChange={(event) => setAsaas({ ...asaas, pix_key: event.target.value })} hint="Precisa estar cadastrada e ativa no Asaas. Usada no Pix avulso." />
          <SecretField label="Senha do webhook" saved={providers.asaas.has_webhook_token} value={asaas.webhook_token} maxLength={255} onChange={(webhook_token) => setAsaas({ ...asaas, webhook_token })} hint="De 32 a 255 caracteres, igual à cadastrada no Asaas. Obrigatória para vender planos." />
          <p className={`${small} break-words`}>Endereço do webhook: /api/billing/asaas/webhook/ no seu domínio.</p>
          <div className="flex flex-wrap gap-3"><button disabled={busy} className={primaryButton}>Salvar Asaas</button><button type="button" disabled={busy || !providers.asaas.has_api_key} onClick={test(() => payments.testProvider("asaas"))} className={plainButton}>Testar conexão Asaas salva</button></div>
        </form>)}

        {panel("stripe", <form onSubmit={submit(saveStripe)} className={card}>
          <h2 className="font-semibold">Stripe — assinatura recorrente e Pix avulso</h2>
          <p className={small}>{providers.stripe.source === "admin" ? "Usando as credenciais salvas neste painel." : "Usando as variáveis do servidor. Ao salvar uma chave aqui, ela passa a valer."} A própria chave define o ambiente{providers.stripe.has_secret_key && `: ${providers.stripe.sandbox ? "teste" : "produção"}`}.</p>
          <SecretField label="Chave secreta" saved={providers.stripe.has_secret_key} value={stripe.secret_key} onChange={(secret_key) => setStripe({ ...stripe, secret_key })} hint="Começa com sk_ ou rk_. O Pix precisa estar habilitado nas formas de pagamento da Stripe." />
          <SecretField label="Segredo do webhook" saved={providers.stripe.has_webhook_secret} value={stripe.webhook_secret} onChange={(webhook_secret) => setStripe({ ...stripe, webhook_secret })} hint="Começa com whsec_. Obrigatório para vender planos." />
          <p className={small}>Os preços dos planos na Stripe continuam configurados no servidor.</p>
          <div className="flex flex-wrap gap-3"><button disabled={busy} className={primaryButton}>Salvar Stripe</button><button type="button" disabled={busy || !providers.stripe.has_secret_key} onClick={test(() => payments.testProvider("stripe"))} className={plainButton}>Testar conexão Stripe salva</button></div>
        </form>)}
      </Tabs>
    </>}
  </main>;
}
