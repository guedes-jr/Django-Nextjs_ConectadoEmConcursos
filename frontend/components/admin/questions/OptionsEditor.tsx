"use client";

import { TRUE_FALSE } from "@/lib/options";
import { Plus, Trash2 } from "lucide-react";
import { RichTextField } from "@/components/RichTextField";
import { Button } from "@/components/ui/button";
import { isBlank } from "@/lib/richText";

const MAX_OPTIONS = 10;
const letter = (index: number) => String.fromCharCode(65 + index);

/** Rows to edit: an unsaved question starts with A to E. */
export const editableOptions = (options: string[]) => (options.length ? options : Array<string>(5).fill(""));

/** Drops empty rows and moves the answer along. The answer is -1 if its row is empty. */
export function filledOptions(options: string[], answer: number) {
  const kept = options.map((option, index) => ({ option: option.trim(), index })).filter(({ option }) => !isBlank(option));
  return { options: kept.map(({ option }) => option), answer: kept.findIndex(({ index }) => index === answer) };
}

type Props = { name: string; options: string[]; answer: number; disabled?: boolean; onChange: (options: string[], answer: number) => void };

export function OptionsEditor({ name, options, answer, disabled, onChange }: Props) {
  const remove = (index: number) => onChange(options.filter((_, i) => i !== index), answer === index ? 0 : answer > index ? answer - 1 : answer);
  // Pasting a list fills this row and the empty ones after it.
  const spread = (index: number, lines: string[]) => {
    if (!options.slice(index).every(isBlank) || index + lines.length > MAX_OPTIONS) return false;
    const next = [...options.slice(0, index), ...lines];
    while (next.length < options.length) next.push("");
    onChange(next, answer);
    return true;
  };
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">Alternativas e gabarito</legend>
      <p className="text-xs text-slate-500 dark:text-slate-400">Marque a letra correta. Selecione um trecho para formatar. Ao colar várias linhas em um campo vazio, cada linha vira uma alternativa.</p>
      {options.map((option, index) => (
        <div key={index} className={`flex items-start gap-2 rounded-lg border p-2 ${answer === index ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40" : "border-slate-200 dark:border-slate-700"}`}>
          <label className="flex cursor-pointer items-center gap-1.5 pt-2 text-sm font-semibold">
            <input type="radio" name={name} disabled={disabled} checked={answer === index} onChange={() => onChange(options, index)} aria-label={`Alternativa ${letter(index)} correta`} className="accent-emerald-600" />
            <span className="w-3">{letter(index)}</span>
          </label>
          <div className="min-w-0 flex-1">
            <RichTextField label={`Alternativa ${letter(index)}`} value={option} className="min-h-10" onChange={(value) => onChange(options.map((item, i) => (i === index ? value : item)), answer)} onPasteLines={(lines) => spread(index, lines)} />
          </div>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" disabled={disabled || options.length <= 2} title={`Remover alternativa ${letter(index)}`} aria-label={`Remover alternativa ${letter(index)}`} onClick={() => remove(index)}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      {options.every(isBlank) && <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onChange([...TRUE_FALSE], 0)}>Usar Certo ou Errado</Button>}
      <Button type="button" size="sm" variant="outline" disabled={disabled || options.length >= MAX_OPTIONS} onClick={() => onChange([...options, ""], answer)}><Plus className="h-4 w-4" />Adicionar alternativa</Button>
    </fieldset>
  );
}
