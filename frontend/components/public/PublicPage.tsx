import Link from "next/link";
import type { ReactNode } from "react";

import { PublicFooter, PublicNav } from "@/components/layout/PublicNav";
import { siteUrl } from "@/lib/public";

export type Crumb = { label: string; href: string };

export const cardClass = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6";
export const linkClass = "font-semibold text-blue-700 underline-offset-2 hover:underline dark:text-blue-300";

export function PublicPage({ crumbs = [], children }: { crumbs?: Crumb[]; children: ReactNode }) {
  const data = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.label, item: `${siteUrl()}${crumb.href}` })),
  };
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <PublicNav />
      <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-5 sm:py-12">
        {crumbs.length > 0 && (
          <nav aria-label="Você está em" className="text-sm text-slate-600 dark:text-slate-300">
            <ol className="flex flex-wrap gap-x-2 gap-y-1">
              {crumbs.map((crumb, index) => (
                <li key={crumb.href} className="flex gap-2">
                  {index > 0 && <span aria-hidden="true">/</span>}
                  {index < crumbs.length - 1 ? <Link href={crumb.href} className="hover:underline">{crumb.label}</Link> : <span aria-current="page">{crumb.label}</span>}
                </li>
              ))}
            </ol>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />
          </nav>
        )}
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}

/** Convite para criar a conta e voltar direto ao que o visitante estava vendo. */
export function SignupCard({ title, text, next, action }: { title: string; text: string; next: string; action: string }) {
  return (
    <section className="rounded-2xl bg-blue-700 p-6 text-white">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-blue-50">{text}</p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <a href={`/login?cadastro=1&next=${encodeURIComponent(next)}`} rel="nofollow" className="inline-flex min-h-11 items-center rounded-lg bg-white px-5 text-sm font-bold !text-blue-800 hover:bg-blue-50">{action}</a>
        <a href={next} rel="nofollow" className="inline-block text-sm font-semibold text-white underline">Já tenho conta</a>
      </div>
    </section>
  );
}

export function Pagination({ page, pages, path }: { page: number; pages: number; path: string }) {
  if (pages <= 1) return null;
  const href = (number: number) => (number === 1 ? path : `${path}?pagina=${number}`);
  return (
    <nav aria-label="Paginação" className="flex items-center justify-between gap-3 text-sm">
      {page > 1 ? <Link href={href(page - 1)} className={linkClass}>← Anterior</Link> : <span />}
      <span>Página {page} de {pages}</span>
      {page < pages ? <Link href={href(page + 1)} className={linkClass}>Próxima →</Link> : <span />}
    </nav>
  );
}
