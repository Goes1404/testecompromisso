/**
 * Nota estimada pelos ACERTOS, para o aluno que ainda não tem a nota oficial do ENEM.
 *
 * A TRI não conta só quantos itens o aluno acertou, mas quais — então a mesma quantidade
 * de acertos dá notas diferentes. Por isso a saída é sempre uma FAIXA (80% dos candidatos
 * reais com aquela quantidade de acertos), nunca um número só. As tabelas saem dos
 * microdados públicos do INEP (ver `scripts/` e `public/enem-estimativa.json`).
 *
 * Três níveis de informação, do mais preciso ao mais largo:
 *   - por área   (4 números, 0–45 cada)
 *   - por dia    (linguagens+humanas 0–90, natureza+matemática 0–90)
 *   - só o total (0–180)
 * Em todos, a tabela devolve a média e a covariância das notas das 4 áreas; a faixa já sai
 * na nota PONDERADA do curso (pesos e bônus), sem inventar nota por área.
 * Aproximação normal: a calibração é conferida contra os dados reais (`scripts/validar-estimativa.py`).
 */
import type { Area, Faixa, Minimos, Pesos } from "@/lib/sisu";
import { MARGEM_DE_FOLGA, MARGEM_DE_QUASE, pesosValidos } from "@/lib/sisu";

export const AREAS_DE_ACERTOS = ["ling", "ch", "cn", "mat"] as const;
export type AreaDeAcertos = (typeof AREAS_DE_ACERTOS)[number];

/** Z para um intervalo central de 80%. */
export const Z80 = 1.2815515655446004;
export const MAXIMO_POR_AREA = 45;
export const MAXIMO_POR_DIA = 90;
export const MAXIMO_TOTAL = 180;

export type InfoDeAcertos =
  | { nivel: "area"; ling: number; ch: number; cn: number; mat: number }
  | { nivel: "dia"; d1: number; d2: number }
  | { nivel: "total"; total: number };

/** [média, desvio] da nota da área, para cada nº de acertos 0..45 (null = sem dado). */
type CelulaDeArea = [number, number] | null;
/** Dia 1 (ling, ch): [média ling, média ch, var ling, cov, var ch]. Dia 2 (cn, mat): idem. */
type CelulaDeDia = number[] | null;
/** Total: [média×4, covariância triangular superior ×10 (00,01,02,03,11,12,13,22,23,33)]. */
type CelulaDeTotal = number[] | null;

export interface TabelaDeAcertos {
  versao: number;
  anos: number[];
  area: Record<AreaDeAcertos, CelulaDeArea[]>;
  dia: { d1: CelulaDeDia[]; d2: CelulaDeDia[] };
  total: CelulaDeTotal[];
  /** Correlação dos resíduos entre as 4 áreas, dado o nº de acertos em cada uma (matriz 4×4). */
  rhoArea: number[][];
  /** Correlação dos resíduos entre os dois dias (vale para os 4 pares cruzados). */
  rhoDia: number;
  /**
   * Quanto a nota de cada ANO ficou acima/abaixo da média dos anos para o mesmo nº de acertos, por área
   * (linha = um ano, colunas = ling, ch, cn, mat). É o tamanho do "ano de escala diferente" já visto:
   * Natureza foi de −22 a +35 pontos. Ausente em tabelas antigas (a faixa fica só com a parte típica).
   */
  escala?: number[][];
}

export interface EstimativaDeNotas { media: number[]; cov: number[][]; escala?: number[][] }

const inteiroEntre = (n: unknown, max: number) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;

/** Mensagem de erro para mostrar ao aluno, ou null se os números fazem sentido. */
export function validarAcertos(info: InfoDeAcertos): string | null {
  if (info.nivel === "area") {
    for (const a of AREAS_DE_ACERTOS) if (!inteiroEntre(info[a], MAXIMO_POR_AREA)) return `Acertos de ${a === "ling" ? "Linguagens" : a === "ch" ? "Ciências Humanas" : a === "cn" ? "Ciências da Natureza" : "Matemática"}: use um número inteiro de 0 a ${MAXIMO_POR_AREA}.`;
    return null;
  }
  if (info.nivel === "dia") {
    if (!inteiroEntre(info.d1, MAXIMO_POR_DIA)) return `Acertos do 1º dia (Linguagens + Humanas): use um número de 0 a ${MAXIMO_POR_DIA}.`;
    if (!inteiroEntre(info.d2, MAXIMO_POR_DIA)) return `Acertos do 2º dia (Natureza + Matemática): use um número de 0 a ${MAXIMO_POR_DIA}.`;
    return null;
  }
  return inteiroEntre(info.total, MAXIMO_TOTAL) ? null : `Total de acertos: use um número de 0 a ${MAXIMO_TOTAL}.`;
}

const matriz4 = (): number[][] => Array.from({ length: 4 }, () => [0, 0, 0, 0]);

/** Média e covariância das 4 notas (ling, ch, cn, mat) dada a informação de acertos. `null` se faltar dado. */
export function estimarNotas(info: InfoDeAcertos, t: TabelaDeAcertos): EstimativaDeNotas | null {
  if (validarAcertos(info) !== null) return null;
  const cov = matriz4();

  if (info.nivel === "area") {
    const media: number[] = [];
    const dp: number[] = [];
    for (const a of AREAS_DE_ACERTOS) {
      const c = t.area[a]?.[info[a]];
      if (!c) return null;
      media.push(c[0]); dp.push(c[1]);
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) cov[i][j] = i === j ? dp[i] ** 2 : (t.rhoArea[i]?.[j] ?? 0) * dp[i] * dp[j];
    return { media, cov, escala: t.escala };
  }

  if (info.nivel === "dia") {
    const c1 = t.dia.d1[info.d1];
    const c2 = t.dia.d2[info.d2];
    if (!c1 || !c2) return null;
    const media = [c1[0], c1[1], c2[0], c2[1]];
    cov[0][0] = c1[2]; cov[0][1] = cov[1][0] = c1[3]; cov[1][1] = c1[4];
    cov[2][2] = c2[2]; cov[2][3] = cov[3][2] = c2[3]; cov[3][3] = c2[4];
    for (const i of [0, 1]) for (const j of [2, 3]) cov[i][j] = cov[j][i] = t.rhoDia * Math.sqrt(cov[i][i] * cov[j][j]);
    return { media, cov, escala: t.escala };
  }

  const c = t.total[info.total];
  if (!c) return null;
  const pares: Array<[number, number]> = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 1], [1, 2], [1, 3], [2, 2], [2, 3], [3, 3]];
  pares.forEach(([i, j], k) => { cov[i][j] = cov[j][i] = c[4 + k]; });
  return { media: c.slice(0, 4), cov, escala: t.escala };
}

export interface FaixaDeNota {
  baixo: number; medio: number; alto: number;
  /** A faixa deslocada pelo pior e pelo melhor "ano de escala" já visto (ausente se a tabela não tem `escala`). */
  extremoBaixo?: number; extremoAlto?: number;
}

const limitar = (n: number) => Math.min(1000, Math.max(0, n));
const arredondar = (n: number) => Math.round(n * 100) / 100;

/**
 * Faixa de 80% da nota PONDERADA do curso. A redação não sai de acertos: entra como número
 * (a que o aluno espera ou a média das redações dele) e conta como constante.
 */
export function faixaPonderada(est: EstimativaDeNotas, pesos: Pesos, redacao: number, bonusPct = 0): FaixaDeNota | null {
  if (!pesosValidos(pesos) || !Number.isFinite(redacao) || redacao < 0 || redacao > 1000) return null;
  const w = AREAS_DE_ACERTOS.map((a) => pesos[a]);
  const soma = w.reduce((s, x) => s + x, 0) + pesos.red;
  const mu = (w.reduce((s, x, i) => s + x * est.media[i], 0) + pesos.red * redacao) / soma;
  let variancia = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) variancia += w[i] * w[j] * est.cov[i][j];
  const sigma = Math.sqrt(Math.max(0, variancia)) / soma;
  const fator = 1 + (Number.isFinite(bonusPct) && bonusPct > 0 ? bonusPct : 0) / 100;
  const faixa: FaixaDeNota = {
    baixo: arredondar(limitar((mu - Z80 * sigma) * fator)),
    medio: arredondar(limitar(mu * fator)),
    alto: arredondar(limitar((mu + Z80 * sigma) * fator)),
  };
  // Deslocamento de escala de cada ano já visto, na nota ponderada do curso (a redação não desloca).
  const anos = est.escala?.filter((l) => l.length === 4 && l.every(Number.isFinite));
  if (anos && anos.length) {
    const desloc = anos.map((l) => l.reduce((acc, d, i) => acc + w[i] * d, 0) / soma);
    faixa.extremoBaixo = arredondar(limitar((mu - Z80 * sigma + Math.min(0, ...desloc)) * fator));
    faixa.extremoAlto = arredondar(limitar((mu + Z80 * sigma + Math.max(0, ...desloc)) * fator));
  }
  return faixa;
}

export type FaixaDaEstimativa = Faixa | "depende";
export interface SituacaoDaEstimativa { faixa: FaixaDaEstimativa; texto: string }

const pts = (n: number) => `${Math.abs(n).toFixed(2).replace(".", ",")} pontos`;

/**
 * "Com folga" só se a faixa INTEIRA fica acima do corte (com a margem). Se o corte cai dentro da
 * faixa, o resultado é "depende": a estimativa não sabe, e a tela diz isso em vez de escolher.
 */
export function situacaoDaFaixa(f: FaixaDeNota, corte: number | null | undefined): SituacaoDaEstimativa {
  if (corte === null || corte === undefined || !Number.isFinite(corte)) {
    return { faixa: "sem_corte", texto: "Ainda sem nota de corte para esta modalidade" };
  }
  // Sem `escala` na tabela, os extremos são a própria faixa e a regra é a de antes.
  const pior = f.extremoBaixo ?? f.baixo;
  const melhor = f.extremoAlto ?? f.alto;
  if (pior >= corte + MARGEM_DE_FOLGA) return { faixa: "folga", texto: `mesmo no pior caso da estimativa e com a escala do ano mais baixa já vista, ${pts(pior - corte)} acima do corte` };
  if (f.baixo >= corte) return { faixa: "dentro", texto: `acima do corte no pior caso da estimativa (${pts(f.baixo - corte)}), mas com pouca folga se a escala do ano for mais baixa` };
  if (f.alto >= corte) return { faixa: "depende", texto: `o corte cai dentro da sua faixa: depende de quais questões você acertou` };
  if (melhor >= corte - MARGEM_DE_QUASE) return { faixa: "quase", texto: `mesmo no melhor caso da estimativa, ${pts(corte - f.alto)} abaixo do corte` };
  return { faixa: "longe", texto: `mesmo no melhor caso, ${pts(corte - melhor)} abaixo do corte` };
}

/** Áreas que barram com certeza (média + 1,28 dp abaixo do mínimo) e as que podem barrar. */
export function minimosNaEstimativa(est: EstimativaDeNotas, minimos: Minimos): { certo: Area[]; possivel: Area[] } {
  const certo: Area[] = [];
  const possivel: Area[] = [];
  AREAS_DE_ACERTOS.forEach((a, i) => {
    const m = minimos[a];
    if (m === null || m === undefined) return;
    const dp = Math.sqrt(Math.max(0, est.cov[i][i]));
    if (est.media[i] + Z80 * dp < m) certo.push(a);
    else if (est.media[i] - Z80 * dp < m) possivel.push(a);
  });
  return { certo, possivel };
}

/* ─── formulário do aluno ↔ banco ─── */

export type ModoDeAcertos = InfoDeAcertos["nivel"];
export interface CampoDeAcertos { chave: string; rotulo: string; max: number }

/** Os campos de cada modo, na ordem em que aparecem na tela. */
export const CAMPOS_DO_MODO: Record<ModoDeAcertos, CampoDeAcertos[]> = {
  area: [
    { chave: "ling", rotulo: "Linguagens", max: MAXIMO_POR_AREA },
    { chave: "ch", rotulo: "Ciências Humanas", max: MAXIMO_POR_AREA },
    { chave: "cn", rotulo: "Ciências da Natureza", max: MAXIMO_POR_AREA },
    { chave: "mat", rotulo: "Matemática", max: MAXIMO_POR_AREA },
  ],
  dia: [
    { chave: "d1", rotulo: "1º dia (Linguagens + Humanas)", max: MAXIMO_POR_DIA },
    { chave: "d2", rotulo: "2º dia (Natureza + Matemática)", max: MAXIMO_POR_DIA },
  ],
  total: [{ chave: "total", rotulo: "Total de acertos", max: MAXIMO_TOTAL }],
};

export const ROTULO_DO_MODO: Record<ModoDeAcertos, string> = { area: "Por área", dia: "Por dia", total: "Só o total" };

/** "34" → 34. Vírgula, ponto, sinal e vazio não valem: acerto é contagem. */
const contagem = (txt: string | undefined): number | null => (typeof txt === "string" && /^\d{1,3}$/.test(txt.trim()) ? Number(txt.trim()) : null);

/** Lê o formulário do aluno. Devolve os acertos ou a mensagem do que está errado. */
export function infoDeAcertosDoForm(modo: ModoDeAcertos, campos: Record<string, string>): { info: InfoDeAcertos } | { erro: string } {
  const v: Record<string, number> = {};
  for (const c of CAMPOS_DO_MODO[modo]) {
    const n = contagem(campos[c.chave]);
    if (n === null) return { erro: `${c.rotulo}: digite o número de acertos (inteiro, de 0 a ${c.max}).` };
    if (n > c.max) return { erro: `${c.rotulo}: no máximo ${c.max} acertos.` };
    v[c.chave] = n;
  }
  const info: InfoDeAcertos =
    modo === "area" ? { nivel: "area", ling: v.ling, ch: v.ch, cn: v.cn, mat: v.mat }
    : modo === "dia" ? { nivel: "dia", d1: v.d1, d2: v.d2 }
    : { nivel: "total", total: v.total };
  const erro = validarAcertos(info);
  return erro ? { erro } : { info };
}

/** Linha de `sisu_acertos_enem`. O CHECK do banco exige só as colunas do nível preenchidas. */
export interface LinhaDeAcertos {
  nivel: ModoDeAcertos;
  ac_ling: number | null; ac_ch: number | null; ac_cn: number | null; ac_mat: number | null;
  ac_dia1: number | null; ac_dia2: number | null; ac_total: number | null;
}

export function linhaDeAcertos(info: InfoDeAcertos): LinhaDeAcertos {
  const vazio = { ac_ling: null, ac_ch: null, ac_cn: null, ac_mat: null, ac_dia1: null, ac_dia2: null, ac_total: null };
  if (info.nivel === "area") return { ...vazio, nivel: "area", ac_ling: info.ling, ac_ch: info.ch, ac_cn: info.cn, ac_mat: info.mat };
  if (info.nivel === "dia") return { ...vazio, nivel: "dia", ac_dia1: info.d1, ac_dia2: info.d2 };
  return { ...vazio, nivel: "total", ac_total: info.total };
}

/** O contrário: do que o banco guardou para o formulário (texto). */
export function formDeAcertos(l: LinhaDeAcertos): { modo: ModoDeAcertos; campos: Record<string, string> } {
  const s = (n: number | null) => (n === null || n === undefined ? "" : String(n));
  if (l.nivel === "area") return { modo: "area", campos: { ling: s(l.ac_ling), ch: s(l.ac_ch), cn: s(l.ac_cn), mat: s(l.ac_mat) } };
  if (l.nivel === "dia") return { modo: "dia", campos: { d1: s(l.ac_dia1), d2: s(l.ac_dia2) } };
  return { modo: "total", campos: { total: s(l.ac_total) } };
}

/**
 * Quanto a estimativa vale, em palavras. O ENEM de cada ano tem a sua escala (a TRI não é a mesma prova),
 * e a tabela vem de anos anteriores: a faixa já inclui essa folga, mas o aluno precisa saber.
 */
export const AVISO_DA_ESTIMATIVA =
  "Estimativa feita com os resultados reais de candidatos do ENEM de 2022 a 2025 que acertaram o mesmo tanto que você. " +
  "É uma faixa, não uma nota: a TRI pesa cada questão de um jeito, e a escala muda de um ano para o outro " +
  "(Natureza e Matemática já variaram mais de 20 pontos para o mesmo número de acertos). " +
  "Quando a sua nota oficial sair, digite-a acima e ela substitui esta estimativa.";

export interface EstimativaParaCurso { faixa: FaixaDeNota; sit: SituacaoDaEstimativa; barraCerto: Area[]; barraPossivel: Area[] }

/** Tudo o que a tela mostra de um curso quando só há acertos: a faixa, a situação diante do corte e as notas mínimas. */
export function estimativaParaCurso(
  est: EstimativaDeNotas, pesos: Pesos, minimos: Minimos, bonusPct: number, redacao: number, corte: number | null | undefined,
): EstimativaParaCurso | null {
  const faixa = faixaPonderada(est, pesos, redacao, bonusPct);
  if (!faixa) return null;
  const m = minimosNaEstimativa(est, minimos);
  return { faixa, sit: situacaoDaFaixa(faixa, corte), barraCerto: m.certo, barraPossivel: m.possivel };
}
