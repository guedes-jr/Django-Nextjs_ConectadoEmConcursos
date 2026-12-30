import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { siteUrl } from "@/lib/public";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/accounts/", "/admin"] }, sitemap: `${siteUrl()}/sitemap.xml` };
}
