"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { SupportText, supportTexts } from "@/lib/backoffice";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { QuestionContent } from "@/components/QuestionContent";
import { SupportTextDialog } from "./SupportTextDialog";

export function SupportTextSelect({value,onChange,statement,onSaved}:{statement?:string;onSaved?:()=>void;value:number|null;onChange:(value:number|null)=>void}) {
  const id=useId();
  const [editing,setEditing]=useState(false);
  const [notice,setNotice]=useState("");
  const [canEdit,setCanEdit]=useState(false);
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const [rows,setRows]=useState<SupportText[]>([]),[selected,setSelected]=useState<SupportText|null>(null);
  const [count,setCount]=useState(0),[loading,setLoading]=useState(false),[error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  useEffect(()=>{let active=true;const timer=setTimeout(()=>{setLoading(true);setError("");supportTexts.list({search,page:String(page),page_size:"10"}).then(data=>{if(active){setCanEdit(data.permissions.can_edit);setRows(data.results);setCount(data.count);}}).catch(()=>{if(active)setError("Não foi possível carregar os textos.");}).finally(()=>{if(active)setLoading(false);});},200);return()=>{active=false;clearTimeout(timer);};},[search,page,retry]);
  useEffect(()=>{let active=true;setSelected(null);setNotice("");if(value===null)return;supportTexts.get(value).then(text=>{if(active)setSelected(text);}).catch(()=>{if(active)setError("Não foi possível carregar o texto vinculado.");});return()=>{active=false;};},[value,retry]);
  return <fieldset className="min-w-0 space-y-3 rounded-lg border p-3"><legend className="px-1 text-sm font-semibold">Texto de apoio (opcional)</legend>
    <p className="text-xs text-slate-500">Reutilize o mesmo texto em várias questões. <Link href="/admin/textos-apoio" target="_blank" className="underline">Gerenciar textos de apoio</Link></p>
    <label htmlFor={id} className="block text-sm">Pesquisar texto</label><Input id={id} value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Título, conteúdo ou referência"/>
    <select aria-label="Texto de apoio vinculado" className="min-h-11 w-full min-w-0 rounded border bg-background p-2 text-sm" value={value??""} onChange={e=>onChange(e.target.value?Number(e.target.value):null)}><option value="">Sem texto de apoio</option>{selected&&!rows.some(row=>row.id===selected.id)&&<option value={selected.id}>#{selected.id} · {selected.title}</option>}{value!==null&&!selected&&!rows.some(row=>row.id===value)&&<option value={value}>Texto #{value}</option>}{rows.map(row=><option key={row.id} value={row.id}>#{row.id} · {row.title}</option>)}</select>
    {loading&&<p role="status" className="text-xs">Carregando textos...</p>}{error&&<p role="alert" className="text-sm text-red-600">{error} <Button type="button" variant="ghost" onClick={()=>setRetry(n=>n+1)}>Tentar novamente</Button></p>}
    <div className="flex flex-wrap items-center gap-2 text-xs"><Button type="button" variant="outline" size="sm" disabled={page===1||loading} onClick={()=>setPage(n=>n-1)}>Anteriores</Button><span>Página {page} · {count} textos</span><Button type="button" variant="outline" size="sm" disabled={page*10>=count||loading} onClick={()=>setPage(n=>n+1)}>Próximos</Button><Button type="button" variant="ghost" size="sm" onClick={()=>setRetry(n=>n+1)}>Atualizar lista</Button></div>
    {selected && selected.id===value && <div className="space-y-3 rounded-lg border bg-slate-50 p-3 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="break-words text-sm">#{selected.id} · {selected.title}</strong>
        {canEdit && <Button type="button" size="sm" onClick={()=>setEditing(true)}>Editar texto de apoio</Button>}
      </div>
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {/<img\b|\[\[image:/i.test(selected.content) && <p className="text-sm">Este apoio contém imagem. Abra o editor para extrair o texto ou aproveitar o enunciado.</p>}
      <div className="max-h-64 overflow-auto break-words text-sm leading-6"><QuestionContent text={selected.content}/></div>
      <p className="text-xs text-slate-500">{selected.question_count} questões vinculadas · {selected.reference}</p>
      {editing && <SupportTextDialog item={selected} statement={statement} onClose={()=>setEditing(false)} onSaved={updated=>{
        setEditing(false); setSelected(updated); setRows(rows=>rows.map(row=>row.id===updated.id?updated:row));
        setNotice("Texto salvo. O vínculo permanece o mesmo."); onSaved?.();
      }}/>}
    </div>}
  </fieldset>;
}
