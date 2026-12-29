"use client";

/**
 * Protótipo do mapa das universidades, só fora de produção: `/dev/sisu-mapa`.
 *
 * Dados de exemplo: as cinco ofertas de SP da prévia `/dev/sisu-preview` (cursos, pesos e cortes
 * do SISU 2026, de verdade) e uma nota de exemplo inventada. Serve para testar o desenho e o
 * filtro por curso antes de depender da importação nacional.
 */

import { notFound } from "next/navigation";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { melhorEdicao, situacao, type Notas } from "@/lib/sisu";
import { minimosDe, pesosDe, type Oferta } from "@/components/sisu/comum";
import { SeloDaFaixa, type FaixaOuDepende } from "@/components/sisu/SeloDaFaixa";
import type { AlfinetesDaCidade } from "@/components/sisu/MapaDeUniversidades";

const MapaDeUniversidades = dynamic(
  () => import("@/components/sisu/MapaDeUniversidades").then((m) => m.MapaDeUniversidades),
  { ssr: false, loading: () => <div className="h-[420px] rounded-[2rem] bg-slate-100" aria-hidden="true" /> },
);

const base = { bonus_pct: 0, min_ling: null, min_ch: null, min_cn: null, min_mat: null, min_red: null };
const OFERTAS: Oferta[] = [
  { ...base, id: "o1", codigo: "ms-3288", instituicao: "Fundação Universidade Federal do ABC", sigla: "UFABC", uf: "SP", municipio: "Santo André", curso: "Interdisciplinar em Ciência e Tecnologia", grau: "Bacharelado", turno: "Integral", peso_ling: 1, peso_ch: 1, peso_cn: 1, peso_mat: 1, peso_red: 1, min_ling: 450, min_ch: 450, min_cn: 450, min_mat: 450, min_red: 500 },
  { ...base, id: "o2", codigo: "ms-183", instituicao: "Universidade Federal de São Carlos", sigla: "UFSCAR", uf: "SP", municipio: "São Carlos", curso: "Ciência da Computação", grau: "Bacharelado", turno: "Integral", peso_ling: 2, peso_ch: 1, peso_cn: 1, peso_mat: 2, peso_red: 2 },
  { ...base, id: "o3", codigo: "ms-184", instituicao: "Universidade Federal de São Carlos", sigla: "UFSCAR", uf: "SP", municipio: "São Carlos", curso: "Engenharia Civil", grau: "Bacharelado", turno: "Integral", peso_ling: 2, peso_ch: 1, peso_cn: 2, peso_mat: 2, peso_red: 2 },
  { ...base, id: "o4", codigo: "ms-1310", instituicao: "Universidade Federal de São Paulo", sigla: "UNIFESP", uf: "SP", municipio: "São Paulo", curso: "Biomedicina", grau: "Bacharelado", turno: "Integral", peso_ling: 1, peso_ch: 1, peso_cn: 3, peso_mat: 3, peso_red: 2 },
  { ...base, id: "o5", codigo: "ms-2308", instituicao: "Instituto Federal de Educação, Ciência e Tecnologia de São Paulo", sigla: "IFSP", uf: "SP", municipio: "São Paulo", curso: "Física", grau: "Licenciatura", turno: "Noturno", peso_ling: 1, peso_ch: 1, peso_cn: 1, peso_mat: 1, peso_red: 1 },
];

// Corte final de 2026 (modalidade ampla concorrência), como na prévia.
const CORTE_2026: Record<string, number> = { o1: 719.22, o2: 799.05, o3: 768.11, o4: 807.14, o5: 686.8 };
// Coordenadas: centro do município, calculado da malha do IBGE.
const COORDENADAS: Record<string, [number, number]> = {
  "Santo André": [-23.7229, -46.4492],
  "São Carlos": [-21.9199, -47.8663],
  "São Paulo": [-23.6469, -46.65],
};
// Nota de exemplo (inventada), a mesma da prévia.
const NOTAS: Notas = { ling: 640, ch: 700, cn: 620, mat: 760, red: 880 };

// Da melhor para a pior: a cidade mostra a melhor faixa entre os seus cursos.
const ORDEM: FaixaOuDepende[] = ["folga", "dentro", "depende", "quase", "longe", "sem_corte"];
const melhorFaixa = (a: FaixaOuDepende, b: FaixaOuDepende): FaixaOuDepende => (ORDEM.indexOf(a) <= ORDEM.indexOf(b) ? a : b);
// Só a palavra da faixa vai no selo; a frase completa da situação fica para o cartão.
const TITULO: Record<FaixaOuDepende, string> = {
  folga: "Com folga", dentro: "Dentro, mas apertado", depende: "Depende", quase: "Quase lá", longe: "Longe do corte", sem_corte: "Sem corte ainda",
};

function Previa() {
  const [cursoEscolhido, setCursoEscolhido] = useState<string>("todos");

  const linhas = useMemo(() => OFERTAS.map((o) => {
    const melhor = melhorEdicao([{ ano: 2025, notas: NOTAS }], pesosDe(o), +o.bonus_pct, minimosDe(o));
    const sit = melhor ? situacao(melhor.nota, CORTE_2026[o.id] ?? null) : null;
    const faixa: FaixaOuDepende = sit?.faixa ?? "sem_corte";
    return { o, faixa, titulo: TITULO[faixa], frase: sit?.texto ?? "Sem nota para este curso" };
  }), []);

  const visiveis = useMemo(() => linhas.filter((l) => cursoEscolhido === "todos" || l.o.id === cursoEscolhido), [linhas, cursoEscolhido]);

  const alfinetes: AlfinetesDaCidade[] = useMemo(() => {
    const porCidade = new Map<string, AlfinetesDaCidade>();
    for (const l of visiveis) {
      const cidade = l.o.municipio ?? "";
      const coord = COORDENADAS[cidade];
      if (!coord) continue;
      const atual = porCidade.get(cidade);
      const curso = { nome: l.o.curso, instituicao: l.o.sigla ?? l.o.instituicao, titulo: l.titulo, campus: null };
      if (atual) {
        atual.cursos.push(curso);
        atual.faixa = melhorFaixa(atual.faixa, l.faixa);
      } else {
        porCidade.set(cidade, { id: cidade, cidade, lat: coord[0], lon: coord[1], faixa: l.faixa, cursos: [curso] });
      }
    }
    return [...porCidade.values()];
  }, [visiveis]);

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 md:py-10">
      <header className="space-y-2">
        <p className="text-xs font-black uppercase tracking-widest text-orange-800">Protótipo · só fora de produção</p>
        <h1 className="text-2xl md:text-3xl font-black italic text-slate-900">Onde ficam as universidades</h1>
        <p className="text-sm text-slate-700">Cada alfinete é uma cidade. A cor é a melhor faixa entre os cursos dela, pela sua nota de exemplo.</p>
      </header>

      <section className="space-y-4 rounded-[2.5rem] bg-white p-6 md:p-8 shadow-2xl">
        <label className="block text-sm font-bold text-slate-800">
          Curso
          <select value={cursoEscolhido} onChange={(e) => setCursoEscolhido(e.target.value)} className="mt-1 block h-11 w-full rounded-2xl border border-slate-300 bg-white px-3 text-sm">
            <option value="todos">Todos os cursos</option>
            {OFERTAS.map((o) => <option key={o.id} value={o.id}>{o.curso} · {o.sigla} ({o.municipio})</option>)}
          </select>
        </label>

        <ul className="flex flex-wrap gap-2" aria-label="Legenda">
          {(["folga", "dentro", "quase", "longe"] as FaixaOuDepende[]).map((f) => (
            <li key={f}><SeloDaFaixa faixa={f} titulo={TITULO[f]} /></li>
          ))}
        </ul>

        <MapaDeUniversidades alfinetes={alfinetes} />
        {alfinetes.length === 0 && <p className="text-sm text-slate-700">Nenhuma cidade com este curso.</p>}
      </section>

      <section className="rounded-[2.5rem] bg-white p-6 md:p-8 shadow-2xl">
        <h2 className="text-xl font-black italic text-slate-900">Cursos</h2>
        <ul className="mt-3 divide-y divide-slate-200">
          {visiveis.map((l) => (
            <li key={l.o.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-bold text-slate-900">{l.o.curso}</p>
                <p className="text-sm text-slate-700">{l.o.sigla} · {l.o.municipio}</p>
              </div>
              <div className="flex flex-col items-start gap-1 sm:items-end">
                <SeloDaFaixa faixa={l.faixa} titulo={l.titulo} />
                <p className="text-xs text-slate-700">{l.frase}.</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

export default function SisuMapaPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Previa />;
}
