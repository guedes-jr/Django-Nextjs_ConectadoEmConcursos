import type { Metadata } from "next";
import { optionLabel } from "@/lib/options";
import { notFound, permanentRedirect } from "next/navigation";

import { cardClass, PublicPage, SignupCard, type Crumb } from "@/components/public/PublicPage";
import { QuestionLinks } from "@/components/public/QuestionLinks";
import { getPublicQuestion, idFromSlug, pageMetadata, questionPath } from "@/lib/public";

type Props = { params: Promise<{ slug: string }> };

async function read({ params }: Props) {
  const { slug } = await params;
  const id = idFromSlug(slug);
  const question = (id && (await getPublicQuestion(id))) || notFound();
  if (`${question.id}-${question.slug}` !== slug) permanentRedirect(questionPath(question));
  return question;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const question = await read(props);
  const origin = [question.banca, question.year].filter(Boolean).join(" ");
  return pageMetadata({ title: `Questão de ${question.topic || question.discipline} (${origin}): ${question.excerpt.slice(0, 60).trim()}`, description: `${question.discipline}, ${origin}. ${question.excerpt}`, path: questionPath(question) });
}

export default async function PublicQuestionPage(props: Props) {
  const question = await read(props);
  const path = questionPath(question);
  const crumbs: Crumb[] = [{ label: "Início", href: "/" }, { label: "Questões", href: "/questoes" }];
  if (question.discipline_slug) crumbs.push({ label: question.discipline, href: `/questoes/disciplina/${question.discipline_slug}` });
  crumbs.push({ label: `Questão ${question.id}`, href: path });
  const details = [["Banca", question.banca], ["Ano", question.year], ["Órgão", question.institution], ["Cargo", question.role], ["Assunto", question.topic]].filter(([, value]) => value);
  return (
    <PublicPage crumbs={crumbs}>
      <article className={`${cardClass} space-y-5`}>
        <h1 className="text-2xl font-extrabold tracking-tight">Questão de {question.discipline}{question.banca && ` — ${question.banca} ${question.year}`}</h1>
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {details.map(([label, value]) => <div key={label} className="flex gap-1.5"><dt className="text-slate-600 dark:text-slate-300">{label}:</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
        {question.has_support_text && <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">Esta questão usa um texto de apoio, disponível para quem tem conta.</p>}
        {/* HTML já limpo pela API: apenas formatação, sem links, imagens ou atributos. */}
        <div className="question-rich-content break-words leading-7" dangerouslySetInnerHTML={{ __html: question.statement }} />
        <ol className="space-y-3">
          {question.options.map((option, index) => (
            <li key={index} className="flex gap-3 rounded-xl border border-slate-200 p-3 leading-6 dark:!border-slate-600">
              <span className="font-bold">{optionLabel(question.options, index).toUpperCase()}</span>
              <div className="question-rich-content min-w-0 break-words" dangerouslySetInnerHTML={{ __html: option }} />
            </li>
          ))}
        </ol>
      </article>
      <SignupCard title="Qual é a resposta certa?" text="Crie sua conta grátis para responder e ver a explicação. Você volta direto para esta questão." next={`/questions?question=${question.id}`} action="Responder grátis" />
      {question.related.length > 0 && <section className="space-y-4"><h2 className="text-xl font-bold">Outras questões de {question.discipline}</h2><QuestionLinks items={question.related} /></section>}
    </PublicPage>
  );
}
