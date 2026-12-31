import type { Payment } from "@/lib/subscription";
import { brl, cycleNames, day, panel } from "./shared";

const methods = { pix: "Pix", boleto: "Boleto", card: "Cartão", "": "" };
const statuses = { paid: ["Pago", "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100"], refunding: ["Reembolso em andamento", "bg-amber-100 text-amber-950 dark:bg-amber-900 dark:text-amber-50"], refunded: ["Reembolsado", "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100"] } as const;

export function PaymentHistory({ rows }: { rows: Payment[] }) {
  return <section aria-label="Histórico de pagamentos" className={panel}>
    <h2 className="text-lg font-bold">Histórico de pagamentos</h2>
    {rows.length === 0 ? <p className="mt-2 text-sm">Seus pagamentos confirmados aparecem aqui.</p> : <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-700">{rows.map((row) =>
      <li key={row.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-4">
        <div className="min-w-0"><p className="font-semibold">{row.plan}{row.cycle && ` · ${cycleNames[row.cycle].toLowerCase()}`}</p>
          <p className="text-sm text-slate-600 dark:text-slate-400">Pago em {day(row.paid_at)}{methods[row.method] && ` · ${methods[row.method]}`}</p>
          {row.period_start && row.period_end && <p className="text-sm text-slate-600 dark:text-slate-400">Período de {day(row.period_start)} a {day(row.period_end)}</p>}
          {row.credit !== null && <p className="text-sm text-slate-600 dark:text-slate-400">Desconto da troca: {brl(row.credit)}</p>}</div>
        <div className="sm:text-right"><p className="font-bold">{row.amount === null ? "—" : brl(row.amount)}</p><span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${statuses[row.status][1]}`}>{statuses[row.status][0]}</span></div>
      </li>)}</ul>}
  </section>;
}
