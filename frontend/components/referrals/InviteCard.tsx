"use client";

import { useEffect, useState } from "react";
import { getInvite, rememberInvite, studyGoal, type InviteTerms } from "@/lib/referrals";

export function InviteCard({ code }: { code: string }) {
  const [terms, setTerms] = useState<InviteTerms | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    getInvite(code)
      .then((data) => { if (active) setTerms(data.enabled ? data : null); if (data.enabled) rememberInvite(code); })
      .catch(() => { /* Convite inválido: a página convida do mesmo jeito, sem prometer bônus. */ })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [code]);

  if (loading) return <p role="status">Abrindo seu convite…</p>;
  return (
    <section className="rounded-2xl bg-blue-700 p-6 text-white sm:p-10">
      <h1 className="text-3xl font-extrabold tracking-tight">{terms ? `Você ganhou um convite: ${terms.days} dias do plano ${terms.plan}` : "Estude para concursos de graça"}</h1>
      <p className="mt-4 max-w-2xl leading-7 text-blue-50">
        {terms
          ? `Crie sua conta grátis e responda a ${studyGoal(terms)}. Os ${terms.days} dias são liberados sozinhos, sem cartão e sem cobrança no fim.`
          : "Este convite não está mais valendo, mas você pode criar sua conta grátis e começar a estudar agora."}
      </p>
      <a href="/login?cadastro=1&next=/dashboard" className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-white px-5 font-bold !text-blue-800 hover:bg-blue-50">Criar conta grátis</a>
    </section>
  );
}
