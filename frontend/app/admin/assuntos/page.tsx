"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Pencil, Sparkles, Trash2 } from "lucide-react";
import { topicsAdmin, type AdminTopic, type ClassificationEstimate, type TopicsPage, type TopicSuggestions } from "@/lib/backoffice";
import { adminError } from "@/components/admin/useAdminListing";
import { PageHeader } from "@/components/admin/PageHeader";
import { Notice, LoadingState, EmptyState } from "@/components/admin/Notice";
import { FloatingNotice } from "@/components/admin/FloatingNotice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

const select = "h-10 w-full rounded-md border bg-background px-3 text-sm";
const count = (value: number) => value.toLocaleString("pt-BR");

export default function TopicsAdminPage() {
  const [discipline, setDiscipline] = useState("");
  const [data, setData] = useState<TopicsPage | null>(null);
  const [suggestions, setSuggestions] = useState<TopicSuggestions | null>(null);
  const [choices, setChoices] = useState<Record<number, number>>({});
  const [estimate, setEstimate] = useState<ClassificationEstimate | null>(null);
  const [names, setNames] = useState("");
  const [newDiscipline, setNewDiscipline] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stopRequested = useRef(false);
  const sequence = useRef(0);

  const load = useCallback(async (name: string) => {
    const id = ++sequence.current;
    try {
      const [page, pending] = await Promise.all([topicsAdmin.page(name), name ? topicsAdmin.suggestions(name) : null]);
      if (id !== sequence.current) return;
      setData(page); setSuggestions(pending); setChoices({}); setError(null);
    } catch (reason) { if (id === sequence.current) setError(adminError(reason, "Não foi possível carregar os assuntos.")); }
  }, []);
  useEffect(() => { setEstimate(null); setEditing(null); void load(discipline); }, [discipline, load]);
  useEffect(() => () => { stopRequested.current = true; }, []);

  async function run(action: () => Promise<string>, fallback: string) {
    setBusy(true); setError(null); setNotice(null);
    try { setNotice(await action()); await load(discipline); }
    catch (reason) { setError(adminError(reason, fallback)); }
    finally { setBusy(false); }
  }
  const created = (total: number) => total ? `${total} ${total === 1 ? "assunto incluído" : "assuntos incluídos"}.` : "Todos já estavam na lista.";

  async function classifyAll() {
    stopRequested.current = false;
    setRunning(true); setError(null); setNotice(null);
    let suggested = 0;
    try {
      while (!stopRequested.current) {
        const result = await topicsAdmin.classify(discipline);
        suggested += result.suggested;
        setNotice(`${suggested} sugestões recebidas · faltam ${count(result.remaining)} questões.`);
        if (!result.remaining || !result.processed) break;
      }
    } catch (reason) { setError(adminError(reason, "A classificação foi interrompida. As sugestões já recebidas foram mantidas.")); }
    finally { setRunning(false); setEstimate(null); await load(discipline); }
  }

  const active = data?.results.filter((topic) => topic.is_active) ?? [];
  const permissions = data?.permissions;
  const current = data?.disciplines.find((row) => row.discipline === discipline);

  const topicRow = (topic: AdminTopic) => (
    <li key={topic.id} className="flex flex-wrap items-center gap-3 py-2.5">
      {editing?.id === topic.id ? (
        <form className="flex flex-1 gap-2" onSubmit={(event) => { event.preventDefault(); void run(async () => { await topicsAdmin.update(topic.id, { name: editing.name }); setEditing(null); return "Assunto renomeado, inclusive nas questões."; }, "Não foi possível renomear."); }}>
          <Input aria-label="Novo nome do assunto" value={editing.name} maxLength={150} onChange={(event) => setEditing({ id: topic.id, name: event.target.value })} />
          <Button size="sm" disabled={busy || !editing.name.trim()}>Salvar</Button><Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
        </form>
      ) : <>
        <span className={`min-w-0 flex-1 basis-48 break-words text-sm font-medium ${topic.is_active ? "" : "text-slate-400 line-through"}`}>{topic.name}</span>
        <span className="text-xs text-slate-500">{count(topic.questions)} questões · {topic.syllabus_items} em editais</span>
        {permissions?.can_edit && <span className="flex items-center gap-1">
          <Switch checked={topic.is_active} disabled={busy} aria-label={`Assunto ativo: ${topic.name}`} onCheckedChange={(value) => void run(async () => { await topicsAdmin.update(topic.id, { is_active: value }); return value ? "Assunto ativado." : "Assunto desativado."; }, "Não foi possível alterar.")} />
          <Button size="icon" variant="ghost" aria-label={`Renomear ${topic.name}`} onClick={() => setEditing({ id: topic.id, name: topic.name })}><Pencil className="h-4 w-4" /></Button>
          {!topic.questions && !topic.syllabus_items && <Button size="icon" variant="ghost" aria-label={`Excluir ${topic.name}`} disabled={busy} onClick={() => void run(async () => { await topicsAdmin.remove(topic.id); return "Assunto excluído."; }, "Não foi possível excluir.")}><Trash2 className="h-4 w-4" /></Button>}
        </span>}
      </>}
    </li>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Assuntos" description="Defina a lista de assuntos de cada disciplina e classifique as questões." />
      <FloatingNotice message={notice} onDismiss={() => setNotice(null)} />
      {error && <Notice kind="error">{error}</Notice>}
      {!data && !error && <LoadingState label="Carregando assuntos..." />}
      {data && <>
        <Card className="space-y-3 p-5">
          <Label htmlFor="topic-discipline">Disciplina</Label>
          <select id="topic-discipline" className={select} value={discipline} disabled={running} onChange={(event) => setDiscipline(event.target.value)}>
            <option value="">Escolha uma disciplina</option>
            {discipline && !current && <option value={discipline}>{discipline} (nova)</option>}
            {data.disciplines.map((row) => <option key={row.discipline} value={row.discipline}>{row.discipline} — {count(row.unclassified)} de {count(row.questions)} questões sem assunto</option>)}
          </select>
          {permissions?.can_edit && !discipline && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (newDiscipline.trim()) setDiscipline(newDiscipline.trim()); }}>
            <div className="space-y-2"><Label htmlFor="new-discipline">Ou comece uma disciplina nova</Label><Input id="new-discipline" value={newDiscipline} maxLength={100} onChange={(event) => setNewDiscipline(event.target.value)} /></div>
            <Button type="submit" variant="outline">Continuar</Button>
          </form>}
        </Card>

        {discipline && <div className="grid gap-6 xl:grid-cols-2">
          <Card className="space-y-4 p-5">
            <h2 className="text-lg font-semibold">Lista de assuntos</h2>
            {data.outside_list.length > 0 && <Notice kind="info">{data.outside_list.length} {data.outside_list.length === 1 ? "assunto usado nas questões está" : "assuntos usados nas questões estão"} fora da lista. {permissions?.can_edit && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => created((await topicsAdmin.fromQuestions(discipline)).created), "Não foi possível incluir.")}>Incluir na lista</Button>}</Notice>}
            {data.results.length ? <ul className="divide-y divide-slate-200 dark:divide-slate-800">{data.results.map(topicRow)}</ul> : <EmptyState title="Nenhum assunto nesta disciplina" description="Cadastre os assuntos que os editais costumam cobrar." />}
            {permissions?.can_edit && <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(async () => { const result = await topicsAdmin.create(discipline, names.split("\n")); setNames(""); return created(result.created); }, "Não foi possível incluir os assuntos."); }}>
              <Label htmlFor="topic-names">Incluir assuntos (um por linha)</Label>
              <Textarea id="topic-names" rows={4} value={names} onChange={(event) => setNames(event.target.value)} placeholder={"Crase\nRegência verbal e nominal"} />
              <Button disabled={busy || !names.trim()}>Incluir assuntos</Button>
            </form>}
          </Card>

          <div className="space-y-6">
            {permissions?.can_classify && <Card className="space-y-3 p-5">
              <h2 className="text-lg font-semibold">Classificação por IA</h2>
              <p className="text-sm text-slate-500">A IA sugere um assunto da lista para cada questão publicada sem classificação. O texto das questões é enviado ao OpenRouter. Nada muda nas questões até você aprovar.</p>
              {!estimate && !running && <Button variant="outline" disabled={busy} onClick={() => void run(async () => { setEstimate(await topicsAdmin.estimate(discipline)); return "Estimativa calculada. Nenhuma questão foi enviada."; }, "Não foi possível calcular a estimativa.")}>Calcular estimativa</Button>}
              {estimate && <>
                <dl className="grid grid-cols-2 gap-3 rounded-lg border p-4 text-sm">
                  {[["Questões a enviar", count(estimate.questions)], ["Envios", count(estimate.requests)], ["Tokens (aprox.)", count(estimate.input_tokens + estimate.output_tokens)], ["Custo estimado", estimate.cost_usd === null ? "Preço não disponível" : estimate.cost_usd === 0 ? "Gratuito" : `US$ ${estimate.cost_usd.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`]].map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
                  <div className="col-span-2"><dt className="text-slate-500">Modelo</dt><dd className="break-all font-semibold">{estimate.model}</dd></div>
                </dl>
                {!estimate.configured && <Notice kind="error">O OpenRouter não está configurado neste ambiente.</Notice>}
                {estimate.configured && estimate.topics < 2 && <Notice kind="info">Cadastre ao menos dois assuntos antes de classificar.</Notice>}
                {!running && <Button disabled={busy || !estimate.configured || estimate.topics < 2 || !estimate.questions} onClick={() => void classifyAll()}><Sparkles className="h-4 w-4" /> Enviar e receber sugestões</Button>}
              </>}
              {running && <Button variant="outline" onClick={() => { stopRequested.current = true; setNotice("Parando após o envio atual…"); }}><Loader2 className="h-4 w-4 animate-spin" /> Parar</Button>}
            </Card>}

            <Card className="space-y-4 p-5">
              <h2 className="text-lg font-semibold">Sugestões para revisar</h2>
              {suggestions && <p className="text-sm text-slate-500">{count(suggestions.count)} aguardando revisão{suggestions.no_match > 0 && ` · ${count(suggestions.no_match)} sem assunto compatível`}</p>}
              {suggestions?.results.length ? <>
                <ul className="divide-y divide-slate-200 dark:divide-slate-800">{suggestions.results.map((row) => (
                  <li key={row.id} className="space-y-2 py-3">
                    <p className="line-clamp-3 text-sm"><span className="font-semibold">#{row.question}</span> {row.statement}</p>
                    <div className="flex flex-wrap gap-2">
                      <select aria-label={`Assunto da questão ${row.question}`} className={`${select} min-w-40 flex-1`} value={choices[row.id] ?? row.topic} disabled={!permissions?.can_review || busy} onChange={(event) => setChoices((value) => ({ ...value, [row.id]: Number(event.target.value) }))}>
                        {active.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
                      </select>
                      {permissions?.can_review && <Button size="sm" variant="ghost" disabled={busy} aria-label={`Recusar sugestão da questão ${row.question}`} onClick={() => void run(async () => { await topicsAdmin.review([], [row.id]); return "Sugestão recusada."; }, "Não foi possível recusar.")}>Recusar</Button>}
                    </div>
                  </li>
                ))}</ul>
                {permissions?.can_review && <Button disabled={busy || running} onClick={() => void run(async () => { const result = await topicsAdmin.review(suggestions.results.map((row) => ({ id: row.id, topic: choices[row.id] ?? row.topic })), []); return `${result.approved} ${result.approved === 1 ? "questão classificada" : "questões classificadas"}.${result.skipped ? ` ${result.skipped} não puderam ser alteradas.` : ""}`; }, "Não foi possível aprovar.")}>Aprovar {suggestions.results.length === 1 ? "a sugestão exibida" : `as ${suggestions.results.length} exibidas`}</Button>}
              </> : <EmptyState title="Nenhuma sugestão aguardando" />}
            </Card>
          </div>
        </div>}
      </>}
    </div>
  );
}
