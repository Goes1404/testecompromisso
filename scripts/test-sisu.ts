/**
 * Testes do SISU (calculadora e importação da secretaria).
 * `npx tsx scripts/test-sisu.ts`
 *
 * O que está sob teste: a nota que o aluno vê (média ponderada, bônus, melhor
 * edição do ENEM, mínimo e redação zerada) e a leitura da planilha que a
 * secretaria cola. Planilha mal lida vira nota de corte errada na tela do aluno,
 * então cada recusa tem teste.
 */
import { procedenciaDoCurso } from "../src/components/sisu/comum";
import {
  EDICAO_ATUAL, numeroDe, notaValida, notaPonderada, minimosNaoAtendidos, melhorEdicao, situacao, variacaoDoCorte,
  textoDeBusca, palavrasDaBusca, modalidadeNormalizada, lerOfertas, lerCortes, rotuloDaData, ehDeEdicaoAnterior, ehDataISO,
  hojeEmBrasilia, MODELO_DE_OFERTAS, MODELO_DE_CORTES, lerCortesAnuais, tendenciaDoCorte, MODELO_DE_CORTES_ANUAIS,
  caminhosParaOCorte, tipoDaPlanilha, colunasDaPlanilha, ORDEM_DE_ENVIO, estadoDoPrazo, textoDoPrazo, PRAZOS_DO_SISU, type Notas, type Pesos, type Minimos,
  casaComABusca, regiaoDaUf, REGIOES, sugestoesDeCurso, ufsDaRegiao, casaComASituacao,
} from "../src/lib/sisu";

let falhas = 0;
const eq = (nome: string, obtido: unknown, esperado: unknown) => {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${ok ? "" : ` → obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
};

const notas: Notas = { ling: 600, ch: 700, cn: 500, mat: 800, red: 900 };
const pesosIguais: Pesos = { ling: 1, ch: 1, cn: 1, mat: 1, red: 1 };
const semMinimos: Minimos = { ling: null, ch: null, cn: null, mat: null, red: null };

/* ─── números ─── */
eq("vírgula decimal", numeroDe("685,4"), 685.4);
eq("ponto decimal", numeroDe("685.4"), 685.4);
eq("milhar com ponto e vírgula decimal", numeroDe("1.000,00"), 1000);
eq("texto não é número", numeroDe("abc"), null);
eq("vazio não é número", numeroDe(""), null);
eq("nota acima de 1000 recusada", notaValida("1000,5"), null);
eq("nota negativa recusada", notaValida("-1"), null);
eq("nota 0 é válida (prova em branco existe)", notaValida("0"), 0);

/* ─── conta ─── */
eq("pesos iguais = média simples", notaPonderada(notas, pesosIguais), 700);
// (1800 + 2100 + 1500 + 2400 + 1800) / 14 = 685,714…
eq("pesos 3,3,3,3,2", notaPonderada(notas, { ling: 3, ch: 3, cn: 3, mat: 3, red: 2 }), 685.71);
eq("bônus de 10% multiplica a média", notaPonderada(notas, pesosIguais, 10), 770);
eq("bônus negativo é ignorado", notaPonderada(notas, pesosIguais, -5), 700);
eq("todos os pesos zero → sem conta", notaPonderada(notas, { ling: 0, ch: 0, cn: 0, mat: 0, red: 0 }), null);
eq("falta nota → sem conta", notaPonderada({ ...notas, mat: NaN }, pesosIguais), null);
eq("peso zero numa área ignora a área", notaPonderada(notas, { ling: 0, ch: 0, cn: 0, mat: 1, red: 0 }), 800);

/* ─── mínimos e redação zerada ─── */
eq("sem mínimos, nada barra", minimosNaoAtendidos(notas, semMinimos), []);
eq("mínimo de matemática 850 barra 800", minimosNaoAtendidos(notas, { ...semMinimos, mat: 850 }), ["mat"]);
eq("nota igual ao mínimo passa", minimosNaoAtendidos(notas, { ...semMinimos, mat: 800 }), []);
eq("redação zerada barra mesmo sem mínimo", minimosNaoAtendidos({ ...notas, red: 0 }, semMinimos), ["red"]);

/* ─── melhor edição do ENEM ─── */
const e2024: Notas = { ling: 500, ch: 500, cn: 500, mat: 500, red: 500 };
const e2025: Notas = { ling: 700, ch: 700, cn: 700, mat: 700, red: 700 };
eq("escolhe a maior média entre as edições", melhorEdicao([{ ano: 2024, notas: e2024 }, { ano: 2025, notas: e2025 }], pesosIguais, 0, semMinimos)?.ano, 2025);
eq("sem edição nenhuma → null", melhorEdicao([], pesosIguais, 0, semMinimos), null);
eq("edição barrada pelo mínimo perde para a que atinge",
  melhorEdicao([{ ano: 2025, notas: { ...e2025, mat: 400 } }, { ano: 2024, notas: { ...e2024, mat: 600 } }], pesosIguais, 0, { ...semMinimos, mat: 600 })?.ano, 2024);
const barrada = melhorEdicao([{ ano: 2025, notas: { ...e2025, mat: 400 } }], pesosIguais, 0, { ...semMinimos, mat: 600 });
eq("se nenhuma atinge, devolve a melhor marcada como barrada", barrada?.barradoEm, ["mat"]);

/* ─── faixa em relação ao corte ─── */
eq("20 acima = folga", situacao(820, 800).faixa, "folga");
eq("19,99 acima = dentro, com pouca folga", situacao(819.99, 800).faixa, "dentro");
eq("igual ao corte = dentro", situacao(800, 800).faixa, "dentro");
eq("até 20 abaixo = quase", situacao(780, 800).faixa, "quase");
eq("mais de 20 abaixo = longe", situacao(779, 800).faixa, "longe");
eq("sem corte não inventa faixa", situacao(800, null).faixa, "sem_corte");
eq("diferença com duas casas", situacao(810.555, 800).diferenca, 10.56);
eq("variação do corte", variacaoDoCorte([{ data: "2027-01-20", nota: 800 }, { data: "2027-01-19", nota: 790 }, { data: "2027-01-21", nota: 805.5 }]), { delta: 15.5, desde: "2027-01-19" });
eq("uma leitura só não tem variação", variacaoDoCorte([{ data: "2027-01-19", nota: 790 }]), null);

/* ─── busca ─── */
eq("texto de busca tira acento e símbolo", textoDeBusca("Engenharia Elétrica", "USP", "São Paulo"), "engenharia eletrica usp sao paulo");
eq("palavras da busca ignoram '%' e vírgula", palavrasDaBusca("medicina, (usp) %"), ["medicina", "usp"]);
eq("palavra de 1 letra é descartada", palavrasDaBusca("a b medicina"), ["medicina"]);
eq("modalidade 'ampla concorrência' vira AC", modalidadeNormalizada("Ampla Concorrência"), "AC");
eq("modalidade em minúscula sobe", modalidadeNormalizada(" l1 "), "L1");

/* ─── datas ─── */
eq("rótulo da data pelas partes", rotuloDaData("2027-01-20"), "20/01");
eq("data da edição atual não leva ano", rotuloDaData("2027-01-20", 2027), "20/01");
eq("data de outro ano leva o ano", rotuloDaData("2026-01-23", 2027), "23/01/2026");
eq("corte de janeiro de 2026 é de edição anterior", ehDeEdicaoAnterior("2026-01-23", 2027), true);
eq("corte de 2027 não é de edição anterior", ehDeEdicaoAnterior("2027-01-20", 2027), false);
eq("data inexistente", ehDataISO("2027-02-30"), false);
eq("hoje em Brasília: 21h ainda é o mesmo dia", hojeEmBrasilia(new Date("2027-01-20T00:30:00Z")), "2027-01-19");

/* ─── planilha de cursos ─── */
const modelo = lerOfertas(MODELO_DE_OFERTAS);
eq("o modelo de cursos é lido sem erro", modelo.erros, []);
eq("o modelo traz 1 curso com os pesos", modelo.ofertas[0]?.pesos, { ling: 3, ch: 3, cn: 3, mat: 3, red: 2 });
eq("busca do curso", modelo.ofertas[0]?.busca, "medicina universidade federal de exemplo ufex sao paulo sp");

const cabecalho = "codigo;instituicao;curso;peso_ling;peso_ch;peso_cn;peso_mat;peso_red;uf;bonus_pct;min_red";
const ruim = lerOfertas([
  cabecalho,
  "1;USP;Direito;3;3;2;2;3;SP;;",
  "1;USP;Direito de novo;3;3;2;2;3;SP;;",
  "2;USP;Física;0;0;0;0;0;SP;;",
  "3;USP;Letras;3;3;x;2;3;SP;;",
  "4;USP;Letras;3;3;2;2;3;XX;;",
  "5;USP;Letras;3;3;2;2;3;SP;150;",
  "6;USP;Letras;3;3;2;2;3;SP;10%;500",
  ";USP;Sem código;1;1;1;1;1;SP;;",
].join("\n"));
eq("só as linhas boas entram", ruim.ofertas.map((o) => o.codigo), ["1", "6"]);
eq("código repetido é recusado", ruim.erros.find((e) => e.linha === 3)?.motivo, "O código 1 aparece duas vezes.");
eq("pesos todos zero recusados", ruim.erros.find((e) => e.linha === 4)?.motivo, "Todos os pesos são zero.");
eq("peso ilegível recusado", ruim.erros.find((e) => e.linha === 5)?.motivo, "Peso de Ciências da Natureza inválido.");
eq("UF inexistente recusada", ruim.erros.find((e) => e.linha === 6)?.motivo, 'UF "XX" não existe.');
eq("bônus acima de 100 recusado", ruim.erros.find((e) => e.linha === 7)?.motivo, "Bônus inválido (use 0 a 100).");
eq("bônus com % e mínimo da redação", [ruim.ofertas[1]?.bonus_pct, ruim.ofertas[1]?.minimos.red], [10, 500]);
eq("linha sem código recusada", ruim.erros.find((e) => e.linha === 9)?.motivo, "Falta código, instituição ou curso.");
eq("faltando coluna obrigatória", lerOfertas("codigo;curso\n1;x").faltando.includes("peso_ling"), true);
eq("colado do Excel (tabulação)", lerOfertas("código\tuniversidade\tnome do curso\tpeso linguagens\tpeso ch\tpeso cn\tpeso matemática\tpeso redação\n7\tUNESP\tBiologia\t2\t2\t3\t2\t2").ofertas.length, 1);
eq("cabeçalho com acento e BOM", lerOfertas("\uFEFFcódigo;instituição;curso;peso_ling;peso_ch;peso_cn;peso_mat;peso_red\n8;UFABC;Física;1;1;1;1;1").ofertas.length, 1);
eq("texto vazio avisa", lerOfertas("").erros[0]?.motivo, "Nada foi colado.");

/* ─── planilha de cortes ─── */
const hoje = "2027-01-20";
const cortes = lerCortes(MODELO_DE_CORTES, hoje, hoje);
eq("o modelo de cortes é lido sem erro", cortes.erros, []);
eq("o modelo traz 2 modalidades com a data padrão", cortes.cortes.map((c) => [c.modalidade, c.nota_corte, c.data]), [["AC", 812.35, hoje], ["L1", 745.1, hoje]]);
const cortesRuins = lerCortes([
  "codigo;modalidade;nota_corte;vagas;data",
  "1;AC;800,5;10;",
  "1;AC;801;10;",
  "1;ampla concorrência;802;10;19/01/2027",
  "2;AC;0;;",
  "3;AC;1200;;",
  "4;AC;700;;2027-01-25",
  "5;AC;700;2,5;",
  ";AC;700;;",
  "6;AC;700;;2027-13-40",
].join("\n"), hoje, hoje);
eq("só as linhas boas entram (cortes)", cortesRuins.cortes.map((c) => [c.codigo, c.data]), [["1", hoje], ["1", "2027-01-19"]]);
eq("mesma data repetida é recusada", cortesRuins.erros.find((e) => e.linha === 3)?.motivo, "1 / AC aparece duas vezes na mesma data.");
eq("'ampla concorrência' + data BR vira AC em 19/01", cortesRuins.cortes[1]?.modalidade, "AC");
eq("corte 0 recusado", cortesRuins.erros.find((e) => e.linha === 5)?.motivo, "Nota de corte inválida (use 0,01 a 1000).");
eq("corte acima de 1000 recusado", cortesRuins.erros.find((e) => e.linha === 6)?.motivo, "Nota de corte inválida (use 0,01 a 1000).");
eq("data no futuro recusada", cortesRuins.erros.find((e) => e.linha === 7)?.motivo, "Data no futuro.");
eq("vagas fracionadas recusadas", cortesRuins.erros.find((e) => e.linha === 8)?.motivo, "Vagas inválidas.");
eq("data impossível recusada", cortesRuins.erros.find((e) => e.linha === 10)?.motivo, 'Data "2027-13-40" inválida.');
eq("sem modalidade, vale ampla concorrência", lerCortes("codigo;nota_corte\n9;700", hoje, hoje).cortes[0]?.modalidade, "AC");

/* ─── cortes anuais e tendência ─── */
const hojeT = "2026-12-24";
const anuais = lerCortesAnuais("codigo;modalidade;ano;nota_corte;vagas\nms-1;AC;2025;801,20;40\nms-1;AC;2026;812,35;40\nms-1;AC;2026;1;1\nms-1;AC;2027;800;10\nms-2;;2024;0;5\nms-3;AC;1999;700;5\nms-4;AC;2024;700;-3\n", hojeT);
eq("cortes anuais válidos", anuais.cortes.map((c) => [c.codigo, c.modalidade, c.ano, c.nota_corte, c.vagas]), [["ms-1", "AC", 2025, 801.2, 40], ["ms-1", "AC", 2026, 812.35, 40]]);
eq("mesmo curso, modalidade e ano duas vezes é recusado", anuais.erros.find((e) => e.linha === 4)?.motivo, "ms-1 / AC aparece duas vezes em 2026.");
eq("corte final de edição futura é recusado", anuais.erros.find((e) => e.linha === 5)?.motivo, "O corte final de 2027 ainda não existe.");
eq("corte 0 recusado", anuais.erros.find((e) => e.linha === 6)?.motivo, "Nota de corte inválida (use 0,01 a 1000).");
eq("ano muito antigo recusado", anuais.erros.find((e) => e.linha === 7)?.motivo, 'Ano "1999" inválido.');
eq("vagas negativas recusadas", anuais.erros.find((e) => e.linha === 8)?.motivo, "Vagas inválidas.");
eq("coluna 'edicao' vale como 'ano'", lerCortesAnuais("codigo;edicao;nota\nx;2025;700", hojeT).cortes[0]?.ano, 2025);
eq("faltando coluna obrigatória", lerCortesAnuais("codigo;nota_corte\nx;700", hojeT).faltando, ["ano"]);
eq("modelo de cortes anuais é lido sem erro", lerCortesAnuais(MODELO_DE_CORTES_ANUAIS, hojeT).erros.length, 0);
const serie = [{ ano: 2022, nota: 629 }, { ano: 2023, nota: 633 }, { ano: 2024, nota: 638 }, { ano: 2025, nota: 642 }];
eq("tendência subindo", tendenciaDoCorte(serie)?.direcao, "subindo");
eq("tendência: variação", tendenciaDoCorte(serie)?.delta, 13);
eq("tendência: texto com o intervalo", tendenciaDoCorte(serie)?.texto, "O corte subiu 13,00 pontos entre 2022 e 2025.");
eq("tendência caindo", tendenciaDoCorte([{ ano: 2024, nota: 700 }, { ano: 2025, nota: 680.5 }])?.texto, "O corte caiu 19,50 pontos entre 2024 e 2025.");
eq("até 5 pontos é estável", tendenciaDoCorte([{ ano: 2024, nota: 700 }, { ano: 2025, nota: 703.99 }])?.direcao, "estavel");
eq("5 pontos já é movimento", tendenciaDoCorte([{ ano: 2024, nota: 700 }, { ano: 2025, nota: 705 }])?.direcao, "subindo");
eq("um ponto só não faz tendência", tendenciaDoCorte([{ ano: 2025, nota: 700 }]), null);
eq("sem série não faz tendência", tendenciaDoCorte([]), null);
eq("ano faltando não é inventado: o intervalo é o real", tendenciaDoCorte([{ ano: 2021, nota: 600 }, { ano: 2025, nota: 650 }])?.texto, "O corte subiu 50,00 pontos entre 2021 e 2025.");
eq("só as últimas 5 edições", tendenciaDoCorte(Array.from({ length: 8 }, (_, i) => ({ ano: 2019 + i, nota: 600 + i * 10 })))?.pontos.map((p) => p.ano), [2022, 2023, 2024, 2025, 2026]);
eq("série fora de ordem é ordenada", tendenciaDoCorte([{ ano: 2025, nota: 650 }, { ano: 2023, nota: 640 }])?.de, 2023);
eq("nota 0 ou inválida fica fora da série", tendenciaDoCorte([{ ano: 2023, nota: 0 }, { ano: 2024, nota: 700 }, { ano: 2025, nota: 710 }])?.de, 2024);

/* ─── procedência (fonte e data da coleta) ─── */
const comFonte = lerCortesAnuais("codigo;modalidade;ano;nota_corte;fonte;coletado_em\nms-1;AC;2025;700;MeuSISU;24/12/2026\nms-2;AC;2025;710;;\nms-3;AC;2025;720;MeuSISU;2027-03-01\nms-4;AC;2025;730;MeuSISU;ontem\n", "2026-12-24");
eq("fonte e data da coleta são lidas (data BR vira ISO)", [comFonte.cortes[0]?.fonte, comFonte.cortes[0]?.coletado_em], ["MeuSISU", "2026-12-24"]);
eq("fonte vazia vira null", [comFonte.cortes[1]?.fonte, comFonte.cortes[1]?.coletado_em], [null, null]);
eq("coleta no futuro é recusada", comFonte.erros.find((e) => e.linha === 4)?.motivo, "Data da coleta no futuro.");
eq("data de coleta ilegível é recusada", comFonte.erros.find((e) => e.linha === 5)?.motivo, 'Data da coleta "ontem" inválida.');
eq("planilha com a coluna fonte é marcada com procedência", comFonte.procedencia, true);
eq("planilha sem as colunas não grava procedência", lerCortesAnuais(MODELO_DE_CORTES_ANUAIS, "2026-12-24").procedencia, false);
eq("cortes diários também aceitam fonte", lerCortes("codigo;nota_corte;fonte\nx;700;MeuSISU", "2026-01-19", "2026-12-24").cortes[0]?.fonte, "MeuSISU");
const ofSp = lerOfertas("codigo;instituicao;curso;peso_ling;peso_ch;peso_cn;peso_mat;peso_red;pesos_de_edicao;fonte\nms-1;UFABC;BCT;1;1;1,5;1,5;1;2026;MeuSISU\nms-2;UFABC;BCT2;1;1;1;1;1;2031;MeuSISU\nms-3;UFABC;BCT3;1;1;1;1;1;;", "2026-12-24");
eq("edição dos pesos é lida", [ofSp.ofertas[0]?.pesos_de_edicao, ofSp.ofertas[0]?.fonte], [2026, "MeuSISU"]);
eq("edição dos pesos no futuro é recusada", ofSp.erros.find((e) => e.linha === 3)?.motivo, 'Edição dos pesos "2031" inválida.');
eq("edição dos pesos vazia fica null", ofSp.ofertas.find((o) => o.codigo === "ms-3")?.pesos_de_edicao, null);
eq("cursos sem as colunas continuam valendo", lerOfertas(MODELO_DE_OFERTAS, "2026-12-24").procedencia, false);

/* ─── e se a minha nota fosse diferente? ─── */
{
  const notas: Notas = { ling: 600, ch: 600, cn: 600, mat: 600, red: 600 };
  const pesos: Pesos = { ling: 1, ch: 1, cn: 1, mat: 3, red: 2 }; // soma 8
  const r = caminhosParaOCorte(notas, pesos, 0, 620);
  eq("falta = corte − nota do curso", r?.falta, 20);
  // 20 pontos no curso = 20 × 8 / 3 = 53,33 só em Matemática; 160 só em Linguagens
  eq("área de peso maior pede menos pontos", r?.caminhos.map((c) => [c.area, c.pontos]), [["mat", 53.33], ["red", 80], ["ling", 160], ["ch", 160], ["cn", 160]]);
  eq("já acima do corte: nada falta", caminhosParaOCorte(notas, pesos, 0, 590), { falta: 0, caminhos: [] });
  eq("bônus reduz o que falta pedir de cada área", caminhosParaOCorte(notas, { ...pesos, mat: 1, red: 1, ling: 1, ch: 1, cn: 1 }, 10, 700)?.falta, 40);
  eq("área que passaria de 1000 fica de fora", caminhosParaOCorte({ ...notas, mat: 990 }, pesos, 0, 650)?.caminhos.some((c) => c.area === "mat"), false);
  eq("peso zero não vira caminho", caminhosParaOCorte(notas, { ...pesos, ling: 0 }, 0, 620)?.caminhos.some((c) => c.area === "ling"), false);
  eq("pesos inválidos: sem conta", caminhosParaOCorte(notas, { ling: 0, ch: 0, cn: 0, mat: 0, red: 0 }, 0, 620), null);
}

/* ─── prazos ─── */
{
  const insc = PRAZOS_DO_SISU.find((p) => p.id === "inscricao")!;
  eq("antes: conta dias por data", estadoDoPrazo(insc, "2027-01-10"), { estado: "futuro", dias: 9 });
  eq("véspera: amanhã", textoDoPrazo(insc, "2027-01-18"), "Amanhã");
  eq("primeiro dia: em andamento", estadoDoPrazo(insc, "2027-01-19"), { estado: "agora", dias: 4 });
  eq("último dia vale o dia inteiro", textoDoPrazo(insc, "2027-01-23"), "Último dia");
  eq("passou", textoDoPrazo(insc, "2027-01-25"), "Já passou (há 2 dias)");
  const notasEnem = PRAZOS_DO_SISU.find((p) => p.id === "notas")!;
  eq("dia único: é hoje", textoDoPrazo(notasEnem, "2027-01-18"), "É hoje");
  eq("faltando muitos dias", textoDoPrazo(notasEnem, "2026-12-24"), "Faltam 25 dias");
  eq("virada de mês e de ano", estadoDoPrazo(notasEnem, "2026-12-31").dias, 18);
  eq("datas em ordem cronológica", PRAZOS_DO_SISU.every((p, i, l) => i === 0 || l[i - 1].inicio <= p.inicio), true);
}

/* ─── procedência do curso (aviso na tela) ─── */
{
  eq("sem procedência: nenhum aviso", procedenciaDoCurso({}), []);
  eq("pesos de 2026 numa edição 2027: aviso provisório + fonte com data",
    procedenciaDoCurso({ pesos_de_edicao: 2026, fonte: "MeuSISU", coletado_em: "2026-12-24" }).length, 2);
  eq("pesos da edição atual não ganham aviso de provisório",
    procedenciaDoCurso({ pesos_de_edicao: EDICAO_ATUAL, fonte: null, coletado_em: null }), []);
  eq("o aviso de pesos cita o ano e o edital", procedenciaDoCurso({ pesos_de_edicao: 2026 })[0], `Pesos de 2026: confirme no edital de ${EDICAO_ATUAL}.`);
  eq("fonte sem data não inventa data", procedenciaDoCurso({ fonte: "MeuSISU" }), ["Fonte: MeuSISU."]);
}

/* ─── vários arquivos de uma vez: o tipo sai do cabeçalho ─── */
{
  eq("cursos: tem os pesos", tipoDaPlanilha(MODELO_DE_OFERTAS), "ofertas");
  eq("cortes do dia: nota_corte e sem ano", tipoDaPlanilha(MODELO_DE_CORTES), "cortes");
  eq("cortes anuais: nota_corte com ano", tipoDaPlanilha(MODELO_DE_CORTES_ANUAIS), "cortes_anuais");
  eq("os 5 CSVs de SP: cabeçalho real dos cortes do dia", tipoDaPlanilha("codigo;modalidade;nota_corte;vagas;data;fonte;coletado_em\nms-1;AC;700,1;10;2026-01-19;MeuSISU;2026-12-24"), "cortes");
  eq("os 5 CSVs de SP: cabeçalho real dos anuais", tipoDaPlanilha("codigo;modalidade;ano;nota_corte;vagas;fonte;coletado_em\nms-1;AC;2025;700,1;10;MeuSISU;2026-12-24"), "cortes_anuais");
  eq("BOM e linhas em branco antes do cabeçalho", tipoDaPlanilha("\uFEFF\n\ncodigo;nota_corte\nms-1;700"), "cortes");
  eq("tabulação (colado do Excel)", tipoDaPlanilha("codigo\tano\tnota_corte\nms-1\t2025\t700"), "cortes_anuais");
  eq("planilha sem pista: não adivinha", tipoDaPlanilha("nome;idade\nana;17"), null);
  eq("texto vazio: não adivinha", tipoDaPlanilha(""), null);
  eq("colunas normalizadas (alias)", colunasDaPlanilha("Código do curso;Nota de corte")[0], "codigo");
  eq("ordem de envio: cursos, depois cortes do dia, depois anuais",
    (["cortes_anuais", "ofertas", "cortes"] as const).slice().sort((a, b) => ORDEM_DE_ENVIO[a] - ORDEM_DE_ENVIO[b]), ["ofertas", "cortes", "cortes_anuais"]);
}

/* ─── região, sugestões de curso e busca do mapa ─── */
{
  const todas = Object.values(REGIOES).flat();
  eq("as cinco regiões cobrem os 27 estados, sem repetir", [todas.length, new Set(todas).size], [27, 27]);
  eq("região de SP e de AM", [regiaoDaUf("SP"), regiaoDaUf("AM")], ["Sudeste", "Norte"]);
  eq("estado desconhecido não tem região", regiaoDaUf("XX"), null);
  eq("região vazia = todos os estados", ufsDaRegiao("").length, 27);
  eq("região do Sul tem 3 estados", ufsDaRegiao("Sul"), ["PR", "RS", "SC"]);
}
{
  const nomes = ["Engenharia de Software", "Engenharia Civil", "Direito", "Engenharia de Software", "Enfermagem"];
  eq("digitar só o começo acha o curso", sugestoesDeCurso(nomes, "eng"), ["Engenharia Civil", "Engenharia de Software"]);
  eq("palavras fora de ordem e pela metade", sugestoesDeCurso(nomes, "sof eng"), ["Engenharia de Software"]);
  eq("sem repetir o mesmo nome", sugestoesDeCurso(nomes, "software"), ["Engenharia de Software"]);
  eq("termo de uma letra não sugere nada", sugestoesDeCurso(nomes, "e"), []);
  eq("acento não atrapalha", sugestoesDeCurso(["Psicologia"], "psicolog"), ["Psicologia"]);
  eq("limite de sugestões", sugestoesDeCurso(Array.from({ length: 20 }, (_, i) => `Curso ${i}`), "curso", 8).length, 8);
}
{
  eq("busca vazia casa com tudo", casaComABusca("engenharia civil", ""), true);
  eq("palavras da busca precisam estar no texto", casaComABusca("engenharia de software ufabc", "software ufabc"), true);
  eq("uma palavra que falta derruba a oferta", casaComABusca("engenharia civil", "civil direito"), false);
  eq("oferta sem texto de busca não casa", casaComABusca(null, "engenharia"), false);
}

/* ─── filtro por situação (passo / não passo) ─── */
{
  eq("'todas' deixa passar tudo, até quem não tem nota", [casaComASituacao("longe", "todas"), casaComASituacao(null, "todas")], [true, true]);
  eq("passo: com folga e apertado", ["folga", "dentro", "quase", "longe", "sem_corte"].map((f) => casaComASituacao(f as "folga", "passo")), [true, true, false, false, false]);
  eq("não passo: abaixo do corte (quase lá e longe)", ["folga", "dentro", "quase", "longe", "sem_corte"].map((f) => casaComASituacao(f as "folga", "nao_passo")), [false, false, true, true, false]);
  eq("sem corte: só quando não há corte para comparar", casaComASituacao("sem_corte", "sem_corte") && !casaComASituacao("folga", "sem_corte"), true);
  eq("sem nota nenhuma não entra em passo nem em não passo", [casaComASituacao(null, "passo"), casaComASituacao(null, "nao_passo")], [false, false]);
}

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
