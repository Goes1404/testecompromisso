import { EDICAO_ATUAL, rotuloDaData } from "@/lib/sisu";
import type { Area, Faixa, MelhorEdicao, Minimos, Pesos, Situacao } from "@/lib/sisu";
import type { FaixaDeNota, SituacaoDaEstimativa } from "@/lib/sisu-estimativa";

/** Tipos e formatadores que as peças do Meu SISU dividem (fora da view para não haver import circular). */

export interface Oferta {
  id: string; codigo: string; instituicao: string; sigla: string | null; uf: string | null; municipio: string | null;
  curso: string; grau: string | null; turno: string | null;
  /** Texto de busca da oferta (minúsculo, sem acento). Usado pelo mapa para casar com a pesquisa. */
  busca?: string | null;
  peso_ling: number; peso_ch: number; peso_cn: number; peso_mat: number; peso_red: number; bonus_pct: number;
  min_ling: number | null; min_ch: number | null; min_cn: number | null; min_mat: number | null; min_red: number | null;
  /** Procedência (opcional: só existe quando a planilha trouxe). */
  fonte?: string | null; coletado_em?: string | null; pesos_de_edicao?: number | null;
}
export interface CorteAtual { oferta_id: string; modalidade: string; data: string; nota_corte: number; vagas: number | null }
/** A faixa de nota pelos acertos (quando o aluno ainda não tem a nota oficial) neste curso. */
export interface EstimativaDoCurso { faixa: FaixaDeNota; sit: SituacaoDaEstimativa; barraCerto: Area[]; barraPossivel: Area[] }
export interface LinhaDoCurso { o: Oferta; melhor: MelhorEdicao | null; corte: CorteAtual | null; sit: Situacao | null; estimada: EstimativaDoCurso | null }


export const fmt = (n: number) => n.toFixed(2).replace(".", ",");
/** Colunas de `sisu_ofertas` que as telas de busca e de sugestão leem (mesma ordem em todas). */
export const COLUNAS_DA_OFERTA = "id, codigo, busca, instituicao, sigla, uf, municipio, curso, grau, turno, peso_ling, peso_ch, peso_cn, peso_mat, peso_red, bonus_pct, min_ling, min_ch, min_cn, min_mat, min_red, fonte, coletado_em, pesos_de_edicao";
export const TITULO_DA_FAIXA: Record<Faixa, string> = {
  folga: "Com folga", dentro: "Dentro, mas apertado", quase: "Quase lá", longe: "Longe do corte", sem_corte: "Sem corte ainda",
};
export const pesosDe = (o: Oferta): Pesos => ({ ling: +o.peso_ling, ch: +o.peso_ch, cn: +o.peso_cn, mat: +o.peso_mat, red: +o.peso_red });
export const minimosDe = (o: Oferta): Minimos => ({
  ling: o.min_ling === null ? null : +o.min_ling, ch: o.min_ch === null ? null : +o.min_ch, cn: o.min_cn === null ? null : +o.min_cn,
  mat: o.min_mat === null ? null : +o.min_mat, red: o.min_red === null ? null : +o.min_red,
});
export const formularioVazio = (): Record<Area, string> => ({ ling: "", ch: "", cn: "", mat: "", red: "" });


/**
 * Avisos de procedência de um curso: de onde vieram os números e se os pesos são de edição anterior
 * (nesse caso são PROVISÓRIOS até o edital da edição atual). Vazio quando a planilha não trouxe nada.
 */
export function procedenciaDoCurso(o: Pick<Oferta, "fonte" | "coletado_em" | "pesos_de_edicao">): string[] {
  const avisos: string[] = [];
  if (o.pesos_de_edicao != null && o.pesos_de_edicao < EDICAO_ATUAL) {
    avisos.push(`Pesos de ${o.pesos_de_edicao}: confirme no edital de ${EDICAO_ATUAL}.`);
  }
  if (o.fonte) avisos.push(`Fonte: ${o.fonte}${o.coletado_em ? `, coletado em ${rotuloDaData(o.coletado_em, EDICAO_ATUAL)}` : ""}.`);
  return avisos;
}
