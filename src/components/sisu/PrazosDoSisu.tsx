import { CalendarDays } from "lucide-react";
import { PRAZOS_DO_SISU, estadoDoPrazo, rotuloDaData, textoDoPrazo, type EstadoDoPrazo } from "@/lib/sisu";

const COR: Record<EstadoDoPrazo, string> = {
  agora: "bg-orange-100 text-orange-900",
  futuro: "bg-slate-100 text-slate-700",
  passou: "bg-slate-50 text-slate-400",
};

/** "18/01/2027" ou "19/01 a 23/01/2027": com o ano, para ninguém ler um prazo do ano errado. */
const periodo = (inicio: string, fim: string) =>
  inicio === fim ? rotuloDaData(inicio, 0) : `${rotuloDaData(inicio, Number(inicio.slice(0, 4)))} a ${rotuloDaData(fim, 0)}`;

/** Datas do cronograma já divulgado. `hoje` (AAAA-MM-DD, fuso de Brasília) vem de quem monta a tela. */
export function PrazosDoSisu({ hoje }: { hoje: string }) {
  return (
    <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-3">
      <h2 className="text-xl md:text-2xl font-black italic text-slate-900 flex items-center gap-2">
        <CalendarDays className="h-6 w-6 text-orange-500 shrink-0" /> Datas do SISU
      </h2>
      <ul className="space-y-2">
        {PRAZOS_DO_SISU.map((p) => {
          const { estado } = estadoDoPrazo(p, hoje);
          return (
            <li key={p.id} className={`rounded-2xl p-3 ${COR[estado]}`}>
              <p className="text-sm font-black leading-snug">{p.titulo}</p>
              <p className="text-sm">{periodo(p.inicio, p.fim)} · <b>{textoDoPrazo(p, hoje)}</b></p>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-500">Confira sempre o edital oficial do SISU: as datas podem mudar.</p>
    </section>
  );
}
