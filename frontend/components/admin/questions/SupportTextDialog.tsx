"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { QuestionContent, sanitizeQuestionHtml } from "@/components/QuestionContent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supportTexts, type SupportText } from "@/lib/backoffice";
import { adminError } from "@/components/admin/useAdminListing";
import { QuestionHtmlEditor } from "./QuestionHtmlEditor";

type Props = {
  item?: SupportText;
  statement?: string;
  onClose: () => void;
  onSaved: (text: SupportText) => void;
};

function asHtml(text: string) {
  const el = document.createElement("div");
  el.textContent = text.trim();
  return el.innerHTML.replace(/\r?\n/g, "<br>");
}

export function SupportTextDialog({ item, statement, onClose, onSaved }: Props) {
  const original = item?.content ?? "";
  const [initial] = useState(() => {
    if (/<\/?[a-z][^>]*>/i.test(original)) return sanitizeQuestionHtml(original);
    return asHtml(original).replace(/\[\[image:([^\]]+)\]\]/g, (_, src) => {
      const image = document.createElement("img");
      image.src = src;
      return sanitizeQuestionHtml(image.outerHTML);
    });
  });
  const [content, setContent] = useState(initial);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [column, setColumn] = useState("all");
  const [imageIndex, setImageIndex] = useState(0);
  const [images] = useState(() => Array.from(new DOMParser().parseFromString(initial, "text/html").images, img => img.src));
  const passage = useRef<HTMLDivElement>(null);
  const [excerpt, setExcerpt] = useState("");
  const busy = reading || saving;
  useEffect(() => {
    function capture() {
      const selection = window.getSelection();
      if (selection?.rangeCount && passage.current?.contains(selection.getRangeAt(0).commonAncestorContainer)) {
        setExcerpt(selection.toString().trim());
      }
    }
    document.addEventListener("selectionchange", capture);
    return () => document.removeEventListener("selectionchange", capture);
  }, []);

  function replaceDraft(text: string) {
    if (!text.trim()) {
      setError("Nenhum texto reconhecido. Selecione outra área ou cole a transcrição.");
      return;
    }
    if (content && content !== initial && !window.confirm("Substituir o rascunho atual pelo trecho selecionado?")) return;
    setContent(asHtml(text));
    setError("");
    setHint("Revise a transcrição e retire questões ou alternativas antes de salvar. A imagem será substituída pelo texto.");
  }

  async function transcribe() {
    setReading(true);
    setError("");
    try {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = images[imageIndex];
      await image.decode();
      const { createWorker, OEM } = await import("tesseract.js");
      const worker = await createWorker("por", OEM.LSTM_ONLY, {
        workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false,
      });
      try {
        const width = Math.floor(image.naturalWidth / 2);
        const rectangle = { left: column === "right" ? width : 0, top: 0, width, height: image.naturalHeight };
        const result = await worker.recognize(image, column === "all" ? {} : { rectangle });
        replaceDraft(result.data.text);
      } finally {
        await worker.terminate();
      }
    } catch {
      setError("Não foi possível ler a imagem. Copie um trecho do enunciado ou digite a transcrição.");
    } finally {
      setReading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const values = {
      title: String(form.get("title")).trim(), reference: String(form.get("reference")).trim(),
      content: content === initial ? original : sanitizeQuestionHtml(content),
    };
    setSaving(true);
    setError("");
    try {
      onSaved(item ? await supportTexts.update({ ...item, ...values }) : await supportTexts.create(values));
    } catch (err) {
      setError(adminError(err, "Confira o título e o conteúdo do texto."));
      setSaving(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>{item ? "Editar texto de apoio #" + item.id : "Novo texto de apoio"}</DialogTitle>
        <DialogDescription>{item?.question_count ? "Salvar altera o conteúdo de todas as questões vinculadas (" + item.question_count + ")." : "Confira o conteúdo e a referência antes de salvar."}</DialogDescription>
      </DialogHeader>
      <form onSubmit={save} className="min-w-0 space-y-4">
        <label className="block text-sm font-medium">Título<Input name="title" required maxLength={200} defaultValue={item?.title}/></label>
        {statement && <details className="rounded-lg border p-3 text-sm" open={images.length > 0}>
          <summary className="cursor-pointer font-medium">Aproveitar trecho do enunciado</summary>
          <p className="my-2">Selecione apenas o trecho de apoio abaixo. O enunciado original será mantido.</p>
          <div ref={passage} className="max-h-52 select-text overflow-auto rounded bg-slate-100 p-3 dark:bg-slate-900">
            <QuestionContent text={statement}/>
          </div>
          <Button type="button" className="mt-2" variant="outline" disabled={busy || !excerpt} onClick={() => replaceDraft(excerpt)}>Usar trecho selecionado</Button>
        </details>}
        {images.length > 0 && <div className="space-y-2 rounded-lg border p-3 text-sm">
          <p>Extraia o texto da imagem ou cole a transcrição no editor. Confira a ordem das colunas.</p>
          <div className="flex flex-wrap items-center gap-2">
            {images.length > 1 && <select aria-label="Imagem" value={imageIndex} onChange={e => setImageIndex(Number(e.target.value))}>{images.map((_, i) => <option key={i} value={i}>Imagem {i+1}</option>)}</select>}
            <select aria-label="Área da imagem" className="rounded border bg-background p-2" value={column} onChange={e => setColumn(e.target.value)}>
              <option value="all">Página inteira</option><option value="left">Coluna esquerda</option><option value="right">Coluna direita</option>
            </select>
            <Button type="button" variant="outline" disabled={busy} onClick={transcribe}>{reading ? "Lendo imagem…" : "Extrair texto da imagem"}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => { setContent(initial); setHint(""); }}>Restaurar original</Button>
          </div>
          <details><summary className="cursor-pointer">Conferir página original</summary><QuestionContent text={original}/></details>
        </div>}
        {hint && <p role="status" className="text-sm text-amber-700">{hint}</p>}
        <fieldset disabled={busy}><legend className="mb-2 text-sm font-semibold">Conteúdo do texto</legend>
          <QuestionHtmlEditor value={content} onChange={setContent} placeholder="Digite ou cole o texto de apoio..."/>
        </fieldset>
        <label className="block text-sm font-medium">Referência / autoria (opcional)<Input name="reference" maxLength={600} defaultValue={item?.reference}/></label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button><Button disabled={busy} type="submit">{saving ? "Salvando…" : "Salvar texto"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;

}
