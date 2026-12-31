"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { isAxiosError } from "axios";
import { type FormEvent, type InputHTMLAttributes, useCallback, useEffect, useRef, useState } from "react";
import { Barcode, Check, CreditCard, Lock, QrCode } from "lucide-react";
import CreditCard3D from "@/components/plans/CreditCard3D";
import {
  type Address, type CardData, type Challenge, type CheckoutState, type Method, type PayRequest, type Pending,
  brandNames, brandOf, cardProblem, digits, formatCard, formatCpf, formatExpiry, formatPhone, formatZip, getCheckout, pay, removeCard, tokenize, validCpf, verifySavedCard,
} from "@/lib/checkout";
import { type ApiPlan, listPlans, selectPlan } from "@/lib/plans";
import type { BillingCycle } from "@/types/plans";

const cycles: Record<BillingCycle, string> = { mensal: "1 mês", semestral: "6 meses", anual: "12 meses" };
const methods = [
  { key: "pix", label: "Pix", text: "Libera o plano logo após o pagamento", icon: QrCode },
  { key: "card", label: "Cartão de crédito", text: "À vista, com opção de salvar para a próxima", icon: CreditCard },
  { key: "boleto", label: "Boleto", text: "Vence em 3 dias; libera após a compensação", icon: Barcode },
] as const;
const states = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"];
const primary = "min-h-12 rounded-lg bg-blue-700! px-5 font-semibold text-white! disabled:opacity-50";
const plain = "min-h-12 rounded-lg border border-slate-300! px-5 font-semibold disabled:opacity-50 dark:border-slate-500!";
const control = "mt-1 block h-12 w-full min-w-0 rounded-lg border border-slate-300! bg-transparent px-3 text-base dark:border-slate-500!";
const panel = "min-w-0 rounded-2xl border border-slate-200! bg-white p-5 sm:p-6 dark:border-slate-700! dark:bg-slate-900";
const noCard: CardData = { number: "", name: "", expiry: "", cvv: "" };
const noAddress: Address = { zipcode: "", street: "", number: "", neighborhood: "", city: "", state: "" };
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function Input({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <div><label className="block text-sm font-medium">{label}<input {...input} className={control} /></label>{hint && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{hint}</p>}</div>;
}

function reasonOf(error: unknown) {
  if (!isAxiosError(error)) return "";
  const data = error.response?.data;
  if (error.response?.status === 429) return "Muitas tentativas de pagamento. Aguarde alguns minutos e tente de novo.";
  if (typeof data?.detail === "string") return data.detail;
  const first = (value: unknown): string => typeof value === "string" ? value : value && typeof value === "object" ? first(Object.values(value)[0]) : "";
  return first(data);
}

/** O banco abre a verificação dentro do quadro; quem confirma o pagamento é a consulta à Efí. */
function BankCheck({ challenge }: { challenge: Challenge }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.submit(); }, []);
  return <div className="mt-4">
    <p className="text-sm">Seu banco pediu uma confirmação. Conclua abaixo em até 10 minutos.</p>
    <form ref={form} method="POST" action={challenge.url} target="verificacao-banco" className="hidden"><input type="hidden" name="creq" value={challenge.creq} readOnly /><input type="hidden" name="threeDSSessionData" value={challenge.session} readOnly /></form>
    <iframe name="verificacao-banco" title="Verificação do seu banco" className="mt-3 h-[36rem] w-full rounded-lg border bg-white" />
  </div>;
}

export default function CheckoutPage() {
  const params = useSearchParams();
  const slug = params.get("plano") ?? "", asked = params.get("ciclo") ?? "";
  const cycle: BillingCycle = asked === "semestral" || asked === "anual" ? asked : "mensal";
  const [plan, setPlan] = useState<ApiPlan | null>(null);
  const [state, setState] = useState<CheckoutState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [step, setStep] = useState<"method" | "payer" | "card" | "review">("method");
  const [method, setMethod] = useState<Method>("pix");
  const [useSaved, setUseSaved] = useState(false);
  const [payer, setPayer] = useState({ name: "", cpf: "", phone: "" });
  const [address, setAddress] = useState<Address>(noAddress);
  const [askAddress, setAskAddress] = useState(false);
  const [card, setCard] = useState<CardData>(noCard);
  const [flipped, setFlipped] = useState(false);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [done, setDone] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    Promise.all([listPlans(), getCheckout()]).then(([plans, current]) => {
      const found = plans.find((item) => item.slug === slug);
      if (!found || !Number(found.prices[cycle])) return setLoadError("Plano não encontrado. Escolha um dos planos disponíveis.");
      if (!current.native) return setLoadError("O pagamento está indisponível no momento. Tente novamente mais tarde.");
      setPlan(found); setState(current); setPayer((value) => ({ ...value, name: value.name || current.name }));
      if (current.saved_card) { setMethod("card"); setUseSaved(true); }
      if (current.pending?.plan === slug && current.pending.cycle === cycle) setPending(current.pending);
    }).catch(() => setLoadError("Não foi possível carregar o pagamento. Atualize a página."));
  }, [slug, cycle]);
  useEffect(() => { heading.current?.focus(); }, [step, pending, done]);

  const check = useCallback(async () => {
    const current = await getCheckout();
    setState(current);
    if (current.pending) { setPending(current.pending); return true; }
    setPending(null); setChallenge(null);
    if (current.subscription?.access_active && current.subscription.plan.slug === slug && !current.subscription.on_trial) setDone(true);
    else { setStep("method"); setError("O pagamento não foi concluído ou venceu. Escolha como deseja pagar."); }
    return false;
  }, [slug]);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => { if (!document.hidden) void check().catch(() => undefined); }, 8000);
    return () => clearInterval(timer);
  }, [pending, check]);

  if (loadError) return <main className="min-h-screen bg-slate-50 p-6 text-center text-slate-900 dark:bg-slate-950 dark:text-slate-50"><h1 className="text-2xl font-bold">Pagamento</h1><p role="alert" className="mt-4">{loadError}</p><Link href="/plans" className="mt-4 inline-block font-semibold text-blue-700 underline dark:text-blue-300">Ver planos</Link></main>;
  if (!plan || !state) return <main className="min-h-screen bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-50"><p role="status">Carregando pagamento…</p></main>;

  const amount = Number(plan.prices[cycle]), amountMinor = Math.round(amount * 100);
  const needsAddress = method === "boleto" || askAddress;
  const saved = method === "card" && useSaved ? state.saved_card : null;
  const steps = saved ? ["method", "review"] as const : method === "card" ? ["method", "payer", "card", "review"] as const : ["method", "payer", "review"] as const;
  const names = { method: "Forma", payer: "Seus dados", card: "Cartão", review: "Revisão" };
  const position = (steps as readonly string[]).indexOf(step);
  const go = (offset: number) => { setError(""); setFlipped(false); setStep(steps[position + offset]); };

  async function hosted() {
    setBusy(true); setError("");
    try {
      const url = new URL((await selectPlan(slug, cycle)).checkout_url ?? "");
      if (url.protocol === "https:" && [".sejaefi.com.br", ".gerencianet.com.br", ".efipay.com.br"].some((host) => url.hostname.endsWith(host))) window.location.assign(url.href);
    } catch (reason) { setError(reasonOf(reason) || "Não foi possível abrir a página da Efí."); } finally { setBusy(false); }
  }
  function next(event: FormEvent) {
    event.preventDefault();
    if (step === "method" && method === "card" && !state!.card) return void hosted();
    if (step === "payer") {
      if (!/\S+\s+\S+/.test(payer.name)) return setError("Informe nome e sobrenome.");
      if (!validCpf(payer.cpf)) return setError("Confira o CPF.");
      if (digits(payer.phone).length < 10) return setError("Informe o telefone com DDD.");
      if (needsAddress && digits(address.zipcode).length !== 8) return setError("Informe um CEP com 8 números.");
    }
    if (step === "card") {
      const problem = cardProblem(card);
      if (problem) { document.getElementById(`cartao-${problem[0]}`)?.focus(); return setError(problem[1]); }
    }
    if (step === "review") return void confirm();
    go(1);
  }
  async function confirm() {
    setBusy(true); setError("");
    try {
      const body: PayRequest = { plan: slug, cycle, method };
      if (!saved) body.customer = { ...payer, ...(needsAddress ? { address } : {}) };
      if (method === "card") {
        try {
          if (saved) Object.assign(body, { use_saved: true, tds_identifier: await verifySavedCard(state!.card!, amountMinor) });
          else {
            const brand = brandOf(card.number)!;
            Object.assign(body, await tokenize(state!.card!, { ...card, number: digits(card.number) }, digits(payer.cpf), brand, save, amountMinor), { brand, last4: digits(card.number).slice(-4), save_card: save });
          }
        } catch (reason) {
          setError(reasonOf(reason) || "Não foi possível validar o cartão. Confira os dados e desative bloqueadores de anúncio nesta página. Nada foi cobrado.");
          return;
        }
      }
      const result = await pay(body);
      setCard(noCard);
      setChallenge(result.challenge ?? null);
      if (result.pending) setPending(result.pending); else await check();
    } catch (reason) {
      const code = isAxiosError(reason) ? reason.response?.data?.code : "";
      if (code === "address_required") { setAskAddress(true); setStep("payer"); }
      if (code === "refused") { setCard((value) => ({ ...value, cvv: "" })); setStep(saved ? "method" : "card"); }
      setError(reasonOf(reason) || "Não recebemos a resposta do pagamento. Antes de tentar de novo, confira em Planos se a assinatura foi ativada.");
    } finally { setBusy(false); }
  }
  async function forget() {
    setBusy(true); setError("");
    try { await removeCard(); setState({ ...state!, saved_card: null }); setUseSaved(false); setMessage("Cartão removido."); }
    catch { setError("Não foi possível remover o cartão."); } finally { setBusy(false); }
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setMessage("Código copiado."); } catch { setMessage("Selecione o código e copie manualmente."); }
  }
  const title = (text: string) => <h2 ref={heading} tabIndex={-1} className="text-lg font-bold outline-none">{text}</h2>;

  return <main className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-50"><div className="mx-auto w-full max-w-5xl px-4 py-8">
    <h1 className="text-2xl font-extrabold sm:text-3xl">{done ? "Pagamento confirmado" : "Pagamento"}</h1>
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-4">
        {done ? <section className={`${panel} text-center`}>
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-600 text-white"><Check aria-hidden /></span>
          <div className="mt-4">{title(`Seu plano ${plan.name} está ativo`)}</div>
          {state.subscription?.current_period_end && <p className="mt-2">Acesso até {new Date(state.subscription.current_period_end).toLocaleDateString("pt-BR")}.</p>}
          <Link href="/dashboard" className="mt-5 inline-flex min-h-12 items-center rounded-lg bg-blue-700 px-5 font-semibold text-white!">Começar a estudar</Link>
        </section> : pending ? <section className={panel} aria-label="Aguardando pagamento">
          {title(pending.method === "pix" ? "Pague com Pix" : pending.method === "boleto" ? "Pague o boleto" : "Confirmando seu cartão")}
          {pending.method === "card" ? challenge ? <BankCheck challenge={challenge} /> : <p className="mt-3">O pagamento está em análise. Esta página atualiza sozinha.</p> : <>
            <p className="mt-2 text-sm">{pending.method === "pix" ? "Abra o app do seu banco, escolha Pix e leia o código ou cole o texto abaixo." : "A compensação pode levar até 3 dias úteis. Pagando pelo QR Code, a liberação é mais rápida."}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {pending.qr && <img src={pending.qr} alt="QR Code do Pix" className="mx-auto mt-4 w-56 max-w-full rounded-lg" />}
            <label className="mt-4 block text-sm font-medium">{pending.method === "pix" ? "Pix copia e cola" : "Linha digitável"}<textarea readOnly rows={3} value={pending.method === "pix" ? pending.pix : pending.barcode} onFocus={(event) => event.target.select()} className="mt-1 block w-full rounded-lg border border-slate-300! bg-transparent p-3 text-sm break-all dark:border-slate-500!" /></label>
            <div className="mt-4 flex flex-wrap gap-3">
              <button type="button" onClick={() => void copy(pending.method === "pix" ? pending.pix : pending.barcode)} className={primary}>Copiar código</button>
              {pending.method === "boleto" && pending.pdf && <a href={pending.pdf} target="_blank" rel="noopener noreferrer" className={`${plain} inline-flex items-center`}>Abrir boleto em PDF</a>}
            </div>
          </>}
          <div className="mt-4 flex flex-wrap gap-4 text-sm"><button type="button" disabled={busy} onClick={() => { setMessage("Verificando…"); void check().then((waiting) => setMessage(waiting ? "Ainda não recebemos a confirmação." : ""), () => setMessage("Não foi possível verificar agora.")); }} className="min-h-11 underline">Já paguei, verificar</button>
            {pending.method !== "card" && <button type="button" onClick={() => { setPending(null); setMessage(""); setStep("method"); }} className="min-h-11 underline">Escolher outra forma</button>}</div>
        </section> : <form onSubmit={next} onChange={() => setError("")} className={panel} noValidate={step !== "payer"}>
          <ol aria-label="Etapas do pagamento" className="mb-6 flex gap-2">{steps.map((item, index) => <li key={item} aria-current={item === step ? "step" : undefined} className="min-w-0 flex-1 text-xs font-semibold"><span className={`mb-2 block h-1.5 rounded-full ${index <= position ? "bg-blue-600" : "bg-slate-200 dark:bg-slate-700"}`} /><span className={item === step ? "" : "text-slate-600 dark:text-slate-400"}>{names[item]}</span></li>)}</ol>

          {step === "method" && <fieldset className="min-w-0"><legend className="contents">{title("Como você quer pagar?")}</legend>
            <div className="mt-4 space-y-3">
              {state.saved_card && <div className="flex items-stretch gap-2"><label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl border p-4 has-checked:border-blue-600! has-checked:bg-blue-50 dark:has-checked:bg-blue-950"><input type="radio" name="forma" checked={method === "card" && useSaved} onChange={() => { setMethod("card"); setUseSaved(true); }} /><CreditCard aria-hidden className="shrink-0" /><span className="min-w-0"><strong className="block">{brandNames[state.saved_card.brand]} final {state.saved_card.last4}</strong><span className="text-sm">Cartão salvo</span></span></label><button type="button" disabled={busy} onClick={() => void forget()} className="px-2 text-sm underline">Remover</button></div>}
              {methods.map(({ key, label, text, icon: Icon }) => <label key={key} className="flex cursor-pointer items-center gap-3 rounded-xl border p-4 has-checked:border-blue-600! has-checked:bg-blue-50 dark:has-checked:bg-blue-950"><input type="radio" name="forma" checked={method === key && !(key === "card" && useSaved)} onChange={() => { setMethod(key); setUseSaved(false); }} /><Icon aria-hidden className="shrink-0" /><span className="min-w-0"><strong className="block">{key === "card" && state.saved_card ? "Outro cartão de crédito" : label}</strong><span className="text-sm">{key === "card" && !state.card ? "Você paga na página segura da Efí" : text}</span></span></label>)}
            </div>
          </fieldset>}

          {step === "payer" && <div className="space-y-4">{title("Dados de quem vai pagar")}
            <Input label="Nome completo" autoComplete="name" required maxLength={120} value={payer.name} onChange={(event) => setPayer({ ...payer, name: event.target.value })} />
            <div className="grid gap-4 sm:grid-cols-2"><Input label="CPF" inputMode="numeric" required placeholder="000.000.000-00" value={payer.cpf} onChange={(event) => setPayer({ ...payer, cpf: formatCpf(event.target.value) })} />
              <Input label="Celular com DDD" type="tel" autoComplete="tel-national" required placeholder="(00) 00000-0000" value={payer.phone} onChange={(event) => setPayer({ ...payer, phone: formatPhone(event.target.value) })} /></div>
            {needsAddress && <div className="grid gap-4 sm:grid-cols-2">
              <Input label="CEP" inputMode="numeric" autoComplete="postal-code" required placeholder="00000-000" value={address.zipcode} onChange={(event) => setAddress({ ...address, zipcode: formatZip(event.target.value) })} />
              <Input label="Rua" autoComplete="address-line1" required maxLength={200} value={address.street} onChange={(event) => setAddress({ ...address, street: event.target.value })} />
              <Input label="Número" required maxLength={20} value={address.number} onChange={(event) => setAddress({ ...address, number: event.target.value })} />
              <Input label="Bairro" required maxLength={100} value={address.neighborhood} onChange={(event) => setAddress({ ...address, neighborhood: event.target.value })} />
              <Input label="Cidade" autoComplete="address-level2" required maxLength={100} value={address.city} onChange={(event) => setAddress({ ...address, city: event.target.value })} />
              <div><label htmlFor="estado" className="block text-sm font-medium">Estado</label><select id="estado" required value={address.state} onChange={(event) => setAddress({ ...address, state: event.target.value })} className={`${control} dark:bg-slate-900`}><option value="">Selecione</option>{states.map((item) => <option key={item}>{item}</option>)}</select></div>
            </div>}
          </div>}

          {step === "card" && <div className="space-y-5">{title("Dados do cartão")}
            <CreditCard3D card={card} flipped={flipped} />
            <Input id="cartao-number" label="Número do cartão" inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" value={card.number} onChange={(event) => setCard({ ...card, number: formatCard(event.target.value) })} />
            <Input id="cartao-name" label="Nome impresso no cartão" autoComplete="cc-name" maxLength={60} value={card.name} onChange={(event) => setCard({ ...card, name: event.target.value })} />
            <div className="grid grid-cols-2 gap-4"><Input id="cartao-expiry" label="Validade" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" value={card.expiry} onChange={(event) => setCard({ ...card, expiry: formatExpiry(event.target.value) })} />
              <Input id="cartao-cvv" label="CVV" type="password" inputMode="numeric" autoComplete="cc-csc" placeholder={brandOf(card.number) === "amex" ? "4 números" : "3 números"} value={card.cvv} onFocus={() => setFlipped(true)} onBlur={() => setFlipped(false)} onChange={(event) => setCard({ ...card, cvv: digits(event.target.value).slice(0, 4) })} /></div>
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={save} onChange={(event) => setSave(event.target.checked)} className="mt-1" /><span><strong>Salvar cartão para os próximos pagamentos</strong><br />Guardamos só a bandeira, os 4 últimos números, um código da Efí e seus dados de pagador, criptografados. Nada é cobrado sem você confirmar, e você pode remover quando quiser.</span></label>
          </div>}

          {step === "review" && <div>{title("Revise e confirme")}
            <dl className="mt-4 space-y-3 text-sm">
              <div><dt className="text-slate-600 dark:text-slate-400">Plano</dt><dd className="font-semibold">{plan.name} — {cycles[cycle]}</dd></div>
              <div><dt className="text-slate-600 dark:text-slate-400">Pagamento</dt><dd className="font-semibold">{saved ? `${brandNames[saved.brand]} final ${saved.last4}` : method === "card" ? `${brandNames[brandOf(card.number) ?? "visa"]} final ${digits(card.number).slice(-4)}, à vista` : method === "pix" ? "Pix" : "Boleto com vencimento em 3 dias"}</dd></div>
              {!saved && <div><dt className="text-slate-600 dark:text-slate-400">Pagador</dt><dd className="font-semibold break-words">{payer.name}, CPF {payer.cpf}</dd></div>}
              <div><dt className="text-slate-600 dark:text-slate-400">Total</dt><dd className="text-xl font-extrabold">{brl(amount)}</dd></div>
            </dl>
            <p className="mt-4 text-sm">Pagamento único. Não há renovação automática: avisamos antes do fim do período.</p>
          </div>}

          <div className="mt-6 flex flex-wrap justify-between gap-3">{position > 0 ? <button type="button" disabled={busy} onClick={() => go(-1)} className={plain}>Voltar</button> : <Link href="/plans" className={`${plain} inline-flex items-center`}>Trocar plano</Link>}
            <button disabled={busy} className={primary}>{busy ? "Processando…" : step !== "review" ? "Continuar" : method === "card" ? `Pagar ${brl(amount)}` : method === "pix" ? "Gerar Pix" : "Gerar boleto"}</button></div>
        </form>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
        <p role="status" className="text-sm">{message}</p>
      </div>
      <aside aria-label="Resumo da compra" className={`${panel} h-fit text-sm`}>
        <h2 className="font-bold">{plan.name}</h2><p className="mt-1">Acesso por {cycles[cycle]}</p><p className="mt-3 text-2xl font-extrabold">{brl(amount)}</p>
        <p className="mt-4 flex gap-2 text-slate-600 dark:text-slate-400"><Lock aria-hidden className="size-4 shrink-0" />Pagamento processado pela Efí. O número do cartão e o CVV não passam pelos nossos servidores.</p>
      </aside>
    </div>
  </div></main>;
}
