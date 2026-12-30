import type { MetadataRoute } from "next";

import { concursoPath, getSitemap, questionPath, siteUrl } from "@/lib/public";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const data = await getSitemap();
  const base = siteUrl();
  return [
    ...["/", "/questoes", "/concursos-abertos", ...(data?.xray?.length ? ["/raio-x"] : [])].map((path) => ({ url: `${base}${path}` })),
    ...(data?.disciplines ?? []).map((slug) => ({ url: `${base}/questoes/disciplina/${slug}` })),
    ...(data?.xray ?? []).map((path) => ({ url: `${base}/raio-x/${path}` })),
    ...(data?.concursos ?? []).map((item) => ({ url: `${base}${concursoPath(item)}`, lastModified: item.updated_at })),
    ...(data?.questions ?? []).map((item) => ({ url: `${base}${questionPath(item)}`, lastModified: item.updated_at })),
  ];
}
