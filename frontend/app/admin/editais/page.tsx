"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { editorial, syllabiAdmin, topicsAdmin, type AdminSyllabus, type SyllabusRow } from "@/lib/backoffice";
import { adminError } from "@/components/admin/useAdminListing";
import { PageHeader } from "@/components/admin/PageHeader";
import { Notice, LoadingState, EmptyState } from "@/components/admin/Notice";
import { FloatingNotice } from "@/components/admin/FloatingNotice";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const select = "h-10 w-full rounded-md border bg-background px-3 text-sm";
type Topic = { id: number; discipline: string; name: string };
type Row = SyllabusRow & { key: number };
let nextKey = 1;
const withKeys = (rows: SyllabusRow[]): Row[] => rows.map((row) => ({ ...row, key: nextKey++ }));

function Editor({ syllabus, canManage, onClose, onSaved }: { syllabus: AdminSyllabus; canManage: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const [saved, setSaved] = useState(syllabus);
  const [rows, setRows] = useState<Row[]>(() => withKeys(syllabus.items ?? []));
  const [topics, setTopics] = useState<Topic[]>([]);
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { topicsAdmin.options().then(setTopics).catch(() => setError("Não foi possível carregar a lista de assuntos.")); }, []);

  const byId = useMemo(() => new Map(topics.map((topic) => [topic.id, topic])), [topics]);
  const groups = useMemo(() => {
    const result = new Map<string, Topic[]>();
    topics.forEach((topic) => result.set(topic.discipline, [...(result.get(topic.discipline) ?? []), topic]));
    return [...result];
  }, [topics]);
  const change = (key: number, data: Partial<SyllabusRow>) => { setRows((current) => current.map((row) => row.key === key ? { ...row, ...data } : row)); setDirty(true); };
  const linked = rows.filter((row) => row.topics.length).length;
  const incomplete = rows.some((row) => !row.discipline.trim() || !row.name.trim());

  async function guard(action: () => Promise<void>, fallback: string) {
    setBusy(true); setError(null);
    try { await action(); } catch (reason) { setError(adminError(reason, fallback)); } finally { setBusy(false); }
  }
  const parse = () => guard(async () => {
    const found = await syllabiAdmin.parse(text);
    if (!found.length) { setError("Não encontrei assuntos nesse texto."); return; }
    setRows((current) => [...current, ...withKeys(found)]); setText(""); setDirty(true);
  }, "Não foi possível separar o texto.");
  const save = (publish?: boolean) => guard(async () => {
    const items = rows.map(({ id, discipline, name, topics: ids }) => ({ id, discipline, name, topics: ids }));
    const result = await syllabiAdmin.update(saved.id, { updated_at: saved.updated_at, items, ...(publish === undefined ? {} : { is_published: publish }) });
    setSaved(result); setRows(withKeys(result.items ?? [])); setDirty(false);
    onSaved(publish === undefined ? "Edital salvo." : publish ? "Edital publicado para os alunos." : "Edital despublicado.");
  }, "Não foi possível salvar o edital.");

  return (
    <div className="space-y-6">
      <PageHeader title={saved.role} description={saved.concurso_title} actions={<Button variant="outline" onClick={() => { if (!dirty || window.confirm("Descartar as alterações não salvas?")) onClose(); }}>Voltar para a lista</Button>} />
      {error && <Notice kind="error">{error}</Notice>}
      {canManage && <Card className="space-y-3 p-5">
        <Label htmlFor="syllabus-text">Colar o conteúdo programático</Label>
        <p className="text-sm text-slate-500">Copie do edital só a parte deste cargo. O sistema separa em disciplinas e assuntos para você revisar; nada é publicado agora.</p>
        <Textarea id="syllabus-text" rows={6} value={text} onChange={(event) => setText(event.target.value)} placeholder="LÍNGUA PORTUGUESA: 1 Compreensão de textos. 2 Ortografia oficial. 3 Crase." />
        <Button variant="outline" disabled={busy || !text.trim()} onClick={() => void parse()}>Separar em assuntos</Button>
      </Card>}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold">Assuntos do edital</h2><p className="text-sm text-slate-500">{rows.length} assuntos · {linked} ligados ao banco de questões</p></div>
          <StatusBadge status={saved.is_published ? "published" : "draft"} />
        </div>
        {rows.length > linked && <Notice kind="info">Assuntos sem ligação aparecem para o aluno, mas sem questões nem acerto.</Notice>}
        {!rows.length && <EmptyState title="Nenhum assunto ainda" description="Cole o conteúdo programático acima ou adicione linha por linha." />}
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">{rows.map((row, index) => (
          <li key={row.key} className="grid gap-2 py-3 lg:grid-cols-[14rem_minmax(0,1fr)_18rem_auto]">
            <Input aria-label={`Disciplina do item ${index + 1}`} value={row.discipline} maxLength={100} disabled={!canManage} aria-invalid={!row.discipline.trim()} placeholder="Disciplina" onChange={(event) => change(row.key, { discipline: event.target.value })} />
            <Input aria-label={`Assunto do item ${index + 1}`} value={row.name} maxLength={300} disabled={!canManage} aria-invalid={!row.name.trim()} placeholder="Assunto como está no edital" onChange={(event) => change(row.key, { name: event.target.value })} />
            <div className="space-y-1">
              <select aria-label={`Ligar o item ${index + 1} a um assunto`} className={select} value="" disabled={!canManage} onChange={(event) => { const id = Number(event.target.value); if (id && !row.topics.includes(id)) change(row.key, { topics: [...row.topics, id] }); }}>
                <option value="">{row.topics.length ? "Ligar a outro assunto" : "Ligar a um assunto"}</option>
                {groups.map(([discipline, options]) => <optgroup key={discipline} label={discipline}>{options.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}</optgroup>)}
              </select>
              {row.topics.length > 0 && <div className="flex flex-wrap gap-1">{row.topics.map((id) => <button key={id} type="button" disabled={!canManage} aria-label={`Remover ligação com ${byId.get(id)?.name ?? "assunto"}`} onClick={() => change(row.key, { topics: row.topics.filter((value) => value !== id) })} className="rounded-full bg-indigo-100 px-2.5 py-1 text-xs !text-indigo-900 dark:bg-indigo-950 dark:!text-indigo-100">{byId.get(id)?.name ?? "Assunto desativado"} ×</button>)}</div>}
            </div>
            {canManage && <Button size="icon" variant="ghost" aria-label={`Remover o item ${index + 1}`} onClick={() => { setRows((current) => current.filter((item) => item.key !== row.key)); setDirty(true); }}><Trash2 className="h-4 w-4" /></Button>}
          </li>
        ))}</ul>
        {canManage && <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button variant="outline" disabled={busy} onClick={() => { setRows((current) => [...current, ...withKeys([{ id: null, discipline: current.at(-1)?.discipline ?? "", name: "", topics: [] }])]); setDirty(true); }}><Plus className="h-4 w-4" /> Adicionar assunto</Button>
          <Button disabled={busy || !dirty || incomplete} onClick={() => void save()}>Salvar</Button>
          <Button variant="outline" disabled={busy || incomplete || (!saved.is_published && !rows.length)} onClick={() => void save(!saved.is_published)}>{saved.is_published ? "Despublicar" : "Salvar e publicar"}</Button>
        </div>}
        {incomplete && <p className="text-sm text-rose-600">Preencha a disciplina e o assunto de todas as linhas para salvar.</p>}
      </Card>
    </div>
  );
}

export default function SyllabiAdminPage() {
  const [rows, setRows] = useState<AdminSyllabus[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [search, setSearch] = useState("");
  const [concursos, setConcursos] = useState<{ id: number; title: string }[]>([]);
  const [concurso, setConcurso] = useState("");
  const [role, setRole] = useState("");
  const [open, setOpen] = useState<AdminSyllabus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (term: string) => {
    try { const data = await syllabiAdmin.list(term); setRows(data.results); setCanManage(data.can_manage); setError(null); }
    catch (reason) { setError(adminError(reason, "Não foi possível carregar os editais.")); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(search), search ? 300 : 0); return () => window.clearTimeout(timer); }, [search, load]);
  useEffect(() => { editorial.concursoOptions().then((data) => setConcursos(data.results)).catch(() => setConcursos([])); }, []);

  async function guard(action: () => Promise<void>, fallback: string) {
    setBusy(true); setError(null);
    try { await action(); } catch (reason) { setError(adminError(reason, fallback)); } finally { setBusy(false); }
  }

  if (open) return <><FloatingNotice message={notice} onDismiss={() => setNotice(null)} /><Editor key={open.id} syllabus={open} canManage={canManage} onSaved={setNotice} onClose={() => { setOpen(null); void load(search); }} /></>;
  return (
    <div className="space-y-6">
      <PageHeader title="Editais" description="Organize o conteúdo programático por cargo para o aluno acompanhar assunto por assunto." />
      <FloatingNotice message={notice} onDismiss={() => setNotice(null)} />
      {error && <Notice kind="error">{error}</Notice>}
      {canManage && <Card className="p-5"><form className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={(event) => { event.preventDefault(); void guard(async () => { const item = await syllabiAdmin.create(Number(concurso), role); setRole(""); setConcurso(""); setOpen(item); }, "Não foi possível criar o edital."); }}>
        <div className="space-y-2"><Label htmlFor="syllabus-concurso">Concurso</Label><select id="syllabus-concurso" className={select} value={concurso} required onChange={(event) => setConcurso(event.target.value)}><option value="">Escolha um concurso</option>{concursos.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></div>
        <div className="space-y-2"><Label htmlFor="syllabus-role">Cargo</Label><Input id="syllabus-role" value={role} required maxLength={160} onChange={(event) => setRole(event.target.value)} placeholder="Técnico Judiciário" /></div>
        <Button disabled={busy}><Plus className="h-4 w-4" /> Novo edital</Button>
      </form></Card>}
      <div className="space-y-2"><Label htmlFor="syllabus-search">Buscar editais</Label><Input id="syllabus-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Concurso ou cargo" /></div>
      {!rows && !error && <LoadingState label="Carregando editais..." />}
      {rows && !rows.length && <Card><EmptyState title={search ? "Nenhum edital corresponde à busca" : "Nenhum edital cadastrado"} description={search ? undefined : "Crie o primeiro escolhendo o concurso e o cargo."} /></Card>}
      <div className="grid gap-4 lg:grid-cols-2">{rows?.map((item) => (
        <Card key={item.id} className="space-y-3 p-5">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words font-semibold">{item.role}</h2><p className="break-words text-sm text-slate-500">{item.concurso_title}</p></div><StatusBadge status={item.is_published ? "published" : "draft"} /></div>
          <p className="text-sm text-slate-500">{item.items_count} assuntos · {item.linked_count} com ligação · {item.students} {item.students === 1 ? "aluno" : "alunos"}</p>
          <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy} aria-label={`Abrir edital ${item.role}`} onClick={() => void guard(async () => setOpen(await syllabiAdmin.get(item.id)), "Não foi possível abrir o edital.")}>{canManage ? "Editar" : "Ver"}</Button>
            {canManage && !item.students && !item.is_published && <Button size="sm" variant="ghost" disabled={busy} aria-label={`Excluir edital ${item.role}`} onClick={() => { if (window.confirm(`Excluir o edital de ${item.role}?`)) void guard(async () => { await syllabiAdmin.remove(item.id); setNotice("Edital excluído."); await load(search); }, "Não foi possível excluir."); }}>Excluir</Button>}</div>
        </Card>
      ))}</div>
    </div>
  );
}
