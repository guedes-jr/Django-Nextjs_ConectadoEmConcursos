"use client";

import { useId, useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff, type LucideIcon } from "lucide-react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "id"> & {
  label: string;
  icon: LucideIcon;
  hint?: string;
  errors?: string[];
};

/**
 * Campo das telas de acesso. As cores usam `!` porque uma regra global pinta todo
 * elemento arredondado com borda da mesma cor do cartão, e o campo sumiria no tema escuro.
 */
export function AuthField({ label, icon: Icon, hint, errors, type = "text", ...input }: Props) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  const error = errors?.length ? errors.join(" ") : null;
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</label>
      <div className={`mt-1.5 flex h-12 items-center gap-2.5 rounded-xl border bg-slate-50! px-3.5 transition-colors focus-within:bg-white! focus-within:ring-2 dark:bg-slate-950! dark:focus-within:bg-slate-950! ${error
        ? "border-red-500! focus-within:ring-red-500/40 dark:border-red-400!"
        : "border-slate-300! hover:border-slate-400! focus-within:border-blue-600! focus-within:ring-blue-600/30 dark:border-slate-600! dark:hover:border-slate-500! dark:focus-within:border-blue-400! dark:focus-within:ring-blue-400/40"}`}>
        <Icon size={18} aria-hidden="true" className="shrink-0 text-slate-500 dark:text-slate-400" />
        <input
          {...input}
          id={id}
          type={isPassword && visible ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className="auth-input h-full min-w-0 flex-1 rounded-none! border-0! bg-transparent! p-0! text-base! text-slate-900 shadow-none! outline-none placeholder:text-slate-500! dark:text-slate-100! dark:placeholder:text-slate-400! sm:text-sm!"
        />
        {isPassword && (
          <button type="button" onClick={() => setVisible((value) => !value)} aria-label={visible ? "Ocultar senha" : "Mostrar senha"} aria-pressed={visible}
            className="-mr-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
            {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        )}
      </div>
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
