import { CircleCheck, CircleDashed, CircleDot, CircleHelp, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Faixa } from "@/lib/sisu";

/**
 * Único lugar onde uma faixa ganha cor, ícone e texto. Cor sozinha não basta (daltonismo e
 * telas ruins), então todo selo tem ícone e palavra. As cores são azul, laranja, violeta e
 * cinza-escuro, sem par verde-vermelho, e todas passam de 4,5:1 no texto.
 */
export type FaixaOuDepende = Faixa | "depende";

const ESTILO: Record<FaixaOuDepende, { classe: string; Icone: LucideIcon }> = {
  folga: { classe: "bg-blue-700 text-white", Icone: CircleCheck },
  dentro: { classe: "bg-sky-200 text-sky-950", Icone: CircleDot },
  depende: { classe: "bg-violet-200 text-violet-950", Icone: CircleHelp },
  quase: { classe: "bg-orange-200 text-orange-950", Icone: TriangleAlert },
  longe: { classe: "bg-slate-800 text-white", Icone: CircleX },
  sem_corte: { classe: "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300", Icone: CircleDashed },
};

export function SeloDaFaixa({ faixa, titulo }: { faixa: FaixaOuDepende; titulo: string }) {
  const { classe, Icone } = ESTILO[faixa];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black ${classe}`}>
      <Icone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {titulo}
    </span>
  );
}
