"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { AREAS, ROTULO_DA_AREA, caminhosParaOCorte, situacao, type Faixa, type Notas, type Pesos } from "@/lib/sisu";

const fmt = (n: number) => n.toFixed(2).replace(".", ",");

const COR: Record<Faixa, string> = {
  folga: "bg-emerald-100 text-emerald-800", dentro: "bg-lime-100 text-lime-800", quase: "bg-amber-100 text-amber-800",
  longe: "bg-red-100 text-red-800", sem_corte: "bg-slate-100 text-slate-600",
};
const TITULO: Record<Faixa, string> = {
  folga: "Com folga", dentro: "Dentro, mas apertado", quase: "Quase lá", longe: "Longe do corte", sem_corte: "Sem corte ainda",
};

/**
 * "E se a minha nota fosse diferente?" — um controle deslizante em volta da nota do curso e,
 * para quem tem as notas oficiais, de onde tirar os pontos que faltam. Só desenho: o estado
 * aqui é só o do controle (aberto/valor).
 *
 * Para a nota ESTIMADA (só acertos) não há notas por área, então não se diz onde melhorar:
 * inventar "falta 40 em Matemática" sobre uma faixa seria falso rigor.
 */
export function SimuladorDeNota({ nota, corte, notas, pesos, bonusPct }: {
  /** Nota do curso: a oficial, ou o valor mais provável da estimativa. */
  nota: number;
  corte: number;
  /** Notas oficiais da edição que deu `nota` (para dizer em que área subir). Null quando a nota é estimada. */
  notas: Notas | null;
  pesos: Pesos;
  bonusPct: number;
}) {
  const [aberto, setAberto] = useState(false);
  const minimo = Math.max(0, Math.floor(Math.min(nota, corte) - 60));
  const maximo = Math.min(1000, Math.ceil(Math.max(nota, corte) + 60));
  const [valor, setValor] = useState(Math.round(nota));
  const v = Math.min(maximo, Math.max(minimo, valor));
  const sit = situacao(v, corte);
  const caminhos = notas && nota < corte ? caminhosParaOCorte(notas, pesos, bonusPct, corte) : null;

  return (
    <div>
      <button type="button" onClick={() => setAberto((a) => !a)} aria-expanded={aberto} className="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900">
        <ChevronDown className={`h-4 w-4 transition-transform ${aberto ? "rotate-180" : ""}`} /> E se minha nota fosse diferente?
      </button>
      {aberto && (
        <div className="mt-2 space-y-3 rounded-2xl bg-slate-50 p-3 text-sm">
          <label className="block text-slate-700">
            Se a sua nota neste curso fosse <b className="tabular-nums">{fmt(v)}</b>
            <input
              type="range" min={minimo} max={maximo} step={1} value={v} onChange={(e) => setValor(Number(e.target.value))}
              className="mt-2 block w-full accent-orange-500" aria-label="Nota do curso para simular"
            />
            <span className="mt-1 flex justify-between text-xs text-slate-500 tabular-nums"><span>{minimo}</span><span>corte {fmt(corte)}</span><span>{maximo}</span></span>
          </label>
          <p className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-black ${COR[sit.faixa]}`}>{TITULO[sit.faixa]}</span>
            <span className="text-slate-700">{sit.texto}.</span>
          </p>
          {caminhos && caminhos.falta > 0 && (
            <div className="space-y-1">
              <p className="text-slate-700">Faltam <b>{fmt(caminhos.falta)}</b> pontos na nota do curso para empatar o corte. Subindo só uma área:</p>
              {caminhos.caminhos.length ? (
                <ul className="space-y-0.5">
                  {caminhos.caminhos.slice(0, 3).map((c) => (
                    <li key={c.area} className="text-slate-700">
                      <b className="tabular-nums">+{fmt(c.pontos)}</b> em {ROTULO_DA_AREA[c.area]} <span className="text-xs text-slate-500">(peso {c.peso})</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-slate-600">Nenhuma área sozinha chega lá (passaria de 1000): seria preciso subir em mais de uma.</p>
              )}
              <p className="text-xs text-slate-500">
                {AREAS.filter((a) => pesos[a] === 0).length > 0 ? "Áreas de peso zero neste curso não contam. " : ""}Cada ponto vale mais onde o peso é maior.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
