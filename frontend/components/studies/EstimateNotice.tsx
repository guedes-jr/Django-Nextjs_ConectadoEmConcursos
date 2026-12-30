import { Info } from "lucide-react";

/** Aparece sempre que houver nota: ninguém deve confundir a estimativa com a nota da banca. */
export function EstimateNotice() {
  return (
    <p className="flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <Info size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span><strong>A nota é uma estimativa feita por inteligência artificial.</strong> Ela pode errar, não segue o critério exato de nenhuma banca e não garante resultado na prova. Use para treinar e confira leis e dados citados.</span>
    </p>
  );
}
