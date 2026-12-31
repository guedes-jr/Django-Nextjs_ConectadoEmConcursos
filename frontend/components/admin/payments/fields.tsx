import { type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, useId } from "react";

export const inputClass = "mt-1 block h-11 w-full min-w-0 rounded-lg border border-slate-300! bg-transparent px-3 dark:border-slate-500! file:mr-3 file:h-full file:border-0 file:bg-transparent file:font-semibold";
export const primaryButton = "min-h-11 rounded-lg bg-blue-700! px-4 text-sm font-semibold text-white! disabled:opacity-50";
export const plainButton = "min-h-11 rounded-lg border border-slate-300! px-4 text-sm font-semibold disabled:opacity-50 dark:border-slate-500!";

export function Field({ label, hint, ...input }: { label: string; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return <div>
    <label className="block text-sm font-medium">{label}<input {...input} className={inputClass} /></label>
    {hint && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{hint}</p>}
  </div>;
}

/** Credencial: nunca volta do servidor; em branco, a salva é mantida. */
export function SecretField({ label, saved, value, onChange, hint, maxLength = 512 }: { label: string; saved: boolean; value: string; onChange: (value: string) => void; hint?: ReactNode; maxLength?: number }) {
  return <Field label={label} hint={hint} type="password" autoComplete="new-password" maxLength={maxLength} value={value} onChange={(event) => onChange(event.target.value)} placeholder={saved ? "Salvo — deixe em branco para manter" : "Não informado"} />;
}

/** O rótulo fica fora do seletor: dentro, o leitor de tela leria também as opções. */
export function SelectField({ label, children, ...select }: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return <div><label htmlFor={id} className="block text-sm font-medium">{label}</label><select id={id} {...select} className={inputClass}>{children}</select></div>;
}

export function Environment({ sandbox, onChange }: { sandbox: boolean; onChange: (sandbox: boolean) => void }) {
  return <SelectField label="Ambiente" value={sandbox ? "sandbox" : "production"} onChange={(event) => onChange(event.target.value === "sandbox")}>
    <option value="sandbox">Homologação (testes)</option><option value="production">Produção (dinheiro real)</option>
  </SelectField>;
}
