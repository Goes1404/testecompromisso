/**
 * Testes do SISU (calculadora e importação da secretaria).
 * `npx tsx scripts/test-sisu.ts`
 *
 * O que está sob teste: a nota que o aluno vê (média ponderada, bônus, melhor
 * edição do ENEM, mínimo e redação zerada) e a leitura da planilha que a
 * secretaria cola. Planilha mal lida vira nota de corte errada na tela do aluno,
 * então cada recusa tem teste.
 */
import {
  numeroDe, notaValida, notaPonderada, minimosNaoAtendidos, melhorEdicao, situacao, variacaoDoCorte,
  textoDeBusca, palavrasDaBusca, modalidadeNormalizada, lerOfertas, lerCortes, rotuloDaData, ehDeEdicaoAnterior, ehDataISO,
  hojeEmBrasilia, MODELO_DE_OFERTAS, MODELO_DE_CORTES, type Notas, type Pesos, type Minimos,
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

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
