/**
 * Testes do mapa do SISU: quais alfinetes aparecem e de que cor.
 * `npx tsx scripts/test-sisu-mapa.ts`
 *
 * O que está sob teste: a chave da cidade (tem de bater com o arquivo do IBGE gerado),
 * a regra "nota oficial vale mais que estimativa", a cidade com a melhor faixa, e o que
 * acontece com cidade sem coordenada ou curso sem nota. Errar aqui põe o aluno no lugar
 * errado ou pinta um curso de "com folga" sem ele ser.
 */
import { readFileSync } from "node:fs";
import { alfinetesDasLinhas, chaveDoMunicipio, faixaDaLinha } from "../src/components/sisu/alfinetes";
import type { LinhaDoCurso, EstimativaDoCurso, Oferta } from "../src/components/sisu/comum";
import type { Situacao } from "../src/lib/sisu";

let falhas = 0;
function ok(nome: string, obtido: unknown, esperado: unknown) {
  const passou = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!passou) falhas++;
  console.log(`${passou ? "ok  " : "FALHA"} ${nome}${passou ? "" : `\n     esperado ${JSON.stringify(esperado)}\n     obtido   ${JSON.stringify(obtido)}`}`);
}

const oferta = (id: string, uf: string | null, municipio: string | null, curso: string, sigla = "UFX"): Oferta =>
  ({ id, uf, municipio, curso, sigla, instituicao: `Universidade ${sigla}` } as unknown as Oferta);
const situacaoOficial = (faixa: Situacao["faixa"]): Situacao => ({ faixa, diferenca: 0, texto: faixa }) as Situacao;
const estimativa = (faixa: string): EstimativaDoCurso =>
  ({ faixa: {} as EstimativaDoCurso["faixa"], sit: { faixa, texto: faixa }, barraCerto: [], barraPossivel: [] }) as unknown as EstimativaDoCurso;
const linha = (o: Oferta, sit: Situacao | null, est: EstimativaDoCurso | null = null): LinhaDoCurso =>
  ({ o, melhor: null, corte: null, sit, estimada: est }) as LinhaDoCurso;

const COORDS: Record<string, [number, number]> = {
  "SP|sao carlos": [-21.9199, -47.8662],
  "SP|sao paulo": [-23.647, -46.65],
  "SP|santo andre": [-23.7227, -46.4493],
};
const rotulo = (faixa: string, origem: string) => `${faixa}|${origem}`;

// 1) Chave da cidade: mesma regra do gerador do arquivo.
ok("chave ignora acento, maiúscula e espaços", chaveDoMunicipio("sp", "  São   Carlos "), "SP|sao carlos");
ok("chave com cedilha", chaveDoMunicipio("MG", "Araçuaí"), "MG|aracuai");
ok("sem UF ou sem município não há chave", [chaveDoMunicipio(null, "São Paulo"), chaveDoMunicipio("SP", null)], [null, null]);

// 2) O arquivo público tem as cidades de SP com coordenada plausível.
const arquivo = JSON.parse(readFileSync(new URL("../public/sisu/municipios-coords.json", import.meta.url), "utf8")) as Record<string, [number, number]>;
ok("arquivo do IBGE tem São Carlos/SP", arquivo["SP|sao carlos"] !== undefined, true);
const [lat, lon] = arquivo["SP|sao carlos"] ?? [0, 0];
ok("coordenada de São Carlos cai no interior de SP", lat > -23 && lat < -21 && lon > -49 && lon < -47, true);
ok("arquivo tem mais de 5 mil municípios", Object.keys(arquivo).length > 5000, true);

// 3) Um alfinete por cidade, com a melhor faixa entre os cursos dela.
const linhas: LinhaDoCurso[] = [
  linha(oferta("1", "SP", "São Paulo", "Física", "IFSP"), situacaoOficial("longe")),
  linha(oferta("2", "SP", "São Paulo", "Biomedicina", "UNIFESP"), situacaoOficial("folga")),
  linha(oferta("3", "SP", "São Carlos", "Computação", "UFSCAR"), situacaoOficial("quase")),
];
const alf = alfinetesDasLinhas(linhas, COORDS, rotulo);
ok("duas cidades viram dois alfinetes", alf.length, 2);
const saoPaulo = alf.find((a) => a.cidade === "São Paulo");
ok("São Paulo fica com a melhor faixa (folga)", saoPaulo?.faixa, "folga");
ok("São Paulo lista os dois cursos", saoPaulo?.cursos.map((c) => c.nome), ["Física", "Biomedicina"]);
ok("sigla aparece no cartão", saoPaulo?.cursos.map((c) => c.instituicao), ["IFSP", "UNIFESP"]);

// 4) Nota oficial vale mais que estimativa; a estimativa é rotulada.
const comOficial = alfinetesDasLinhas(
  [linha(oferta("4", "SP", "Santo André", "Engenharia"), situacaoOficial("folga"), estimativa("longe"))],
  COORDS, rotulo,
);
ok("oficial prevalece sobre estimativa", [comOficial[0]?.faixa, comOficial[0]?.cursos[0]?.titulo], ["folga", "folga|oficial"]);
const soEstimativa = alfinetesDasLinhas([linha(oferta("5", "SP", "Santo André", "Direito"), null, estimativa("dentro"))], COORDS, rotulo);
ok("sem oficial usa estimativa e rotula", soEstimativa[0]?.cursos[0]?.titulo, "dentro|estimativa");
ok("origem da linha: oficial", faixaDaLinha(linha(oferta("6", "SP", "x", "y"), situacaoOficial("longe")))?.origem, "oficial");
ok("origem da linha: nenhuma nota", faixaDaLinha(linha(oferta("7", "SP", "x", "y"), null, null)), null);

// 5) Curso sem nota ainda aparece no mapa, com rótulo próprio e cor cinza.
const semNota = alfinetesDasLinhas([linha(oferta("8", "SP", "São Carlos", "Letras"), null, null)], COORDS, rotulo);
ok("curso sem nota: pino sem_corte", semNota[0]?.faixa, "sem_corte");
ok("curso sem nota: rótulo explica", semNota[0]?.cursos[0]?.titulo, "Sem nota para calcular");

// 6) Cidade sem coordenada não derruba nem gera pino; cidade fora do mapa é ignorada.
const semCoord = alfinetesDasLinhas([linha(oferta("9", "SP", "Cidade Inexistente", "Teatro"), situacaoOficial("folga"))], COORDS, rotulo);
ok("cidade sem coordenada: nenhum pino", semCoord.length, 0);
const semMunicipio = alfinetesDasLinhas([linha(oferta("10", "SP", null, "Teatro"), situacaoOficial("folga"))], COORDS, rotulo);
ok("sem município: nenhum pino", semMunicipio.length, 0);
ok("lista vazia: nenhum pino", alfinetesDasLinhas([], COORDS, rotulo), []);

// 7) Mesma cidade em UFs diferentes não se mistura (nome repetido é comum no Brasil).
const dois = alfinetesDasLinhas(
  [linha(oferta("11", "SP", "Bom Jesus", "A"), situacaoOficial("folga")), linha(oferta("12", "PI", "Bom Jesus", "B"), situacaoOficial("longe"))],
  { "SP|bom jesus": [-23.0, -46.0], "PI|bom jesus": [-9.0, -44.0] }, rotulo,
);
ok("mesmo nome em UFs diferentes: dois pinos", dois.length, 2);

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
