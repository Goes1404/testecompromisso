import { TrendingDown, TrendingUp, Minus } from "lucide-react";
import { tendenciaDoCorte, type PontoAnual } from "@/lib/sisu";

const fmt = (n: number) => n.toFixed(2).replace(".", ",");

const SELO = {
  subindo: { rotulo: "Corte subindo", classe: "bg-orange-100 text-orange-900", Icone: TrendingUp },
  caindo: { rotulo: "Corte caindo", classe: "bg-emerald-100 text-emerald-900", Icone: TrendingDown },
  estavel: { rotulo: "Corte estável", classe: "bg-slate-200 text-slate-800", Icone: Minus },
} as const;

/**
 * O corte final de cada edição da MESMA modalidade, em barras. Só recebe props (a página busca o dado).
 * A escala das barras começa um pouco abaixo do menor corte, para a diferença entre os anos aparecer:
 * com a base em zero, 629 e 642 seriam barras quase iguais.
 */
export function TendenciaDeAnos({ serie, modalidade }: { serie: PontoAnual[]; modalidade: string }) {
  const t = tendenciaDoCorte(serie);
  if (!t) {
    return <p className="text-slate-500">Ainda não há cortes de edições anteriores para {modalidade}.</p>;
  }
  const notas = t.pontos.map((p) => p.nota);
  const menor = Math.min(...notas), maior = Math.max(...notas);
  const piso = Math.max(0, menor - Math.max(20, (maior - menor) * 0.6));
  const largura = (n: number) => `${Math.max(8, Math.round(((n - piso) / Math.max(1, maior - piso)) * 100))}%`;
  const selo = SELO[t.direcao];
  const resumo = t.pontos.map((p) => `${p.ano}: ${fmt(p.nota)}`).join("; ");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-black ${selo.classe}`}>
          <selo.Icone className="h-3.5 w-3.5" aria-hidden /> {selo.rotulo}
        </span>
        <span className="text-xs text-slate-500">{modalidade}</span>
      </div>
      <ul className="space-y-1.5" role="img" aria-label={`Corte final de cada edição. ${resumo}`}>
        {t.pontos.map((p) => (
          <li key={p.ano} className="flex items-center gap-2">
            <span className="w-10 shrink-0 text-xs text-slate-500 tabular-nums">{p.ano}</span>
            <span className="h-3 rounded-full bg-orange-400/80" style={{ width: largura(p.nota) }} />
            <b className="shrink-0 text-xs tabular-nums text-slate-900">{fmt(p.nota)}</b>
          </li>
        ))}
      </ul>
      <p className="text-slate-700">{t.texto}</p>
      {t.pontos.length < 3 && <p className="text-xs text-slate-500">Poucas edições para comparar: a tendência pode não se repetir.</p>}
      <p className="text-xs text-slate-500">As barras não começam do zero, para mostrar a diferença entre os anos.</p>
    </div>
  );
}
