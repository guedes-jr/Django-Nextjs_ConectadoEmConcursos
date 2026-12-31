import { http } from "@/lib/http";
import type { Subscription } from "@/lib/plans";
import type { BillingCycle } from "@/types/plans";

export type Method = "pix" | "boleto" | "card";
export type Brand = "visa" | "mastercard" | "amex" | "elo";
export const brandNames: Record<Brand, string> = { visa: "Visa", mastercard: "Mastercard", amex: "American Express", elo: "Elo" };

export type Pending = { plan: string; cycle: BillingCycle; method: Method; amount: number; pix: string; qr: string; barcode: string; pdf: string; due: string };
export type Challenge = { url: string; creq: string; session: string };
export type CheckoutState = {
  native: boolean;
  card: { account: string; environment: "production" | "sandbox" } | null;
  saved_card: { brand: Brand; last4: string } | null;
  /** Valores em centavos; `detail` explica por que esta compra não é possível agora. */
  quote: { kind: "new" | "renewal" | "upgrade"; full: number; credit: number; amount: number } | { detail: string } | null;
  last_status: string | null;
  name: string; status: string | null; pending: Pending | null; subscription: Subscription | null;
};
export type Address = { street: string; number: string; neighborhood: string; zipcode: string; city: string; state: string };
export type Customer = { name: string; cpf: string; phone: string; address?: Address };
export type PayRequest = {
  plan: string; cycle: BillingCycle; method: Method; amount?: number; customer?: Customer;
  payment_token?: string; tds_identifier?: string; brand?: Brand; last4?: string; save_card?: boolean; use_saved?: boolean;
};

const base = "/api/subscription/checkout/";
export const getCheckout = async (plan?: string, cycle?: BillingCycle) => (await http.get<CheckoutState>(base, { params: { plan, cycle } })).data;
export const pay = async (body: PayRequest) => (await http.post<{ status: string; pending: Pending | null; challenge?: Challenge | null }>(`${base}pay/`, body, { timeout: 60000 })).data;
export const removeCard = () => http.delete(`${base}card/`);

export type CardData = { number: string; name: string; expiry: string; cvv: string };
type Account = NonNullable<CheckoutState["card"]>;

type Library = {
  setAccount: (account: string) => Library;
  setEnvironment: (environment: string) => Library;
  setCreditCardData: (data: object) => { getPaymentToken: () => Promise<{ payment_token?: string; tds_identifier?: string }> };
  get3dsIdentifier: (token: string, total: number) => Promise<{ tds_identifier?: string }>;
};
/** Devolvida dentro de um objeto: a biblioteca lança erro se uma função assíncrona a devolver direto. */
async function library(account: Account) {
  const { default: Efi } = await import("payment-token-efi");
  // Os tipos do pacote ainda não descrevem o 3DS.
  const efi = Efi.CreditCard as unknown as Library;
  efi.setAccount(account.account).setEnvironment(account.environment);
  return { efi };
}

/** Envia o cartão do navegador direto para a Efí. Nosso servidor recebe apenas o token devolvido. */
export async function tokenize(account: Account, card: CardData, document: string, brand: Brand, reuse: boolean, amountMinor: number) {
  const [month, year] = card.expiry.split("/");
  const { efi } = await library(account);
  const result = await efi.setCreditCardData({
    brand, number: card.number, cvv: card.cvv, expirationMonth: month, expirationYear: `20${year}`,
    holderName: card.name.trim(), holderDocument: document, reuse, enable3ds: true, totalValue: amountMinor,
  }).getPaymentToken();
  if (!result?.payment_token || !result.tds_identifier) throw new Error("token");
  return { payment_token: result.payment_token, tds_identifier: result.tds_identifier };
}

/** Só para guardar: não cobra nem consulta o banco. */
export async function tokenizeForLater(account: Account, card: CardData, document: string, brand: Brand) {
  const [month, year] = card.expiry.split("/");
  const { efi } = await library(account);
  const result = await efi.setCreditCardData({
    brand, number: digits(card.number), cvv: card.cvv, expirationMonth: month, expirationYear: `20${year}`,
    holderName: card.name.trim(), holderDocument: document, reuse: true,
  }).getPaymentToken();
  if (!result?.payment_token) throw new Error("token");
  return result.payment_token;
}

export async function verifySavedCard(account: Account, amountMinor: number) {
  const { payment_token } = (await http.post<{ payment_token: string }>(`${base}card/`)).data;
  const { efi } = await library(account);
  const { tds_identifier } = await efi.get3dsIdentifier(payment_token, amountMinor);
  if (!tds_identifier) throw new Error("token");
  return tds_identifier;
}

export const digits = (value: string) => value.replace(/\D/g, "");
export function brandOf(value: string): Brand | null {
  const number = digits(value);
  if (/^(4011(78|79)|43(1274|8935)|45(1416|7393|763[12])|50(4175|6699|67[0-7]\d|9\d{3})|627780|63(6297|6368)|65(0[0-9]{3}|16[5-7]\d|50[0-5]\d))/.test(number)) return "elo";
  if (/^3[47]/.test(number)) return "amex";
  if (/^(5[1-5]|2(22[1-9]|2[3-9]|[3-6]|7[01]|720))/.test(number)) return "mastercard";
  if (/^4/.test(number)) return "visa";
  return null;
}
export const formatCard = (value: string) => {
  const number = digits(value).slice(0, brandOf(value) === "amex" ? 15 : 16);
  return brandOf(number) === "amex" ? number.replace(/^(\d{4})(\d{1,6})?(\d{1,5})?$/, (_, a, b, c) => [a, b, c].filter(Boolean).join(" ")) : number.replace(/(\d{4})(?=\d)/g, "$1 ");
};
export const formatExpiry = (value: string) => { const number = digits(value).slice(0, 4); return number.length > 2 ? `${number.slice(0, 2)}/${number.slice(2)}` : number; };
export const formatCpf = (value: string) => digits(value).slice(0, 11).replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
export const formatPhone = (value: string) => digits(value).slice(0, 11).replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{4,5})(\d{4})$/, "$1-$2");
export const formatZip = (value: string) => digits(value).slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");

export function validCpf(value: string) {
  const cpf = digits(value);
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  return [9, 10].every((size) => {
    const total = [...cpf.slice(0, size)].reduce((sum, digit, index) => sum + Number(digit) * (size + 1 - index), 0);
    return ((total * 10) % 11) % 10 === Number(cpf[size]);
  });
}
function luhn(number: string) {
  return [...number].reverse().reduce((sum, digit, index) => {
    const value = Number(digit) * (index % 2 ? 2 : 1);
    return sum + (value > 9 ? value - 9 : value);
  }, 0) % 10 === 0;
}
/** Devolve o campo com problema e o motivo, ou null. */
export function cardProblem(card: CardData): [keyof CardData, string] | null {
  const number = digits(card.number), brand = brandOf(number);
  if (!brand) return ["number", "Aceitamos Visa, Mastercard, Elo e American Express."];
  if (number.length !== (brand === "amex" ? 15 : 16) || !luhn(number)) return ["number", "Confira o número do cartão."];
  if (!/\S+\s+\S+/.test(card.name)) return ["name", "Digite o nome como está no cartão."];
  const [month, year] = card.expiry.split("/").map(Number);
  if (!month || month > 12 || !year || new Date(2000 + year, month) <= new Date()) return ["expiry", "Confira a validade do cartão."];
  if (digits(card.cvv).length !== (brand === "amex" ? 4 : 3)) return ["cvv", "Confira o código de segurança."];
  return null;
}
