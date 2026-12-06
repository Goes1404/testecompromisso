import Link from "next/link";
import { ArrowLeft, ChevronRight, Clapperboard, Search } from "lucide-react";
import { quandoE } from "@/lib/lives";
import { normalizarBusca } from "@/lib/carregar-tudo";
import { CARTAO, Rotulo } from "./pecas";

export interface Gravada {
  id: string;
  title: string | null;
  teacher_name?: string | null;
  start_time: string | null;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "dezembro de 2026" — o mês da aula, no fuso do aparelho. */
export function mesDaAula(inicio: string | null): string {
  const d = inicio ? new Date(inicio) : null;
  return d && !Number.isNaN(d.getTime()) ? `${MESES[d.getMonth()]} de ${d.getFullYear()}` : "Sem data";
}

/** Busca por título ou professor (sem acento), mais recente primeiro, agrupada por mês. */
export function agruparGravadas(aulas: Gravada[], busca: string): { mes: string; aulas: Gravada[] }[] {
  const termos = normalizarBusca(busca).split(/\s+/).filter(Boolean);
  const visiveis = aulas
    .filter((a) => {
      const texto = normalizarBusca(`${a.title ?? ""} ${a.teacher_name ?? ""}`);
      return termos.every((t) => texto.includes(t));
    })
    .sort((x, y) => (y.start_time ?? "").localeCompare(x.start_time ?? ""));
  const grupos: { mes: string; aulas: Gravada[] }[] = [];
  for (const a of visiveis) {
    const mes = mesDaAula(a.start_time);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.mes === mes) ultimo.aulas.push(a);
    else grupos.push({ mes, aulas: [a] });
  }
  return grupos;
}

/** Biblioteca de aulas gravadas (`/dashboard/live/gravadas`), só desenho. */
export function BibliotecaDeGravadas({ aulas, carregando, busca, onBusca }: {
  aulas: Gravada[];
  carregando: boolean;
  busca: string;
  onBusca: (v: string) => void;
}) {
  const grupos = agruparGravadas(aulas, busca);
  return (
    <div className="pb-28 space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className={`${CARTAO} p-5 rounded-[2rem] space-y-3`}>
        <Link href="/dashboard/live" className="inline-flex items-center gap-1 text-[11px] font-bold text-white/50 hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" /> Aulões
        </Link>
        <div>
          <h1 className="text-2xl font-black italic tracking-tighter text-white leading-none">Aulas gravadas</h1>
          <p className="text-white/60 text-xs font-semibold mt-1">Todas as aulas ao vivo, para assistir quando quiser.</p>
        </div>
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
          <input
            type="search"
            value={busca}
            onChange={(e) => onBusca(e.target.value)}
            placeholder="Buscar por aula ou professor"
            className="w-full h-11 pl-9 pr-3 rounded-xl bg-white/5 border border-white/10 text-sm font-semibold text-white placeholder:text-white/35 outline-none focus:border-orange-400/60"
          />
        </label>
      </div>

      {carregando ? (
        <div className="space-y-3" aria-busy="true" aria-label="Carregando aulas gravadas">
          <div className={`${CARTAO} h-20 animate-pulse`} />
          <div className={`${CARTAO} h-20 animate-pulse`} />
          <div className={`${CARTAO} h-20 animate-pulse`} />
        </div>
      ) : grupos.length === 0 ? (
        <div className={`${CARTAO} flex flex-col items-center gap-2 py-12 px-6 text-center`}>
          <div className="h-12 w-12 rounded-2xl bg-white/5 text-white/40 flex items-center justify-center mb-1">
            <Clapperboard className="h-6 w-6" />
          </div>
          <p className="text-sm font-black italic text-white">{busca.trim() ? "Nenhuma aula encontrada" : "Ainda não há aulas gravadas"}</p>
          <p className="text-xs font-medium text-white/45 max-w-xs leading-relaxed">
            {busca.trim() ? "Tente outra palavra do título ou o nome do professor." : "Quando uma aula ao vivo terminar, ela fica guardada aqui."}
          </p>
        </div>
      ) : (
        grupos.map((g) => (
          <section key={g.mes} className="space-y-2" aria-label={g.mes}>
            <Rotulo className="!text-muted-foreground px-1">{g.mes} · {g.aulas.length === 1 ? "1 aula" : `${g.aulas.length} aulas`}</Rotulo>
            {g.aulas.map((a) => (
              <Link
                key={a.id}
                href={`/dashboard/live/${a.id}`}
                className={`${CARTAO} flex items-center gap-3 p-3 transition-colors hover:border-white/20 active:scale-[0.99] touch-manipulation`}
              >
                <div className="h-12 w-12 shrink-0 rounded-xl bg-white/5 text-white/70 flex items-center justify-center">
                  <Clapperboard className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-black italic text-white leading-snug line-clamp-2">{a.title}</h2>
                  <p className="text-[11px] font-semibold text-white/50 leading-snug break-words">
                    {[a.teacher_name, quandoE(a.start_time)].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 text-white/30 shrink-0" />
              </Link>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
