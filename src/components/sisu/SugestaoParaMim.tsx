"use client";

import type { Sugestao, Sugestoes, GrupoDeSugestao } from "@/lib/sugestao-curso";
import { fmt } from "./comum";

/**
 * Aba "Sugestão para mim": cursos e campus que combinam com a nota do aluno, em três grupos.
 * Só desenho: quem calcula e filtra é `montarSugestoes` (src/lib/sugestao-curso.ts), a página só entrega os dados.
 * Sempre diz que é sugestão — a escolha é do aluno, com a coordenação e o edital.
 */
export interface SugestaoParaMimProps {
  sugestoes: Sugestoes;
  modo: "oficial" | "estimativa";
  /** Estados que têm curso na lista (ordem alfabética). */
  ufs: string[];
  /** "" = todos os estados. */
  uf: string;
  setUf: (uf: string) => void;
  /** No modo oficial, sem nenhuma nota oficial digitada: a aba explica o que fazer. */
  semNotaOficial: boolean;
}

const GRUPOS: { chave: GrupoDeSugestao; titulo: string; quando: string; cor: string }[] = [
  { chave: "segura", titulo: "Segura", quando: "Sua nota está com folga. Estes cursos devem ficar ao seu alcance.", cor: "bg-blue-600" },
  { chave: "no_limite", titulo: "No limite", quando: "Dá para entrar, mas com pouca folga. Vale como segunda opção.", cor: "bg-sky-600" },
  { chave: "vale_tentar", titulo: "Vale tentar", quando: "Sua nota ainda está um pouco abaixo do corte. Vale tentar se ela subir.", cor: "bg-orange-600" },
];

export function SugestaoParaMim({ sugestoes, modo, ufs, uf, setUf, semNotaOficial }: SugestaoParaMimProps) {
  const total = sugestoes.segura.length + sugestoes.no_limite.length + sugestoes.vale_tentar.length;
  const rotuloNota = modo === "oficial" ? "Sua nota" : "Sua nota (estimativa)";

  return (
    <div className="space-y-4">
      <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
        <b>É só uma sugestão, não uma decisão.</b> Escolhemos cursos que combinam com a sua nota e em campus diferentes.
        Confirme no edital e converse com a coordenação antes de escolher.
      </p>

      <div className="space-y-1">
        <label htmlFor="sugestao-uf" className="text-sm font-black text-slate-800">Onde você quer estudar?</label>
        <select
          id="sugestao-uf" value={uf} onChange={(e) => setUf(e.target.value)}
          className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800"
        >
          <option value="">Todos os estados</option>
          {ufs.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>

      {semNotaOficial ? (
        <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
          Você ainda não salvou a nota oficial. Salve a sua nota do ENEM acima, ou escolha a estimativa, para ver as sugestões.
        </p>
      ) : total === 0 ? (
        <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
          Nenhum curso combina com essa nota {uf ? `em ${uf}` : "agora"}. Tente outro estado ou a outra opção de nota.
        </p>
      ) : (
        GRUPOS.map((g) => {
          const itens = sugestoes[g.chave];
          if (itens.length === 0) return null;
          return (
            <section key={g.chave} aria-labelledby={`grupo-${g.chave}`} className="space-y-3">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${g.cor}`} aria-hidden />
                <h3 id={`grupo-${g.chave}`} className="text-base font-black italic text-slate-900">{g.titulo}</h3>
              </div>
              <p className="text-sm text-slate-600">{g.quando}</p>
              <ul className="space-y-3">
                {itens.map((s) => <CartaoDeSugestao key={s.linha.o.id} s={s} rotuloNota={rotuloNota} modo={modo} />)}
              </ul>
            </section>
          );
        })
      )}

      <p className="text-xs text-slate-500">
        Sugestão, não decisão. A nota de corte pode mudar até o fim da inscrição, e a estimativa é uma faixa, não uma nota.
      </p>
    </div>
  );
}

function CartaoDeSugestao({ s, rotuloNota, modo }: { s: Sugestao; rotuloNota: string; modo: "oficial" | "estimativa" }) {
  const { o, corte, melhor, estimada } = s.linha;
  const nota = modo === "oficial" ? melhor?.nota : estimada?.faixa.medio;
  const acima = s.margem >= 0;
  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-1">
      <p className="font-black leading-snug text-slate-900">{o.curso}</p>
      <p className="text-sm text-slate-600">{o.sigla ? `${o.sigla} · ` : ""}{o.instituicao} · {o.municipio}/{o.uf}</p>
      <p className="text-sm text-slate-700">
        {rotuloNota}: <b className="text-slate-900">{nota !== undefined ? fmt(nota) : "—"}</b>
        {" · "}Corte: <b className="text-slate-900">{corte ? fmt(corte.nota_corte) : "—"}</b>
      </p>
      <p className="text-xs font-bold text-slate-600">
        {fmt(Math.abs(s.margem))} pontos {acima ? "acima" : "abaixo"} do corte
      </p>
    </li>
  );
}
