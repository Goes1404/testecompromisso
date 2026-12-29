"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, ChevronDown, Compass, GraduationCap, Info, Loader2, Save, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ANOS_DE_ENEM, AREAS, EDICAO_ATUAL, REGIOES, ROTULO_DA_AREA, ehDeEdicaoAnterior, notaValida, rotuloDaData, rotuloDaModalidade, ufsDaRegiao, variacaoDoCorte,
  type Area, type Faixa, type Minimos, type NotasDoAno, type Pesos, type PontoAnual, type PontoDoCorte,
} from "@/lib/sisu";
import { TendenciaDeAnos } from "./TendenciaDeAnos";
import type { Origem } from "./alfinetes";
import { casaComASituacao, type FiltroDeSituacao } from "@/lib/sisu";
import { TITULO_DA_FAIXA, fmt, formularioVazio, minimosDe, pesosDe, procedenciaDoCurso, type CorteAtual, type EstimativaDoCurso, type LinhaDoCurso, type Oferta } from "./comum";
export { fmt, formularioVazio, minimosDe, pesosDe };
export type { CorteAtual, EstimativaDoCurso, LinhaDoCurso, Oferta };
import { AcertosEstimados, type AcertosEstimadosProps } from "./AcertosEstimados";
import Link from "next/link";
import { ComparadorDeCursos } from "./ComparadorDeCursos";
import { PrazosDoSisu } from "./PrazosDoSisu";
import { SimuladorDeNota } from "./SimuladorDeNota";
import { SeloDaFaixa, type FaixaOuDepende } from "./SeloDaFaixa";
import { alfinetesDasLinhas } from "./alfinetes";
import { CampusDetalhes } from "./CampusDetalhes";
import { campusChave, type CampusNoMapa } from "@/lib/campus-perfil";

// O Leaflet mexe no DOM: só carrega no navegador, e só quando a tela tem cursos para mostrar.
const MapaDeUniversidades = dynamic(
  () => import("./MapaDeUniversidades").then((m) => m.MapaDeUniversidades),
  { ssr: false, loading: () => <div className="h-[420px] rounded-[2rem] bg-slate-100" aria-hidden="true" /> },
);
import type { FaixaDeNota, SituacaoDaEstimativa } from "@/lib/sisu-estimativa";
import type { MelhorEdicao, Situacao } from "@/lib/sisu";

/**
 * A tela do Meu SISU, só desenho: recebe tudo por props. A página do aluno busca e grava;
 * `/dev/sisu-preview` monta a mesma tela com dados de exemplo, sem login.
 */

export const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
export const LIMITE_DE_RESULTADOS = 30;

const TITULO_DA_ESTIMATIVA: Record<Faixa | "depende", string> = {
  folga: "Com folga", dentro: "Dentro, mas apertado", depende: "Depende", quase: "Quase lá", longe: "Longe do corte", sem_corte: "Sem corte ainda",
};

export interface MeuSisuViewProps {
  anoAberto: number; setAnoAberto: (a: number) => void;
  formAtual: Record<Area, string>; mudarNota: (a: Area, v: string) => void;
  salvas: NotasDoAno[]; salvando: boolean; salvar: () => void; limpar: () => void;
  termo: string; setTermo: (v: string) => void; uf: string; setUf: (v: string) => void;
  modalidade: string; setModalidade: (v: string) => void; modalidades: string[];
  ordem: "nome" | "chance"; setOrdem: (v: "nome" | "chance") => void;
  /** Filtro de situação: só o que passa, só o que não passa ou só os sem corte. */
  situacao: FiltroDeSituacao; setSituacao: (v: FiltroDeSituacao) => void;
  temNotas: boolean; semCursos: boolean; buscando: boolean; buscou: boolean;
  linhas: LinhaDoCurso[];
  /** Universidades que o mapa mostra: as da pesquisa (curso, região, estado) ou todas, na modalidade escolhida. */
  noMapa: LinhaDoCurso[];
  /** Há pesquisa ativa (curso, palavras, região ou estado): o mapa muda o título. */
  pesquisaAtiva: boolean;
  /** Região escolhida ("" = todas). */
  regiao: string; setRegiao: (r: string) => void;
  /** Nomes de curso que casam com o que o aluno está digitando. */
  sugestoesCurso: string[];
  escolherCurso: (nome: string) => void;
  /** Curso escolhido na lista (filtra pelo nome exato). */
  cursoExato: string | null; limparCurso: () => void;
  aberto: string | null; abrirHistorico: (ofertaId: string) => void; historico: Record<string, PontoDoCorte[]>;
  /** Corte final de cada edição, por curso e modalidade (mesma chave de `historico`). */
  anuais: Record<string, PontoAnual[]>;
  /** O painel "Ainda não tenho a nota" (acertos → faixa). */
  acertos: AcertosEstimadosProps;
  /** Hoje (AAAA-MM-DD, fuso de Brasília), para o calendário de prazos. */
  hoje: string;
  /** Para onde vai o link do teste de interesses. */
  hrefInteresses: string;
  /** Centro de cada município (chave `UF|nome`), para o mapa. `null` enquanto carrega. */
  coordenadas: Record<string, [number, number]> | null;
  /** Comparador de dois cursos: `ids` dos escolhidos, `linhas` já montadas, e as ações. */
  comparar: { ids: string[]; alternar: (ofertaId: string) => void; linhas: LinhaDoCurso[]; remover: (ofertaId: string) => void; limpar: () => void };
}

/** Texto do cartão do pino: a faixa, e "(estimativa)" quando não há nota oficial. */
const rotuloDoPino = (faixa: FaixaOuDepende, origem: Origem): string =>
  origem === "estimativa" ? `${TITULO_DA_ESTIMATIVA[faixa]} (estimativa)` : TITULO_DA_ESTIMATIVA[faixa];

export function MeuSisuView(p: MeuSisuViewProps) {
  const {
    anoAberto, setAnoAberto, formAtual, mudarNota, salvas, salvando, salvar, limpar, termo, setTermo, uf, setUf,
    modalidade, setModalidade, modalidades, ordem, setOrdem, situacao, setSituacao, temNotas, semCursos, buscando, buscou, linhas, noMapa, pesquisaAtiva,
    regiao, setRegiao, sugestoesCurso, escolherCurso, cursoExato, limparCurso,
    aberto, abrirHistorico, historico, anuais, acertos, hoje, comparar, hrefInteresses, coordenadas,
  } = p;
  // "Nota oficial" ou "Estimativa": um botão troca o que aparece em todos os cursos (nunca as duas juntas).
  const [modo, setModo] = useState<"oficial" | "estimativa">("oficial");
  // Notas: o cartão alterna entre "Já tenho a nota" e "Ainda não tenho a nota" (estimativa pelos acertos).
  const [fonte, setFonte] = useState<"notas" | "acertos">("notas");
  const alfinetes = useMemo(
    () => (coordenadas ? alfinetesDasLinhas(noMapa, coordenadas, rotuloDoPino) : []),
    [noMapa, coordenadas],
  );
  // A lista mostra LIMITE_DE_RESULTADOS cursos por vez; "Ver mais" soma mais um lote. Nova pesquisa volta ao começo.
  const [limite, setLimite] = useState(LIMITE_DE_RESULTADOS);
  // Campus aberto em "Mais detalhes" (pelo botão no pino). Os cursos dele são os da pesquisa atual.
  const [campusAberto, setCampusAberto] = useState<CampusNoMapa | null>(null);
  const cursosDoCampus = useMemo(
    () => (campusAberto ? noMapa.filter((l) => campusChave(l.o.instituicao, l.o.municipio, l.o.uf) === campusAberto.chave) : []),
    [campusAberto, noMapa],
  );
  const abrirCampus = (campus: CampusNoMapa) => {
    setCampusAberto(campus);
    setTimeout(() => document.getElementById("mais-detalhes")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  };
  useEffect(() => { setLimite(LIMITE_DE_RESULTADOS); }, [linhas]);
  return (

    <div className="mx-auto max-w-3xl space-y-6 rounded-[2.5rem] bg-gradient-to-br from-orange-100/80 via-white to-sky-100 px-4 py-6 md:px-6 md:py-10">
      <header className="space-y-2">
        <h1 className="flex items-center gap-3 text-3xl font-black italic text-slate-900 md:text-4xl">
          <GraduationCap className="h-8 w-8 shrink-0 text-orange-500" aria-hidden /> Meu SISU {EDICAO_ATUAL}
        </h1>
        <p className="text-sm text-slate-600">Digite suas notas do ENEM, ache o curso e veja onde você está em relação à nota de corte.</p>
      </header>

      <p className="flex gap-2 rounded-r-2xl border-l-4 border-amber-400 bg-amber-50 py-3 pl-4 pr-3 text-sm text-amber-950">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>
          A nota de corte parcial muda a cada dia até o fim da inscrição (19 a 23/01) e não garante vaga. A conta aqui é uma
          estimativa: vale a nota que o SISU mostrar.
        </span>
      </p>

      <PrazosDoSisu hoje={hoje} />

      {/* Notas: um cartão só. O botão escolhe entre a nota oficial e a estimativa pelos acertos. */}
      <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">Sua nota do ENEM</h2>
        <div className="grid grid-cols-2 gap-2 rounded-[1.75rem] bg-orange-50 p-1.5" role="group" aria-label="Como informar sua nota">
          {([["notas", "Já tenho a nota"], ["acertos", "Ainda não tenho a nota"]] as const).map(([valor, rotulo]) => (
            <button
              key={valor} type="button" aria-pressed={fonte === valor} onClick={() => setFonte(valor)}
              className={`min-h-11 rounded-[1.25rem] px-3 py-2 text-sm font-black transition-colors ${fonte === valor ? "bg-orange-500 text-white shadow" : "text-orange-900 hover:bg-orange-100"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        {fonte === "acertos" ? (
          <AcertosEstimados {...acertos} dentroDeCartao />
        ) : (
        <>
        <p className="text-sm text-slate-600">O SISU usa, em cada curso, a melhor entre as edições que você tem. Preencha as que quiser.</p>
        <div className="flex gap-2" role="tablist" aria-label="Edição do ENEM">
          {ANOS_DE_ENEM.map((ano) => {
            const tem = salvas.some((e) => e.ano === ano);
            return (
              <button
                key={ano} type="button" role="tab" aria-selected={anoAberto === ano} onClick={() => setAnoAberto(ano)}
                className={`min-h-11 flex-1 rounded-2xl px-3 py-2 text-sm font-black transition-colors ${anoAberto === ano ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
              >
                {ano}{tem ? " ✓" : ""}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {AREAS.map((a) => (
            <label key={a} className="block text-sm font-medium text-slate-700">
              {ROTULO_DA_AREA[a]}
              <Input inputMode="decimal" placeholder="0 a 1000" value={formAtual[a]} onChange={(e) => mudarNota(a, e.target.value)} className="mt-1 h-11" />
            </label>
          ))}
        </div>
        {notaValida(formAtual.red) === 0 && (
          <p className="flex items-start gap-2 text-sm font-medium text-red-700">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> Redação zerada: o SISU não aceita candidato com redação zero.
          </p>
        )}
        <div className="flex flex-col sm:flex-row gap-2">
          <Button type="button" onClick={salvar} disabled={salvando} className="h-11 w-full sm:w-auto">
            {salvando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Salvar {anoAberto}
          </Button>
          {salvas.some((e) => e.ano === anoAberto) && (
            <Button type="button" variant="outline" onClick={limpar} className="h-11 w-full sm:w-auto">
              <Trash2 className="h-4 w-4 mr-2" /> Apagar {anoAberto}
            </Button>
          )}
        </div>
        </>
        )}
      </section>

      {/* Modo: nota oficial ou estimativa (um botão, uma tela por vez) */}
      <div role="group" aria-label="Qual nota mostrar" className="grid grid-cols-2 gap-2 rounded-[2rem] bg-white p-2 shadow-2xl">
        {([["oficial", "Nota oficial"], ["estimativa", "Estimativa pelos acertos"]] as const).map(([valor, rotulo]) => (
          <button
            key={valor} type="button" aria-pressed={modo === valor} onClick={() => setModo(valor)}
            className={`min-h-12 rounded-[1.5rem] px-3 py-2 text-sm font-black transition-colors ${modo === valor ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      {/* Busca */}
      <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">Buscar curso</h2>
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Digite o curso ou a universidade (ex.: eng, medicina usp)"
              className="h-11 pl-9" aria-label="Curso ou universidade" autoComplete="off"
            />
            {sugestoesCurso.length > 0 && (
              <ul role="listbox" aria-label="Cursos encontrados" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-2xl border border-slate-200 bg-white p-1 shadow-xl">
                {sugestoesCurso.map((nome) => (
                  <li key={nome} role="option" aria-selected={false}>
                    <button type="button" onClick={() => escolherCurso(nome)} className="w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-800 hover:bg-orange-50">
                      {nome}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {cursoExato && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
              Curso escolhido: <span className="rounded-full bg-orange-100 px-3 py-1 font-black text-orange-900">{cursoExato}</span>
              <button type="button" onClick={limparCurso} className="font-bold text-slate-600 underline">Limpar</button>
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <select value={regiao} onChange={(e) => setRegiao(e.target.value)} aria-label="Região" className="h-11 rounded-md border border-input bg-background px-3 text-sm">
              <option value="">Todas as regiões</option>
              {Object.keys(REGIOES).map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select value={uf} onChange={(e) => setUf(e.target.value)} aria-label="Estado" className="h-11 rounded-md border border-input bg-background px-3 text-sm">
              <option value="">Todos os estados</option>
              {(regiao ? ufsDaRegiao(regiao) : UFS).map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-2 text-sm">
          <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-slate-700 min-w-0">
            Minha modalidade
            <select value={modalidade} onChange={(e) => setModalidade(e.target.value)} className="h-11 w-full min-w-0 sm:max-w-xs rounded-md border border-input bg-background px-2 text-sm">
              {modalidades.map((m) => <option key={m} value={m}>{rotuloDaModalidade(m)}</option>)}
            </select>
          </label>
          <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-slate-700 min-w-0">
            Minha situação
            <select
              value={situacao} onChange={(e) => setSituacao(e.target.value as FiltroDeSituacao)} disabled={!temNotas}
              className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm disabled:opacity-50"
            >
              <option value="todas">Todos os cursos</option>
              <option value="passo">Que eu passo</option>
              <option value="nao_passo">Que eu não passo</option>
              <option value="sem_corte">Sem corte ainda</option>
            </select>
          </label>
          <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-slate-700 sm:ml-auto min-w-0">
            Ordenar por
            <select value={ordem} onChange={(e) => setOrdem(e.target.value as "nome" | "chance")} className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm">
              <option value="nome">Nome do curso</option>
              <option value="chance" disabled={!temNotas}>Minha folga sobre o corte</option>
            </select>
          </label>
        </div>

        {!temNotas && <p className="text-sm text-slate-600">Salve ao menos uma edição do ENEM acima para ver a sua nota em cada curso.</p>}
        {semCursos && <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">Os cursos do SISU ainda não foram cadastrados pela secretaria. Volte em breve.</p>}
        {buscando && <p role="status" className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Buscando…</p>}
        {buscou && !buscando && !linhas.length && <p className="text-sm text-slate-700">Nenhum curso encontrado. Tente outra palavra, o nome da cidade ou da universidade. Por enquanto a lista tem só cursos de São Paulo; os outros estados ainda não entraram.</p>}

        {alfinetes.length > 0 && (
        <div role="region" aria-labelledby="onde-ficam" className="space-y-4 rounded-3xl border border-slate-200 p-4 md:p-5">
          <h3 id="onde-ficam" className="text-lg md:text-xl font-black italic text-slate-900">
            {pesquisaAtiva ? "Onde ficam os cursos que você pesquisou" : "Onde ficam as universidades"}
          </h3>
          <p className="text-sm text-slate-700">
            {pesquisaAtiva ? `${alfinetes.length} ${alfinetes.length === 1 ? "cidade" : "cidades"} com esse curso na pesquisa. ` : "Cada alfinete é uma cidade. "}
            A cor é a melhor faixa entre os cursos dela, na nota que você salvou.
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold text-slate-700" aria-label="Legenda do mapa">
            <li className="flex items-center gap-1.5"><span className="flex gap-0.5"><span className="h-3 w-3 rounded-full bg-blue-700" aria-hidden /><span className="h-3 w-3 rounded-full bg-sky-600" aria-hidden /></span>Você passa</li>
            <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-violet-600" aria-hidden />Depende da escala</li>
            <li className="flex items-center gap-1.5"><span className="flex gap-0.5"><span className="h-3 w-3 rounded-full bg-orange-700" aria-hidden /><span className="h-3 w-3 rounded-full bg-slate-800" aria-hidden /></span>Não passa agora</li>
            <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-slate-500" aria-hidden />Sem corte ainda</li>
          </ul>
          <MapaDeUniversidades alfinetes={alfinetes} onAbrirCampus={abrirCampus} />
        </div>
        )}
        {campusAberto && (
          <CampusDetalhes campus={campusAberto} cursos={cursosDoCampus} onFechar={() => setCampusAberto(null)} />
        )}

        <ul className="space-y-3">
          {linhas.slice(0, limite).map(({ o, melhor, corte, sit, estimada }) => {
            const chave = `${o.id}|${modalidade}`;
            const hist = historico[chave];
            const variacao = hist ? variacaoDoCorte(hist) : null;
            const serieAnual = anuais[chave];
            return (
              <li key={o.id} className="rounded-3xl border border-slate-200 p-4 space-y-3">
                <div>
                  <p className="font-black text-slate-900 leading-snug">{o.curso}</p>
                  <p className="text-sm text-slate-600">
                    {o.sigla ? `${o.sigla} · ` : ""}{o.instituicao}{o.municipio ? ` · ${o.municipio}` : ""}{o.uf ? `/${o.uf}` : ""}
                  </p>
                  {(o.grau || o.turno) && <p className="text-xs text-slate-500">{[o.grau, o.turno].filter(Boolean).join(" · ")}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {AREAS.map((a) => (
                    <span key={a} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{ROTULO_DA_AREA[a].split(" ").pop()} ×{pesosDe(o)[a]}</span>
                  ))}
                  {+o.bonus_pct > 0 && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-orange-800">Bônus {fmt(+o.bonus_pct)}%</span>}
                </div>
                {procedenciaDoCurso(o).map((aviso) => <p key={aviso} className="text-xs text-slate-500">{aviso}</p>)}

                {modo === "oficial" && melhor && sit ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeloDaFaixa faixa={sit.faixa} titulo={TITULO_DA_FAIXA[sit.faixa]} />
                      <span className="text-sm text-slate-700">Sua nota: <b>{fmt(melhor.nota)}</b> (ENEM {melhor.ano})</span>
                    </div>
                    <p className="text-sm text-slate-700">
                      {corte ? (
                        ehDeEdicaoAnterior(corte.data)
                          ? <>Corte {rotuloDaModalidade(modalidade)} do SISU {corte.data.slice(0, 4)} (último processo): <b>{fmt(corte.nota_corte)}</b>. {sit.texto}. O corte de {EDICAO_ATUAL} aparece aqui a partir de 19/01.</>
                          : <>Corte {rotuloDaModalidade(modalidade)}: <b>{fmt(corte.nota_corte)}</b> em {rotuloDaData(corte.data, EDICAO_ATUAL)}. {sit.texto}.</>
                      ) : sit.texto + "."}
                    </p>
                    {melhor.barradoEm.length > 0 && (
                      <p className="flex items-start gap-2 text-sm font-medium text-red-700">
                        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                        {melhor.barradoEm.includes("red") && melhor.barradoEm.length === 1 && (melhor.ano && salvas.find((e) => e.ano === melhor.ano)?.notas.red === 0)
                          ? "Redação zerada: o SISU não aceita."
                          : `Abaixo da nota mínima do curso em ${melhor.barradoEm.map((a) => ROTULO_DA_AREA[a]).join(", ")}.`}
                      </p>
                    )}
                  </div>
                ) : (
                  modo === "oficial" && estimada ? (
                    <p className="text-sm text-slate-600">Sem nota oficial para este curso ainda. <button type="button" onClick={() => setModo("estimativa")} className="font-black text-sky-800 underline">Ver a estimativa</button></p>
                  ) : estimada ? null : <p className="text-sm text-slate-500">{temNotas ? "Não deu para calcular com os pesos deste curso." : "Salve suas notas, ou digite seus acertos, para ver a sua nota neste curso."}</p>
                )}


                {modo === "estimativa" && estimada && (
                  <div className="space-y-2 rounded-2xl border border-dashed border-sky-300 bg-sky-50/50 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeloDaFaixa faixa={estimada.sit.faixa} titulo={TITULO_DA_ESTIMATIVA[estimada.sit.faixa]} />
                      <span className="text-xs font-black uppercase tracking-widest text-sky-800">Estimada pelos acertos</span>
                    </div>
                    <p className="text-sm text-slate-800">
                      Sua nota deve ficar entre <b>{fmt(estimada.faixa.baixo)}</b> e <b>{fmt(estimada.faixa.alto)}</b> (mais provável: {fmt(estimada.faixa.medio)}).
                    </p>
                    {estimada.faixa.extremoBaixo !== undefined && estimada.faixa.extremoAlto !== undefined && (
                      <p className="text-xs text-slate-600">
                        Se a escala do ENEM deste ano for diferente da dos anteriores, de <b>{fmt(estimada.faixa.extremoBaixo)}</b> a <b>{fmt(estimada.faixa.extremoAlto)}</b>.
                      </p>
                    )}
                    {corte && (
                      <p className="text-sm text-slate-700">
                        Corte {rotuloDaModalidade(modalidade)}{ehDeEdicaoAnterior(corte.data) ? ` do SISU ${corte.data.slice(0, 4)}` : ""}: <b>{fmt(corte.nota_corte)}</b>.{" "}
                        {estimada.sit.texto.charAt(0).toUpperCase() + estimada.sit.texto.slice(1)}.
                      </p>
                    )}
                    {estimada.barraCerto.length > 0 && (
                      <p className="flex items-start gap-2 text-sm font-medium text-red-700">
                        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                        Pelos seus acertos, você provavelmente fica abaixo da nota mínima em {estimada.barraCerto.map((a) => ROTULO_DA_AREA[a]).join(", ")}.
                      </p>
                    )}
                    {estimada.barraPossivel.length > 0 && (
                      <p className="flex items-start gap-2 text-sm text-amber-800">
                        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                        Atenção à nota mínima em {estimada.barraPossivel.map((a) => ROTULO_DA_AREA[a]).join(", ")}: dependendo de quais questões você acertou, pode ficar abaixo.
                      </p>
                    )}
                  </div>
                )}


                {corte && (melhor || estimada) && (
                  <SimuladorDeNota
                    nota={melhor ? melhor.nota : estimada!.faixa.medio} corte={corte.nota_corte}
                    notas={melhor ? (salvas.find((e) => e.ano === melhor.ano)?.notas ?? null) : null}
                    pesos={pesosDe(o)} bonusPct={+o.bonus_pct}
                  />
                )}

                {corte && (
                  <button type="button" onClick={() => abrirHistorico(o.id)} className="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900">
                    <ChevronDown className={`h-4 w-4 transition-transform ${aberto === o.id ? "rotate-180" : ""}`} /> Como o corte andou
                  </button>
                )}
                {aberto === o.id && (
                  <div className="rounded-2xl bg-slate-50 p-3 text-sm space-y-1">
                    {!hist ? <p className="text-slate-500">Carregando…</p> : (
                      <>
                        {serieAnual && <TendenciaDeAnos serie={serieAnual} modalidade={rotuloDaModalidade(modalidade)} />}
                        {serieAnual && hist.length > 0 && <p className="pt-2 text-xs font-black uppercase tracking-widest text-slate-500">Dia a dia ({corte ? corte.data.slice(0, 4) : ""})</p>}
                        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
                          {hist.map((p) => <li key={p.data}><span className="text-slate-500">{rotuloDaData(p.data, EDICAO_ATUAL)}</span> <b>{fmt(p.nota)}</b></li>)}
                        </ul>
                        {variacao && <p className="text-slate-600">{variacao.delta >= 0 ? "Subiu" : "Caiu"} {fmt(Math.abs(variacao.delta))} pontos desde {rotuloDaData(variacao.desde, EDICAO_ATUAL)}.</p>}
                      </>
                    )}
                  </div>
                )}
                <button
                  type="button" onClick={() => comparar.alternar(o.id)} aria-pressed={comparar.ids.includes(o.id)}
                  disabled={!comparar.ids.includes(o.id) && comparar.ids.length >= 2}
                  className={`min-h-11 w-full sm:w-auto rounded-full border px-4 py-2 text-xs font-black transition-colors disabled:opacity-40 ${comparar.ids.includes(o.id) ? "border-orange-500 bg-orange-50 text-orange-800" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
                >
                  {comparar.ids.includes(o.id) ? "✓ Na comparação" : comparar.ids.length >= 2 ? "Já há 2 cursos na comparação" : "Comparar"}
                </button>
              </li>
            );
          })}
        </ul>
        {linhas.length > 0 && (
          <div className="flex flex-col items-center gap-2 pt-1">
            <p className="text-xs text-slate-500">
              {linhas.length} {linhas.length === 1 ? "curso encontrado" : "cursos encontrados"}
              {linhas.length > limite ? ` · mostrando ${limite}` : ""}
            </p>
            {linhas.length > limite && (
              <button
                type="button"
                onClick={() => setLimite((n) => n + LIMITE_DE_RESULTADOS)}
                className="rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                Ver mais {Math.min(LIMITE_DE_RESULTADOS, linhas.length - limite)}
              </button>
            )}
          </div>
        )}
      </section>

      <div id="comparar">
        <ComparadorDeCursos linhas={comparar.linhas} modalidade={modalidade} anuais={anuais} remover={comparar.remover} limpar={comparar.limpar} />
      </div>

      {/* Último bloco da página: o teste de profissão. */}
      <section aria-labelledby="teste-profissao" className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-3">
        <h2 id="teste-profissao" className="text-xl md:text-2xl font-black italic text-slate-900 flex items-center gap-2">
          <Compass className="h-6 w-6 text-orange-500 shrink-0" /> Não sabe qual profissão combina com você?
        </h2>
        <p className="text-sm text-slate-700">Responda 24 frases sobre o que você gosta de fazer e veja profissões e cursos que costumam combinar. É uma pista para começar, não uma decisão.</p>
        <Link href={hrefInteresses} className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-orange-500 px-5 py-2 text-sm font-black text-white shadow hover:bg-orange-600">
          <Compass className="h-4 w-4" /> Fazer o teste de profissão
        </Link>
      </section>
    </div>
  );
}
