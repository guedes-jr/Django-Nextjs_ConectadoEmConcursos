import { type Brand, type CardData, brandNames, brandOf } from "@/lib/checkout";

const tones: Record<Brand | "none", string> = {
  none: "from-slate-700 to-slate-900", visa: "from-blue-600 to-indigo-900", mastercard: "from-zinc-700 to-orange-900",
  elo: "from-slate-800 to-cyan-900", amex: "from-teal-600 to-sky-900",
};
const face = "absolute inset-0 overflow-hidden rounded-2xl bg-gradient-to-br text-white shadow-xl [backface-visibility:hidden]";

/** Prévia decorativa: os mesmos dados estão nos campos, então ela fica fora do leitor de tela. */
export default function CreditCard3D({ card, flipped }: { card: CardData; flipped: boolean }) {
  const brand = brandOf(card.number);
  const tone = tones[brand ?? "none"];
  const groups = brand === "amex" ? [4, 6, 5] : [4, 4, 4, 4];
  const number = card.number.replace(/\D/g, "").padEnd(brand === "amex" ? 15 : 16, "•");
  const parts = groups.map((size, index) => { const start = groups.slice(0, index).reduce((sum, item) => sum + item, 0); return number.slice(start, start + size); });

  return <div aria-hidden="true" data-testid="cartao-3d" data-flipped={flipped} className="mx-auto w-full max-w-[21rem] select-none [perspective:1100px]">
    <div className={`relative aspect-[1.586] w-full transition-transform duration-700 ease-[cubic-bezier(.4,.1,.2,1)] [transform-style:preserve-3d] motion-reduce:transition-none ${flipped ? "[transform:rotateY(180deg)]" : "[transform:rotateY(0deg)]"}`}>
      <div className={`${face} ${tone} flex flex-col justify-between p-5`}>
        <span className="absolute -right-16 -top-20 size-56 rounded-full bg-white/10" />
        <span className="absolute -bottom-24 -left-10 size-52 rounded-full bg-white/5" />
        <div className="relative flex items-start justify-between">
          <span className="grid h-8 w-11 grid-cols-3 gap-px overflow-hidden rounded-md bg-amber-500 p-px">{Array.from({ length: 9 }, (_, index) => <span key={index} className="bg-amber-200" />)}</span>
          <span className="text-lg font-extrabold italic tracking-wide">{brand ? brandNames[brand] : ""}</span>
        </div>
        <p className="relative flex justify-between font-mono text-[clamp(1rem,5.2vw,1.3rem)] tracking-wider">{parts.map((part, index) => <span key={index}>{part}</span>)}</p>
        <div className="relative flex items-end justify-between gap-4 text-xs">
          <span className="min-w-0"><span className="block text-[10px] uppercase text-white/70">Nome</span><span className="block truncate text-sm font-semibold uppercase">{card.name || "Seu nome"}</span></span>
          <span className="shrink-0"><span className="block text-[10px] uppercase text-white/70">Validade</span><span className="block font-mono text-sm">{card.expiry || "MM/AA"}</span></span>
        </div>
      </div>
      <div className={`${face} ${tone} [transform:rotateY(180deg)]`}>
        <span className="mt-6 block h-11 bg-black/80" />
        <div className="p-5">
          <span className="block text-right text-[10px] uppercase text-white/70">Código de segurança</span>
          <span className="mt-1 flex h-9 items-center justify-end rounded bg-white px-3 font-mono tracking-widest text-slate-900">{card.cvv.replace(/\d/g, "•") || "•••"}</span>
          <span className="mt-4 block text-right text-lg font-extrabold italic">{brand ? brandNames[brand] : ""}</span>
        </div>
      </div>
    </div>
  </div>;
}
