"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { bancaOptions, examCountsAdmin, type BancaOption, type ExamCount, type ExamCountInput } from "@/lib/backoffice";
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
const EMPTY: ExamCountInput = { banca: "", title: "", role: "", year: "", source_url: "", disciplines: "" };

export default function ExamCountsAdminPage() {
  const [rows, setRows] = useState<ExamCount[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [bancas, setBancas] = useState<BancaOption[]>([]);
  const [form, setForm] = useState<ExamCountInput>(EMPTY);
  const [editing, setEditing] = useState<ExamCount | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    try { const data = await examCountsAdmin.list(); setRows(data.results); setCanManage(data.can_manage); }
    catch (reason) { setError(adminError(reason, "Não foi possível carregar as contagens.")); }
  }, []);
  useEffect(() => { void load(); bancaOptions().then(setBancas).catch(() => setError("Não foi possível carregar as bancas.")); }, [load]);

  const set = (field: keyof ExamCountInput) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const total = form.disciplines.split("\n").reduce((sum, line) => sum + Number(/(\d{1,3})\D*$/.exec(line)?.[1] ?? 0), 0);
  const close = () => { setEditing(null); setForm(EMPTY); };
  async function guard(action: () => Promise<void>, fallback: string) {
    setBusy(true); setError(null);
    try { await action(); await load(); } catch (reason) { setError(adminError(reason, fallback)); } finally { setBusy(false); }
  }
  const save = () => guard(async () => {
    if (editing) await examCountsAdmin.update(editing, form); else await examCountsAdmin.create(form);
    setNotice(editing ? "Contagem salva." : "Contagem salva como rascunho. Confira e publique na lista abaixo."); close();
  }, "Não foi possível salvar a contagem.");
  const edit = (item: ExamCount) => {
    setEditing(item); setError(null);
    setForm({ banca: String(item.banca), title: item.title, role: item.role, year: String(item.year), source_url: item.source_url, disciplines: item.disciplines });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Raio-X das bancas" description="Conte as questões de uma prova por disciplina, sem copiar os enunciados. As provas completas do banco de questões já entram sozinhas." />
      <FloatingNotice message={notice} onDismiss={() => setNotice(null)} />
      {error && <Notice kind="error">{error}</Notice>}
      {canManage && <Card className="p-5"><form ref={formRef} className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <h2 className="text-lg font-semibold">{editing ? `Editar: ${editing.title}` : "Nova contagem"}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="count-banca">Banca</Label><select id="count-banca" className={select} value={form.banca} required onChange={set("banca")}><option value="">Escolha uma banca</option>{bancas.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
          <div className="space-y-2"><Label htmlFor="count-title">Prova</Label><Input id="count-title" value={form.title} required maxLength={200} onChange={set("title")} placeholder="Prefeitura de Exemplo — Assistente Administrativo — 2025" /></div>
          <div className="space-y-2"><Label htmlFor="count-role">Cargo</Label><Input id="count-role" value={form.role} required maxLength={160} onChange={set("role")} placeholder="Assistente Administrativo" /></div>
          <div className="space-y-2"><Label htmlFor="count-year">Ano</Label><Input id="count-year" value={form.year} required inputMode="numeric" pattern="\d{4}" maxLength={4} title="Ano com quatro dígitos" onChange={set("year")} placeholder="2025" /></div>
        </div>
        <div className="space-y-2"><Label htmlFor="count-source">Link da prova no site oficial</Label><Input id="count-source" type="url" value={form.source_url} required maxLength={600} onChange={set("source_url")} placeholder="https://" /></div>
        <div className="space-y-2">
          <Label htmlFor="count-disciplines">Questões por disciplina</Label>
          <Textarea id="count-disciplines" rows={7} value={form.disciplines} required aria-describedby="count-help" onChange={set("disciplines")} placeholder={"Português: 20\nInformática: 10\nLegislação: 10"} />
          <p id="count-help" className="text-sm text-slate-500">Uma disciplina por linha, com o número de questões. Conte a prova inteira e deixe fora as anuladas. Total: <strong>{total}</strong>.</p>
        </div>
        <div className="flex flex-wrap gap-2"><Button disabled={busy}>{editing ? "Salvar alterações" : <><Plus className="h-4 w-4" /> Salvar rascunho</>}</Button>{editing && <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancelar</Button>}</div>
      </form></Card>}
      {!rows && !error && <LoadingState label="Carregando contagens..." />}
      {rows && !rows.length && <Card><EmptyState title="Nenhuma contagem cadastrada" description="Abra a prova no site da banca, conte as questões de cada disciplina e preencha o formulário." /></Card>}
      <div className="grid gap-4 lg:grid-cols-2">{rows?.map((item) => (
        <Card key={item.id} className="space-y-3 p-5" role="group" aria-label={item.title}>
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words font-semibold">{item.title}</h2><p className="break-words text-sm text-slate-500">{item.banca_name} · {item.role} · {item.year} · {item.total} questões</p></div><StatusBadge status={item.is_published ? "published" : "draft"} /></div>
          <p className="whitespace-pre-line break-words text-sm">{item.disciplines}</p>
          {item.same_exam && <Notice kind="info">Já existe uma prova dessa banca, ano e cargo no banco de questões: “{item.same_exam}”. Se for a mesma, não publique, para não contar em dobro.</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" asChild><a href={item.source_url} target="_blank" rel="noopener noreferrer">Abrir a prova</a></Button>
            {canManage && <>
              <Button size="sm" disabled={busy} onClick={() => void guard(async () => { await examCountsAdmin.update(item, { is_published: !item.is_published }); setNotice(item.is_published ? "Contagem retirada do Raio-X." : "Contagem publicada no Raio-X."); if (editing?.id === item.id) close(); }, "Não foi possível mudar a publicação.")}>{item.is_published ? "Despublicar" : "Publicar"}</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => edit(item)}>Editar</Button>
              {!item.is_published && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`Excluir a contagem “${item.title}”?`)) void guard(async () => { await examCountsAdmin.remove(item.id); setNotice("Contagem excluída."); if (editing?.id === item.id) close(); }, "Não foi possível excluir."); }}>Excluir</Button>}
            </>}
          </div>
        </Card>
      ))}</div>
    </div>
  );
}
