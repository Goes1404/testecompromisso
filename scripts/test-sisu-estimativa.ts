/**
 * Testes da nota estimada por acertos (SISU).
 * `npx tsx scripts/test-sisu-estimativa.ts`
 *
 * Tabelas SINTÉTICAS: aqui se prova a conta (média, variância, faixa, situação), não a calibração —
 * a calibração contra os microdados reais do INEP é `scripts/validar-estimativa.py`.
 */
import {
  estimarNotas, estimativaParaCurso, faixaPonderada, formDeAcertos, infoDeAcertosDoForm, linhaDeAcertos, minimosNaEstimativa, situacaoDaFaixa, validarAcertos, Z80,
  type TabelaDeAcertos,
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

/* ─── formulário e banco ─── */
eq("área: lê os quatro campos", infoDeAcertosDoForm("area", { ling: "30", ch: "28", cn: "20", mat: "15" }), { info: { nivel: "area", ling: 30, ch: 28, cn: 20, mat: 15 } });
eq("dia: lê os dois campos", infoDeAcertosDoForm("dia", { d1: "58", d2: "35" }), { info: { nivel: "dia", d1: 58, d2: 35 } });
eq("total: lê o campo", infoDeAcertosDoForm("total", { total: " 93 " }), { info: { nivel: "total", total: 93 } });
eq("campo vazio é recusado com o nome do campo", infoDeAcertosDoForm("area", { ling: "30", ch: "", cn: "20", mat: "15" }), { erro: "Ciências Humanas: digite o número de acertos (inteiro, de 0 a 45)." });
eq("vírgula e ponto não valem (acerto é contagem)", "erro" in infoDeAcertosDoForm("total", { total: "93,5" }) && "erro" in infoDeAcertosDoForm("total", { total: "93.5" }), true);
eq("sinal negativo é recusado", "erro" in infoDeAcertosDoForm("total", { total: "-3" }), true);
eq("acima do máximo da área é recusado", infoDeAcertosDoForm("area", { ling: "46", ch: "1", cn: "1", mat: "1" }), { erro: "Linguagens: no máximo 45 acertos." });
eq("total acima de 180 é recusado", infoDeAcertosDoForm("total", { total: "181" }), { erro: "Total de acertos: no máximo 180 acertos." });
eq("texto qualquer é recusado", "erro" in infoDeAcertosDoForm("dia", { d1: "abc", d2: "3" }), true);
eq("zero acertos vale", infoDeAcertosDoForm("total", { total: "0" }), { info: { nivel: "total", total: 0 } });
const ordenada = (o: object) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
eq("linha do banco: só as colunas do nível", ordenada(linhaDeAcertos({ nivel: "dia", d1: 58, d2: 35 })),
  ordenada({ nivel: "dia", ac_ling: null, ac_ch: null, ac_cn: null, ac_mat: null, ac_dia1: 58, ac_dia2: 35, ac_total: null }));
eq("linha do banco por área", ordenada(linhaDeAcertos({ nivel: "area", ling: 1, ch: 2, cn: 3, mat: 4 })),
  ordenada({ nivel: "area", ac_ling: 1, ac_ch: 2, ac_cn: 3, ac_mat: 4, ac_dia1: null, ac_dia2: null, ac_total: null }));
for (const info of [{ nivel: "area", ling: 30, ch: 28, cn: 20, mat: 15 }, { nivel: "dia", d1: 58, d2: 35 }, { nivel: "total", total: 93 }] as const) {
  const { modo, campos } = formDeAcertos(linhaDeAcertos(info));
  eq(`ida e volta do banco (${info.nivel})`, infoDeAcertosDoForm(modo, campos), { info });
}

/* ─── tudo junto, por curso ─── */
{
  const tab: TabelaDeAcertos = { versao: 1, anos: [2024], rhoDia: 0, rhoArea: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]],
    area: { ling: [[600, 30]], ch: [[700, 40]], cn: [[500, 20]], mat: [[800, 50]] } as unknown as TabelaDeAcertos["area"], dia: { d1: [], d2: [] }, total: [] };
  const e = estimarNotas({ nivel: "area", ling: 0, ch: 0, cn: 0, mat: 0 }, tab);
  const pesos1: Pesos = { ling: 1, ch: 1, cn: 1, mat: 1, red: 1 };
  const r = e && estimativaParaCurso(e, pesos1, { ling: 700, ch: null, cn: null, mat: null, red: null }, 0, 800, 650);
  eq("por curso: devolve faixa, situação e mínimos", r && [r.faixa.medio, r.sit.faixa, r.barraCerto, r.barraPossivel], [680, "dentro", ["ling"], []]);
  eq("por curso: redação inválida não inventa faixa", e && estimativaParaCurso(e, pesos1, { ling: null, ch: null, cn: null, mat: null, red: null }, 0, 1200, 650), null);
  eq("por curso: pesos todos zero não inventa faixa", e && estimativaParaCurso(e, { ling: 0, ch: 0, cn: 0, mat: 0, red: 0 }, { ling: null, ch: null, cn: null, mat: null, red: null }, 0, 800, 650), null);
}

/* ─── escala do ano ─── */
{
  const cov0 = [[100, 0, 0, 0], [0, 100, 0, 0], [0, 0, 100, 0], [0, 0, 0, 100]]; // dp 10 por área
  const pesos1: Pesos = { ling: 1, ch: 1, cn: 1, mat: 1, red: 0 };
  // dois anos: um 20 pontos acima (todas as áreas), outro 30 abaixo
  const est = { media: [700, 700, 700, 700], cov: cov0, escala: [[20, 20, 20, 20], [-30, -30, -30, -30]] };
  const f = faixaPonderada(est, pesos1, 0, 0)!;
  // sigma da média de 4 áreas independentes de dp 10 = 5 → ±6,41
  perto("faixa típica não muda com a escala", f.baixo, 700 - 6.41, 0.02);
  perto("extremo baixo = pior ano já visto", f.extremoBaixo, 700 - 6.41 - 30, 0.02);
  perto("extremo alto = melhor ano já visto", f.extremoAlto, 700 + 6.41 + 20, 0.02);
  eq("sem escala na tabela não há extremos", faixaPonderada({ ...est, escala: undefined }, pesos1, 0, 0)?.extremoBaixo, undefined);
  eq("escala malformada é ignorada", faixaPonderada({ ...est, escala: [[1, 2]] }, pesos1, 0, 0)?.extremoBaixo, undefined);
  const semMat = faixaPonderada({ ...est, escala: [[0, 0, 0, -40]] }, { ...pesos1, mat: 0 }, 0, 0)!;
  eq("área de peso zero não desloca a nota do curso", semMat.extremoBaixo, semMat.baixo);
  // folga só se passar também no pior ano de escala
  eq("folga exige passar no pior ano de escala", situacaoDaFaixa(f, 650).faixa, "dentro");
  eq("sem escala, o mesmo caso seria folga", situacaoDaFaixa({ baixo: f.baixo, medio: f.medio, alto: f.alto }, 650).faixa, "folga");
  eq("folga quando passa até no pior ano", situacaoDaFaixa(f, 600).faixa, "folga");
  eq("longe exige ficar longe até no melhor ano", situacaoDaFaixa(f, 760).faixa, "longe");
  eq("quase se o melhor ano alcança o corte menos a margem", situacaoDaFaixa(f, 745).faixa, "quase");
  eq("o bônus multiplica também os extremos", faixaPonderada(est, pesos1, 0, 10)?.extremoBaixo, Math.round(f.extremoBaixo! * 1.1 * 100) / 100);
  // redação conta no peso mas não desloca: offset = 4 × 10 / 5 = 8; sigma = 20 / 5 = 4 → ±5,13
  perto("a redação não desloca a nota do curso", faixaPonderada({ ...est, escala: [[10, 10, 10, 10]] }, { ...pesos1, red: 1 }, 700, 0)?.extremoAlto, 700 + 5.13 + 8, 0.02);
}

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
