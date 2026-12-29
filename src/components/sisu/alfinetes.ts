import type { FaixaOuDepende } from "./SeloDaFaixa";
import type { AlfinetesDaCidade, CursoNoMapa } from "./MapaDeUniversidades";
import type { LinhaDoCurso } from "./comum";
import { campusChave } from "@/lib/campus-perfil";

/**
 * Monta os alfinetes do mapa a partir das linhas que a tela já mostra. Função pura: sem React e
 * sem Leaflet, para o `scripts/test-sisu-mapa.ts` provar as regras sem navegador.
 *
 * Regras:
 * - Cada cidade é um alfinete. A cor é a melhor faixa entre os cursos dela.
 * - Nota oficial vale mais que estimativa: se o curso tem nota oficial lançada, a faixa é a dela.
 *   Só cai para a estimativa quando não há nota oficial, e aí o rótulo diz "(estimativa)".
 * - Cidade sem coordenada no arquivo do IBGE não recebe alfinete (e não derruba o mapa).
 */

export type Origem = "oficial" | "estimativa";

const ORDEM: FaixaOuDepende[] = ["folga", "dentro", "depende", "quase", "longe", "sem_corte"];
const melhorFaixa = (a: FaixaOuDepende, b: FaixaOuDepende): FaixaOuDepende => (ORDEM.indexOf(a) <= ORDEM.indexOf(b) ? a : b);

/** Mesma regra do gerador do arquivo: minúsculas, sem acento, só letras e números separados por espaço. */
export function chaveDoMunicipio(uf: string | null | undefined, nome: string | null | undefined): string | null {
  if (!uf || !nome) return null;
  const n = nome.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return n ? `${uf.trim().toUpperCase()}|${n}` : null;
}

/** Faixa e origem de uma linha: nota oficial primeiro, estimativa só como reserva. */
export function faixaDaLinha(l: LinhaDoCurso): { faixa: FaixaOuDepende; origem: Origem } | null {
  if (l.sit) return { faixa: l.sit.faixa, origem: "oficial" };
  if (l.estimada) return { faixa: l.estimada.sit.faixa, origem: "estimativa" };
  return null;
}

export function alfinetesDasLinhas(
  linhas: LinhaDoCurso[],
  coordenadas: Record<string, [number, number]>,
  rotulo: (faixa: FaixaOuDepende, origem: Origem) => string,
): AlfinetesDaCidade[] {
  const porCidade = new Map<string, AlfinetesDaCidade>();
  for (const l of linhas) {
    const chave = chaveDoMunicipio(l.o.uf, l.o.municipio);
    const coord = chave ? coordenadas[chave] : undefined;
    if (!chave || !coord) continue;
    const info = faixaDaLinha(l);
    const faixa: FaixaOuDepende = info?.faixa ?? "sem_corte";
    const origem: Origem = info?.origem ?? "estimativa";
    const chaveCampus = campusChave(l.o.instituicao, l.o.municipio, l.o.uf);
    const campus = chaveCampus
      ? { chave: chaveCampus, instituicao: l.o.instituicao, sigla: l.o.sigla, municipio: l.o.municipio ?? "", uf: (l.o.uf ?? "").toUpperCase() }
      : null;
    const curso: CursoNoMapa = { nome: l.o.curso, instituicao: l.o.sigla ?? l.o.instituicao, titulo: info ? rotulo(faixa, origem) : "Sem nota para calcular", campus };
    const atual = porCidade.get(chave);
    if (atual) {
      atual.cursos.push(curso);
      atual.faixa = melhorFaixa(atual.faixa, faixa);
    } else {
      porCidade.set(chave, { id: chave, cidade: l.o.municipio ?? "", lat: coord[0], lon: coord[1], faixa, cursos: [curso] });
    }
  }
  return [...porCidade.values()];
}
