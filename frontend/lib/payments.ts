import { http } from "@/lib/http";

export type Gateway = "efi" | "asaas" | "stripe";
export const gatewayNames: Record<Gateway, string> = { efi: "Efí", asaas: "Asaas", stripe: "Stripe" };

export type SalesConfig = { source: string; gateway: Gateway; enabled: boolean; sandbox: boolean; notification_url: string; has_client_id: boolean; has_client_secret: boolean };
type Shared = { sandbox: boolean; pix_missing: string[] };
export type Providers = {
  efi: Shared & { pix_key: string; payee_code: string; has_certificate: boolean; certificate_expires: string | null };
  asaas: Shared & { pix_key: string; source: string; has_api_key: boolean; has_webhook_token: boolean };
  stripe: Shared & { source: string; has_secret_key: boolean; has_webhook_secret: boolean };
};
export type PixCharge = {
  id: string; gateway: Gateway; sandbox: boolean; amount: number; description: string;
  status: "creating" | "open" | "paid" | "refunded" | "expired" | "canceled" | "failed"; status_label: string;
  code: string; qr: string; expires_at: string; created_at: string; paid_at: string | null;
};
export type NewPix = { gateway: Gateway; amount: string; description: string; hours: number; name?: string; email?: string; tax_id?: string };

const base = "/api/backoffice/settings/payments/";
const data = <T,>(request: Promise<{ data: T }>) => request.then((response) => response.data);
export const payments = {
  sales: () => data(http.get<SalesConfig>(base)),
  saveSales: (body: object) => data(http.put<SalesConfig>(base, body)),
  testEfi: () => data(http.post<{ detail: string }>(`${base}test/`)),
  providers: () => data(http.get<Providers>(`${base}providers/`)),
  saveProvider: (gateway: Gateway, body: object) => data(http.put<Providers>(`${base}providers/${gateway}/`, body)),
  testProvider: (gateway: Gateway) => data(http.post<{ detail: string }>(`${base}providers/${gateway}/test/`)),
  pix: (gateway: Gateway) => data(http.get<PixCharge[]>(`${base}pix/?gateway=${gateway}`)),
  createPix: (body: NewPix) => data(http.post<PixCharge>(`${base}pix/`, body)),
  refreshPix: (id: string) => data(http.post<PixCharge>(`${base}pix/${id}/refresh/`)),
  cancelPix: (id: string) => data(http.post<PixCharge>(`${base}pix/${id}/cancel/`)),
};

export const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const moment = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
