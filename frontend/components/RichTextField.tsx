"use client";

import { useEffect, useImperativeHandle, useRef, type ClipboardEvent, type Ref } from "react";
import { Bold, Italic, RemoveFormatting, Strikethrough, Subscript, Superscript, Underline } from "lucide-react";
import { fromEditorHtml, sanitizeQuestionHtml, TEXT_COLORS, toEditorHtml } from "@/lib/richText";

type Props = {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  invalid?: boolean;
  describedBy?: string;
  editorRef?: Ref<HTMLDivElement | null>;
  /** Receives pasted text with two or more lines; return true when handled. */
  onPasteLines?: (lines: string[]) => boolean;
};

const tools = [
  [Bold, "bold", "Negrito"],
  [Italic, "italic", "Itálico"],
  [Underline, "underline", "Sublinhado"],
  [Strikethrough, "strikeThrough", "Tachado"],
  [Subscript, "subscript", "Subscrito"],
  [Superscript, "superscript", "Sobrescrito"],
] as const;
const buttonClass = "inline-flex h-8 w-8 items-center justify-center rounded text-slate-600 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-300 dark:hover:bg-slate-700";

/** Text field with simple formatting (bold, underline, colors…). */
export function RichTextField({ value, onChange, label, placeholder, className = "min-h-20", invalid, describedBy, editorRef, onPasteLines }: Props) {
  const editor = useRef<HTMLDivElement | null>(null);
  const selection = useRef<Range | null>(null);
  const emitted = useRef<string | null>(null);

  useImperativeHandle<HTMLDivElement | null, HTMLDivElement | null>(editorRef, () => editor.current, []);

  useEffect(() => {
    // Rewriting the HTML while typing would move the cursor.
    if (!editor.current || emitted.current === value) return;
    emitted.current = value;
    selection.current = null;
    editor.current.innerHTML = toEditorHtml(value);
  }, [value]);

  const remember = () => {
    const current = window.getSelection();
    if (current?.rangeCount && editor.current?.contains(current.anchorNode)) selection.current = current.getRangeAt(0).cloneRange();
  };
  const emit = () => {
    remember();
    const next = fromEditorHtml(editor.current?.innerHTML ?? "");
    // Also brings back the placeholder, which needs a truly empty field.
    if (!next && editor.current?.innerHTML) editor.current.innerHTML = "";
    emitted.current = next;
    onChange(next);
  };
  const run = (name: string, argument?: string) => {
    // The visible selection wins: a drag may have ended outside the field.
    remember();
    editor.current?.focus();
    if (selection.current) {
      const current = window.getSelection();
      current?.removeAllRanges();
      current?.addRange(selection.current);
    }
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(name, false, argument);
    emit();
  };
  const paste = (event: ClipboardEvent) => {
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length > 1 && onPasteLines?.(lines)) return;
    const html = event.clipboardData.getData("text/html").replace(/\s*\n\s*/g, " ");
    if (html) document.execCommand("insertHTML", false, sanitizeQuestionHtml(html, true));
    else if (text) document.execCommand("insertText", false, text);
  };

  return (
    <div className={`min-w-0 overflow-hidden rounded-lg border bg-white focus-within:ring-2 focus-within:ring-blue-500 dark:bg-slate-950 ${invalid ? "border-rose-500" : "border-slate-300 dark:border-slate-700"}`}>
      <div role="toolbar" aria-label={`Formatação: ${label}`} onMouseDown={(event) => event.preventDefault()} className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50 px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900">
        {tools.map(([Icon, command, name]) => <button key={command} type="button" title={name} aria-label={name} className={buttonClass} onClick={() => run(command)}><Icon size={15} /></button>)}
        <span aria-hidden className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />
        {TEXT_COLORS.map((color) => <button key={color.value} type="button" title={`Cor: ${color.name}`} aria-label={`Cor: ${color.name}`} className={buttonClass} onClick={() => run("foreColor", color.value)}><span className="h-4 w-4 rounded-full" style={{ backgroundColor: color.value }} /></button>)}
        <button type="button" title="Cor padrão" aria-label="Cor padrão" className={buttonClass} onClick={() => run("foreColor", "#000000")}><span className="h-4 w-4 rounded-full border-2 border-slate-400" /></button>
        <span aria-hidden className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />
        <button type="button" title="Limpar formatação" aria-label="Limpar formatação" className={buttonClass} onClick={() => run("removeFormat")}><RemoveFormatting size={15} /></button>
      </div>
      <div
        ref={editor}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-placeholder={placeholder}
        onInput={emit}
        onPaste={paste}
        onKeyUp={remember}
        onMouseUp={remember}
        onBlur={remember}
        className={`question-rich-content whitespace-pre-wrap break-words px-3 py-2 text-sm leading-6 text-slate-800 outline-none empty:before:text-slate-400 empty:before:content-[attr(data-placeholder)] dark:text-slate-100 ${className}`}
      />
    </div>
  );
}
