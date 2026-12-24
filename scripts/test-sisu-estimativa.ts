/**
 * Testes da nota estimada por acertos (SISU).
 * `npx tsx scripts/test-sisu-estimativa.ts`
 *
 * Tabelas SINTÉTICAS: aqui se prova a conta (média, variância, faixa, situação), não a calibração —
 * a calibração contra os microdados reais do INEP é `scripts/validar-estimativa.py`.
 */
import {
  estimarNotas, faixaPonderada, minimosNaEstimativa, situacaoDaFaixa, validarAcertos, Z80, type TabelaDeAcertos,
} from "../src/lib/sisu-estimativa";
import type { Minimos, Pesos } from "../src/lib/sisu";

let falhas = 0;
const eq = (nome: string, obtido: unknown, esperado: unknown) => {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${ok ? "" : ` → obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
};
const perto = (nome: string, obtido: number | undefined, esperado: number, tol = 0.011) => {
  const ok = obtido !== undefined && Math.abs(obtido - esperado) <= tol;
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${ok ? "" : ` → obtido ${obtido}, esperado ${esperado}`}`);
};

const nulos = (n: number) => Array.from({ length: n }, () => null);
function tabela(rhoArea: number, rhoDia: number): TabelaDeAcertos {
  const ident = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i === j ? 1 : rhoArea)));
  const area = { ling: nulos(46) as (number[] | null)[], ch: nulos(46) as (number[] | null)[], cn: nulos(46) as (number[] | null)[], mat: nulos(46) as (number[] | null)[] };
  area.ling[30] = [600, 40]; area.ch[35] = [700, 40]; area.cn[25] = [650, 40]; area.mat[38] = [750, 40];
  const d1 = nulos(91) as (number[] | null)[]; const d2 = nulos(91) as (number[] | null)[];
  d1[65] = [600, 700, 1600, 800, 1600];     // ling, ch: dp 40, correlação 0,5
  d2[63] = [650, 750, 1600, 0, 1600];
  const total = nulos(181) as (number[] | null)[];
  total[128] = [600, 700, 650, 750, 1600, 0, 0, 0, 1600, 0, 0, 1600, 0, 1600];
  return { versao: 1, anos: [2024, 2025], area: area as TabelaDeAcertos["area"], dia: { d1, d2 }, total, rhoArea: ident, rhoDia };
}
const pesos1: Pesos = { ling: 1, ch: 1, cn: 1, mat: 1, red: 1 };
const AREA = { nivel: "area", ling: 30, ch: 35, cn: 25, mat: 38 } as const;

/* ─── validação do que o aluno digita ─── */
eq("acertos por área válidos", validarAcertos(AREA), null);
eq("área acima de 45 recusada", validarAcertos({ ...AREA, mat: 46 }) !== null, true);
eq("decimal recusado", validarAcertos({ ...AREA, ling: 30.5 }) !== null, true);
eq("negativo recusado", validarAcertos({ nivel: "total", total: -1 }) !== null, true);
eq("total acima de 180 recusado", validarAcertos({ nivel: "total", total: 181 }) !== null, true);
eq("dia acima de 90 recusado", validarAcertos({ nivel: "dia", d1: 91, d2: 10 }) !== null, true);
eq("total 180 vale", validarAcertos({ nivel: "total", total: 180 }), null);

/* ─── faixa: contas feitas à mão ─── */
// 4 áreas independentes, dp 40, redação 800, pesos 1: média 700; dp = √(4·1600)/5 = 16
const indep = estimarNotas(AREA, tabela(0, 0));
const f0 = faixaPonderada(indep!, pesos1, 800);
perto("média ponderada (independentes)", f0?.medio, 700);
perto("faixa baixa (independentes)", f0?.baixo, 700 - Z80 * 16);
perto("faixa alta (independentes)", f0?.alto, 700 + Z80 * 16);
// correlação 1: dp = (4·40)/5 = 32 → faixa mais larga
const corr = faixaPonderada(estimarNotas(AREA, tabela(1, 0))!, pesos1, 800);
perto("correlação alta alarga a faixa", corr!.alto - corr!.baixo, 2 * Z80 * 32);
eq("correlação maior nunca estreita", corr!.alto - corr!.baixo > f0!.alto - f0!.baixo, true);
// pesos 2 em matemática e redação, bônus 10%
const f2 = faixaPonderada(indep!, { ling: 1, ch: 1, cn: 1, mat: 2, red: 2 }, 800, 10);
perto("peso 2 em mat e red + bônus 10%", f2?.medio, ((600 + 700 + 650 + 2 * 750 + 2 * 800) / 7) * 1.1);
eq("pesos zerados não calculam", faixaPonderada(indep!, { ling: 0, ch: 0, cn: 0, mat: 0, red: 0 }, 800), null);
eq("redação fora de 0–1000 não calcula", faixaPonderada(indep!, pesos1, 1200), null);
eq("faixa nunca passa de 1000", faixaPonderada({ media: [990, 990, 990, 990], cov: [[900, 0, 0, 0], [0, 900, 0, 0], [0, 0, 900, 0], [0, 0, 0, 900]] }, pesos1, 1000)!.alto, 1000);

/* ─── por dia e por total ─── */
const dia = estimarNotas({ nivel: "dia", d1: 65, d2: 63 }, tabela(0, 0.3))!;
eq("dia: médias das 4 áreas", dia.media, [600, 700, 650, 750]);
perto("dia: covariância dentro do dia 1", dia.cov[0][1], 800);
perto("dia: covariância entre dias vem da correlação", dia.cov[0][2], 0.3 * 40 * 40);
const tot = estimarNotas({ nivel: "total", total: 128 }, tabela(0, 0))!;
eq("total: médias", tot.media, [600, 700, 650, 750]);
perto("total: variância da 1ª área", tot.cov[0][0], 1600);
perto("total: simétrica", tot.cov[1][3] - tot.cov[3][1], 0);
eq("célula sem dado devolve null (não inventa)", estimarNotas({ nivel: "total", total: 5 }, tabela(0, 0)), null);
eq("acertos inválidos devolvem null", estimarNotas({ nivel: "total", total: 500 }, tabela(0, 0)), null);

/* ─── situação: "folga" só com a faixa inteira acima do corte ─── */
const f = { baixo: 690, medio: 700, alto: 710 };
eq("faixa inteira 20+ acima = folga", situacaoDaFaixa(f, 660).faixa, "folga");
eq("faixa acima do corte, pouca folga = dentro", situacaoDaFaixa(f, 680).faixa, "dentro");
eq("corte dentro da faixa = depende", situacaoDaFaixa(f, 700).faixa, "depende");
eq("corte no limite de cima ainda depende", situacaoDaFaixa(f, 710).faixa, "depende");
eq("melhor caso 10 abaixo = quase", situacaoDaFaixa(f, 720).faixa, "quase");
eq("melhor caso 50 abaixo = longe", situacaoDaFaixa(f, 760).faixa, "longe");
eq("sem corte", situacaoDaFaixa(f, null).faixa, "sem_corte");

/* ─── mínimos ─── */
const est = { media: [600, 700, 650, 750], cov: [[1600, 0, 0, 0], [0, 1600, 0, 0], [0, 0, 1600, 0], [0, 0, 0, 1600]] };
const mins: Minimos = { ling: 700, ch: 650, cn: 500, mat: null, red: null };
const m = minimosNaEstimativa(est, mins);
eq("barra com certeza quando nem o melhor caso atinge", m.certo, ["ling"]);
// CH: média 700, dp 40 → pior caso 648,7 < mínimo 650: pode barrar, mas não com certeza
eq("pode barrar quando o mínimo cai dentro da faixa", m.possivel, ["ch"]);
eq("mínimo dentro da faixa vira 'possível'", minimosNaEstimativa(est, { ling: 620, ch: null, cn: null, mat: null, red: null }).possivel, ["ling"]);

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
