import type { Metadata } from "next";
import { connection } from "next/server";

import type { Concurso, ConcursoResult } from "@/lib/concursos";

/** Dados das páginas abertas. Só para componentes de servidor. */
export type PublicQuestionCard = { id: number; slug: string; discipline: string; topic: string; banca: string; year: number; excerpt: string };
export type PublicQuestion = PublicQuestionCard & {
  statement: string; options: string[]; role: string; institution: string; has_support_text: boolean; discipline_slug: string; related: PublicQuestionCard[];
};
export type PublicDiscipline = { slug: string; name: string; count: number };
export type PublicConcurso = Concurso & {
  slug: string; indexable: boolean; description: string; xray: string; syllabi: { id: number; role: string; disciplines: { name: string; items: string[] }[] }[];
};
export type XrayCard = { slug: string; name: string; logo: string; exams: number; questions: number; years: [number, number] };
export type Xray = {
  slug: string; name: string; logo: string; filter: string; role: { slug: string; name: string } | null; roles: { slug: string; name: string; exams: number }[];
  questions: number; years: [number, number]; others: number; indexable: boolean;
  exams: { title: string; role: string; year: number; source_url: string; questions: number }[];
  disciplines: { name: string; count: number; percent: number; exams: number; stored: number; classified: number; topics: { name: string; count: number; percent: number }[] }[];
};
type SitemapEntry = { id: number; slug: string; updated_at: string };

const REVALIDATE = 600;
const API = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

/** null quando não existe; outros erros interrompem a página, para o Google não achar que ela sumiu. */
async function load<T>(path: string): Promise<T | null> {
  await connection(); // Nunca durante o build: a API pode ainda estar na versão anterior.
  const response = await fetch(`${API}${path}`, { next: { revalidate: REVALIDATE }, signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`A API respondeu ${response.status} em ${path}`);
  return response.json() as Promise<T>;
}

export const getPublicOverview = () => load<{ count: number; disciplines: PublicDiscipline[] }>("/api/public/questions/");
export const getPublicDiscipline = (slug: string, page: number) =>
  load<{ discipline: PublicDiscipline; page: number; pages: number; results: PublicQuestionCard[] }>(`/api/public/questions/?discipline=${encodeURIComponent(slug)}&page=${page}`);
export const getPublicQuestion = (id: number) => load<PublicQuestion>(`/api/public/questions/${id}/`);
export const getPublicConcurso = (id: number) => load<PublicConcurso>(`/api/public/concursos/${id}/`);
export const getOpenConcursos = (page: number, size: number) => load<ConcursoResult>(`/api/concursos/?status=open&limit=${size}&offset=${(page - 1) * size}`);
export const getXrayList = () => load<{ results: XrayCard[] }>("/api/public/xray/");
export const getXray = (banca: string, role = "") => load<Xray>(`/api/public/xray/${encodeURIComponent(banca)}/${role ? `${encodeURIComponent(role)}/` : ""}`);
export const getSitemap = () => load<{ questions: SitemapEntry[]; disciplines: string[]; xray?: string[]; concursos: SitemapEntry[] }>("/api/public/sitemap/");

export const siteUrl = () => (process.env.APP_PUBLIC_URL || "http://localhost:3000").replace(/\/$/, "");
export const questionPath = (item: { id: number; slug: string }) => `/questoes/${item.id}-${item.slug}`;
export const concursoPath = (item: { id: number; slug: string }) => `/concursos-abertos/${item.id}-${item.slug}`;

export const yearsLabel = ([first, last]: [number, number]) => (first === last ? `${first}` : `${first} a ${last}`);
export const plural = (count: number, one: string, many: string) => `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;

/** "123-qualquer-coisa" vira 123. */
export function idFromSlug(slug: string) {
  const id = Number(/^([1-9]\d{0,8})(?:-|$)/.exec(slug)?.[1]);
  return Number.isInteger(id) ? id : null;
}

export function pageNumber(value: string | string[] | undefined) {
  if (value === undefined) return 1;
  return typeof value === "string" && /^[1-9]\d{0,4}$/.test(value) ? Number(value) : null;
}

export function pageMetadata({ title, description, path, index = true }: { title: string; description: string; path: string; index?: boolean }): Metadata {
  const url = `${siteUrl()}${path}`;
  return {
    title, description, alternates: { canonical: url }, robots: { index, follow: true },
    openGraph: { title, description, url, siteName: "Conectado em Concursos", locale: "pt_BR", type: "website", images: [`${siteUrl()}/icons/icon-512.png`] },
  };
}
