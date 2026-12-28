/**
 * Sugestão de curso e campus a partir da nota do aluno.
 *
 * É SÓ UMA SUGESTÃO: a tela diz isso e a regra não decide nada por ele. A nota vem da faixa que já
 * calculamos (`situacao` para a oficial, `situacaoDaFaixa` para a estimativa) — esta função não recalcula.
 *
 * Regra: três grupos, do mais seguro ao que depende de a nota subir. Em cada grupo, o curso mais
 * próximo da nota do aluno (mas ainda no grupo) vem primeiro, e nenhum campus aparece duas vezes —
 * assim a lista mostra opções diferentes, não dez cursos da mesma universidade.
 *
 * Pura de propósito: sem banco, sem armazenamento, sem rede (a nota do aluno não sai do navegador).
 */
import type { LinhaDoCurso } from "@/components/sisu/comum";

export type ModoDaSugestao = "oficial" | "estimativa";
export type GrupoDeSugestao = "segura" | "no_limite" | "vale_tentar";

export interface Sugestao { linha: LinhaDoCurso; margem: number; grupo: GrupoDeSugestao }
export interface Sugestoes { segura: Sugestao[]; no_limite: Sugestao[]; vale_tentar: Sugestao[] }

/** Quantos cursos cada grupo mostra. */
export const TAMANHO_DO_GRUPO = 3;

/** Campus = universidade + cidade + estado. Dois cursos do mesmo campus contam como uma opção só. */
export const chaveDoCampus = (l: LinhaDoCurso): string =>
  [l.o.instituicao, l.o.municipio, l.o.uf].map((p) => (p ?? "").trim().toLowerCase().replace(/\s+/g, " ")).join("|");

/** Diferença da nota do aluno para o corte (positiva = acima), e a faixa de cada modo. Sem nota → null. */
function margemEFaixa(l: LinhaDoCurso, modo: ModoDaSugestao): { margem: number; faixa: string } | null {
  if (modo === "oficial") {
    if (!l.melhor || !l.sit || l.sit.diferenca === null) return null;
    return { margem: l.sit.diferenca, faixa: l.sit.faixa };
  }
  if (!l.estimada || !l.corte) return null;
  return { margem: l.estimada.faixa.medio - l.corte.nota_corte, faixa: l.estimada.sit.faixa };
}

export function montarSugestoes(linhas: LinhaDoCurso[], modo: ModoDaSugestao, uf: string | null = null): Sugestoes {
  const candidatos = linhas.flatMap((l) => {
    if (uf && l.o.uf !== uf) return [];
    const r = margemEFaixa(l, modo);
    return r ? [{ l, ...r }] : [];
  });
  const desempate = (a: { l: LinhaDoCurso }, b: { l: LinhaDoCurso }) => a.l.o.curso.localeCompare(b.l.o.curso, "pt-BR");
  const usados = new Set<string>();
  const pegar = (faixa: string, ordem: (a: (typeof candidatos)[number], b: (typeof candidatos)[number]) => number, grupo: GrupoDeSugestao): Sugestao[] => {
    const escolhidos: Sugestao[] = [];
    for (const c of candidatos.filter((x) => x.faixa === faixa).sort((a, b) => ordem(a, b) || desempate(a, b))) {
      if (escolhidos.length >= TAMANHO_DO_GRUPO) break;
      const campus = chaveDoCampus(c.l);
      if (usados.has(campus)) continue;
      usados.add(campus);
      escolhidos.push({ linha: c.l, margem: c.margem, grupo });
    }
    return escolhidos;
  };
  return {
    // Com folga: os mais perto do corte (mas seguros) primeiro — é onde a escolha ainda combina com a nota.
    segura: pegar("folga", (a, b) => a.margem - b.margem, "segura"),
    // Dentro do corte, com pouca folga: o de maior folga entre eles primeiro (menos arriscado).
    no_limite: pegar("dentro", (a, b) => b.margem - a.margem, "no_limite"),
    // Um pouco abaixo do corte: o mais perto do corte primeiro.
    vale_tentar: pegar("quase", (a, b) => b.margem - a.margem, "vale_tentar"),
  };
}

/** Estados que aparecem nas linhas, em ordem alfabética (para o filtro da tela). */
export const ufsDasLinhas = (linhas: LinhaDoCurso[]): string[] =>
  [...new Set(linhas.map((l) => l.o.uf).filter((u): u is string => !!u))].sort((a, b) => a.localeCompare(b, "pt-BR"));
