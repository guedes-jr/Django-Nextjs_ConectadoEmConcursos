"use client";

import { useState, type ReactNode } from "react";

const SIZES = { sm: "h-9 w-9 rounded-lg p-0.5", md: "h-12 w-12 rounded-xl p-0.5", lg: "h-16 w-16 rounded-2xl p-1" };
const backend = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").replace(/\/+$/, "");

/**
 * Logo da banca sobre fundo branco, nos dois temas: os arquivos têm fundo branco e cores
 * escuras. Decorativo, porque o nome da banca sempre aparece ao lado em texto.
 */
export function BancaLogo({ src, size = "md", fallback = null }: { src?: string | null; size?: keyof typeof SIZES; fallback?: ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <>{fallback}</>;
  return (
    <span className={`grid shrink-0 place-items-center self-start overflow-hidden border border-slate-200! bg-white! dark:border-slate-600! ${SIZES[size]}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src.startsWith("/") ? `${backend}${src}` : src} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" onError={() => setFailed(src)} />
    </span>
  );
}
