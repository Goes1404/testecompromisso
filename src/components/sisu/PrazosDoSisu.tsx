import { CalendarDays } from "lucide-react";
import { PRAZOS_DO_SISU, estadoDoPrazo, rotuloDaData, textoDoPrazo, type EstadoDoPrazo } from "@/lib/sisu";

/** Só o prazo que está acontecendo ganha cor; os outros ficam em texto comum (passado ainda legível). */
const COR: Record<EstadoDoPrazo, string> = {
  agora: "text-orange-950",
  futuro: "text-slate-800",
  passou: "text-slate-500",
};

/** "18/01/2027" ou "19/01/2027 a 23/01": com o ano, para ninguém ler um prazo do ano errado. */
const periodo = (inicio: string, fim: string) =>
  inicio === fim ? rotuloDaData(inicio, 0) : `${rotuloDaData(inicio, Number(inicio.slice(0, 4)))} a ${rotuloDaData(fim, 0)}`;

/** Datas do cronograma já divulgado. `hoje` (AAAA-MM-DD, fuso de Brasília) vem de quem monta a tela. */
export function PrazosDoSisu({ hoje }: { hoje: string }) {
  return (
    <section aria-labelledby="titulo-prazos-sisu" className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
      <h2 id="titulo-prazos-sisu" className="flex items-center gap-2 text-xl md:text-2xl font-black italic text-slate-900">
        <CalendarDays className="h-6 w-6 shrink-0 text-orange-500" aria-hidden /> Datas do SISU
      </h2>
      <ul className="divide-y divide-slate-100">
        {PRAZOS_DO_SISU.map((p) => {
          const { estado } = estadoDoPrazo(p, hoje);
          return (
            <li key={p.id} className={`flex flex-col gap-0.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 ${COR[estado]}`}>
              <p className="font-bold leading-snug">{p.titulo}</p>
              <p className="shrink-0 text-sm">
                {periodo(p.inicio, p.fim)} · <span className={estado === "agora" ? "font-black text-orange-700" : "font-bold"}>{textoDoPrazo(p, hoje)}</span>
              </p>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-500">Confira sempre o edital oficial do SISU: as datas podem mudar.</p>
    </section>
  );
}
