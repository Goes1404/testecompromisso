import { X } from "lucide-react";
import { AREAS, ROTULO_DA_AREA, rotuloDaModalidade, tendenciaDoCorte, type PontoAnual } from "@/lib/sisu";
import { fmt, minimosDe, pesosDe, type LinhaDoCurso } from "./comum";

/**
 * Dois cursos lado a lado: pesos, nota mínima, corte, vagas, a sua situação e a tendência do corte.
 * Só dados que a plataforma tem — nada de salário ou "empregabilidade", que não vêm de fonte nenhuma nossa.
 */
export function ComparadorDeCursos({ linhas, modalidade, anuais, remover, limpar }: {
  linhas: LinhaDoCurso[];
  modalidade: string;
  /** Série de cortes finais por `${id}|${modalidade}`. */
  anuais: Record<string, PontoAnual[]>;
  remover: (ofertaId: string) => void;
  limpar: () => void;
}) {
  if (linhas.length === 0) return null;
  const [a, b] = linhas;

  const sua = (l: LinhaDoCurso) =>
    l.melhor ? <><b>{fmt(l.melhor.nota)}</b> <span className="text-xs text-slate-500">(ENEM {l.melhor.ano})</span></>
    : l.estimada ? <><b>{fmt(l.estimada.faixa.baixo)}</b> a <b>{fmt(l.estimada.faixa.alto)}</b> <span className="text-xs text-slate-500">(estimada)</span></>
    : <span className="text-slate-400">—</span>;
  const situacaoDe = (l: LinhaDoCurso) => (l.melhor && l.sit ? l.sit.texto : l.estimada ? l.estimada.sit.texto : "—");
  const tendencia = (l: LinhaDoCurso) => {
    const t = tendenciaDoCorte(anuais[`${l.o.id}|${modalidade}`] ?? []);
    return t ? t.texto : "Sem série de anos anteriores.";
  };
  const pesos = (l: LinhaDoCurso) => AREAS.map((x) => <span key={x} className="block">{ROTULO_DA_AREA[x].split(" ").pop()} <b>{pesosDe(l.o)[x]}</b></span>);
  const minimos = (l: LinhaDoCurso) => {
    const m = minimosDe(l.o);
    const lista = AREAS.filter((x) => m[x] !== null);
    return lista.length ? lista.map((x) => <span key={x} className="block">{ROTULO_DA_AREA[x].split(" ").pop()} <b>{fmt(m[x] as number)}</b></span>) : "Sem nota mínima";
  };

  const linha = (rotulo: string, f: (l: LinhaDoCurso) => React.ReactNode) => (
    <div key={rotulo} className="space-y-1">
      <p className="text-[11px] font-black uppercase tracking-widest text-slate-500">{rotulo}</p>
      <div className="grid grid-cols-2 gap-3 text-sm text-slate-800">
        <div className="min-w-0">{f(a)}</div>
        <div className="min-w-0">{b ? f(b) : <span className="text-slate-400">Escolha outro curso</span>}</div>
      </div>
    </div>
  );

  return (
    <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4" aria-label="Comparar cursos">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">Comparar cursos</h2>
        <button type="button" onClick={limpar} className="text-xs font-bold text-slate-500 hover:text-slate-900">Limpar</button>
      </div>
      {!b && <p className="text-sm text-slate-600">Escolha mais um curso, com o botão &quot;Comparar&quot; do cartão, para ver os dois lado a lado.</p>}
      <div className="grid grid-cols-2 gap-3">
        {[a, b].map((l, i) => l ? (
          <div key={l.o.id} className="relative min-w-0 rounded-2xl bg-slate-50 p-3 pr-6">
            <button type="button" onClick={() => remover(l.o.id)} aria-label={`Tirar ${l.o.curso} da comparação`} className="absolute right-1 top-1 rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
              <X className="h-4 w-4" />
            </button>
            <p lang="pt-BR" className="text-[13px] font-black leading-snug text-slate-900 break-words hyphens-auto">{l.o.curso}</p>
            <p className="text-xs text-slate-600">{l.o.sigla ?? l.o.instituicao}{l.o.municipio ? ` · ${l.o.municipio}` : ""}</p>
          </div>
        ) : <div key={`vazio${i}`} className="rounded-2xl border border-dashed border-slate-300 p-3 text-xs text-slate-400">Curso 2</div>)}
      </div>
      {b && (
        <div className="space-y-3">
          {linha("Pesos", pesos)}
          {linha("Nota mínima", minimos)}
          {linha(`Corte (${rotuloDaModalidade(modalidade)})`, (l) => (l.corte ? <><b>{fmt(l.corte.nota_corte)}</b>{l.corte.vagas !== null ? <span className="text-xs text-slate-500"> · {l.corte.vagas} vagas</span> : null}</> : <span className="text-slate-400">Sem corte</span>))}
          {linha("Sua nota", sua)}
          {linha("Situação", situacaoDe)}
          {linha("Tendência do corte", tendencia)}
        </div>
      )}
    </section>
  );
}
