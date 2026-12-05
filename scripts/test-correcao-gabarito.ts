/**
 * Correção do simulado por foto: leitura → correção → achar o aluno.
 * `npx tsx scripts/test-correcao-gabarito.ts` — roda dentro de `npm test`.
 */
import {
  marca, respostasDe, corrigir, acharAluno, semelhanca, Inscrito, linhaDoResultado, leituraSuspeita, mesclarLeituras,
  itensDaIA, mesclarRecortes, consolidar, MapaDeLeitura, Marca,
} from "../src/lib/correcao-gabarito";
import { ehFotoDeCartao, ehHeic, ordenarPorNome, arquivosDoLote, situacaoDoCartao } from "../src/lib/lote-de-cartoes";

let falhas = 0;
const eq = (n: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${n}${ok ? "" : ` → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`);
};

eq("marcas", ["a", " B ", "", "-", "AC", "A,C", "*", "F", null].map(marca), ["A", "B", null, null, "*", "*", "*", null, null]);
eq("respostas de objeto, completa até o total", respostasDe({ "1": "A", "3": "c" }, 4), ["A", null, "C", null]);
eq("respostas de lista, corta no total", respostasDe(["A", "B", "C"], 2), ["A", "B"]);

const chave = respostasDe(["A", "B", "C", "D", "E", null]);
const c = corrigir(chave, respostasDe(["A", "C", null, "AD", "E", "B"]));
eq("corrigir: certa, errada, branco, anulada, certa, anulada no gabarito conta", c.porQuestao, ["certa", "errada", "branco", "anulada", "certa", "certa"]);
eq("acertos", [c.acertos, c.total], [3, 6]);

const inscritos: Inscrito[] = [
  { id: "1", numero: 12, protocolo: "2027-0012", nome: "Lucas Oliveira Nascimento", sala: 3 },
  { id: "2", numero: 40, protocolo: "2027-0040", nome: "Maria Eduarda dos Santos", sala: 5 },
  { id: "3", numero: 41, protocolo: "2027-0041", nome: "Maria Eduarda Souza", sala: 2 },
  { id: "4", numero: 77, protocolo: "2027-0077", nome: "João Pedro Lima", sala: 1 },
];
eq("acha pelo número", acharAluno({ nome: "Lucas O. Nascimento", inscricao: "12" }, inscritos).inscrito?.id, "1");
eq("número que não bate com o nome não vale", acharAluno({ nome: "João Pedro Lima", inscricao: "12" }, inscritos).inscrito?.id, "4");
const porNome = acharAluno({ nome: "lucas oliveira nacimento", inscricao: null }, inscritos);
eq("acha pelo nome com letra errada", [porNome.inscrito?.id, porNome.confianca], ["1", "nome"]);
const ambiguo = acharAluno({ nome: "Maria Eduarda", inscricao: null }, inscritos);
eq("nome curto que bate com duas: pede conferência e mostra a outra", [ambiguo.confianca, ambiguo.alternativas.length >= 1], ["parecido", true]);
eq("nome que não existe", acharAluno({ nome: "Fulano Beltrano", inscricao: null }, inscritos).confianca, "nenhum");
eq("primeiro nome diferente derruba", semelhanca("Pedro Lima", "João Pedro Lima") < 0.85, true);
eq("linha do Excel", linhaDoResultado({ nomeLido: "Lucas", inscrito: inscritos[0], correcao: c, respostas: chave }).Acertos, 3);

const ciclo = Array.from({ length: 50 }, (_, i) => (["A", "B", "C", "D", "E"] as const)[i % 5]);
eq("detecta leitura repetida da IA", Boolean(leituraSuspeita(ciclo)), true);
const todasB = Array.from({ length: 50 }, () => "B" as const);
eq("detecta leitura quase toda igual", Boolean(leituraSuspeita(todasB)), true);
const real = respostasDe([
  "C","D","D","B","D","D","E","C","A","E","A","B","E","A","A","B","C","A","E","C",
  "D","E","A","C","E","E","A","E","B","D","A","E","D","D","B","A","D","C","B","D",
  "E","C","C","A","B","C","D","D","C","E",
]);
eq("não acusa gabarito real variado", leituraSuspeita(real), null);

const mesclado = mesclarLeituras([
  { 1: "A", 2: null, 3: "C" },
  { 2: "B", 3: "D", 4: "E" },
], 4);
eq("mescla recortes sobrepostos sem perder questão", mesclado.respostas, ["A", "B", "C", "E"]);
eq("registra conflito quando dois recortes divergem", mesclado.conflitos, [3]);

// ── Leitura em formato fixo + consenso (04/12) ─────────────────────────────
const lido = itensDaIA({ itens: [
  { questao: 1, marcada: "A", certeza: "alta" },
  { questao: 2, marcada: "BRANCO", certeza: "alta" },
  { questao: 3, marcada: "DUPLA", certeza: "alta" },
  { questao: 4, marcada: "c", certeza: "baixa" },
  { questao: 5, marcada: "B", certeza: "alta" },
  { questao: 5, marcada: "D", certeza: "alta" }, // número repetido = linha trocada
  { questao: 999, marcada: "A", certeza: "alta" },
  { questao: "x", marcada: "A", certeza: "alta" },
] });
eq("formato fixo: letra, branco, dupla, certeza", [lido[1], lido[2], lido[3], lido[4]], [
  { marca: "A", certeza: "alta" }, { marca: null, certeza: "alta" }, { marca: "*", certeza: "alta" }, { marca: "C", certeza: "baixa" },
]);
eq("número repetido na mesma leitura vira certeza baixa", lido[5], { marca: "B", certeza: "baixa" });
eq("número fora da folha é ignorado", Object.keys(lido).map(Number), [1, 2, 3, 4, 5]);
eq("lixo da IA não quebra", itensDaIA("oi"), {});

const alta = (m: Marca) => ({ marca: m, certeza: "alta" as const });
const rec = mesclarRecortes([
  { 1: alta("A"), 2: alta("B"), 3: alta("C") },
  { 2: alta("B"), 3: alta("D"), 4: alta(null) },
  { 4: alta("E") },
]);
eq("recortes: concordam = alta; divergem = baixa; letra vence branco", [rec[1], rec[2], rec[3], rec[4]], [
  alta("A"), alta("B"), { marca: "C", certeza: "baixa" }, { marca: "E", certeza: "baixa" },
]);

const mapa = (letras: Marca[], certeza: "alta" | "baixa" = "alta"): MapaDeLeitura =>
  Object.fromEntries(letras.map((m, i) => [i + 1, { marca: m, certeza }]));
const verdade = real.slice(0, 50);

const ok1 = consolidar(mapa(verdade), mapa(verdade), 50);
eq("duas leituras iguais e nítidas: nada para conferir", [ok1.revisar, ok1.refazer, ok1.concordancia], [[], false, 1]);
eq("respostas saem na ordem das questões", ok1.respostas, verdade);

// O defeito que estragava a nota: na folha inteira as letras "escorregam" uma
// questão a partir da 31 (linha pulada). Os recortes leram certo.
const escorregada = [...verdade.slice(0, 30), ...verdade.slice(31), null];
const c2 = consolidar(mapa(verdade), mapa(escorregada), 50);
const escorregouDiferente = verdade.map((v, i) => (v !== escorregada[i] ? i + 1 : 0)).filter(Boolean);
eq("letra escorregada: toda questão em que mudou vai para conferência", escorregouDiferente.every((q) => c2.revisar.includes(q)), true);
eq("letra escorregada: o palpite é o do recorte (ampliado)", c2.respostas.slice(30), verdade.slice(30));
eq("nenhuma questão escorregada passa calada", c2.respostas.every((m, i) => m === verdade[i] || c2.revisar.includes(i + 1)), true);

const muitoDiferente = consolidar(mapa(verdade), mapa([...verdade.slice(10), ...verdade.slice(0, 10)]), 50);
eq("leituras que discordam muito: refazer a foto", muitoDiferente.refazer, true);

const comDuvidas = [...verdade];
comDuvidas[6] = "*"; comDuvidas[7] = null;
const c3 = consolidar(mapa(comDuvidas), mapa(comDuvidas), 50);
eq("dupla vai para conferência; branco lido igual nas duas fica em branco", [c3.revisar, c3.motivos[7], c3.respostas[7]], [[7], "Duas ou mais marcadas", null]);
const brancoFraco = consolidar(mapa(comDuvidas), { ...mapa(comDuvidas), 8: { marca: null, certeza: "baixa" } }, 50);
eq("branco com certeza baixa (lápis fraco?) vai para conferência", brancoFraco.revisar, [7, 8]);

const baixa = mapa(verdade); baixa[12] = { marca: verdade[11], certeza: "baixa" };
eq("certeza baixa em qualquer leitura vai para conferência", consolidar(mapa(verdade), baixa, 50).revisar, [12]);

const faltando = mapa(verdade); delete faltando[49]; delete faltando[50];
const c4 = consolidar(mapa(verdade), faltando, 50);
eq("questão vista só uma vez vai para conferência", c4.revisar, [49, 50]);
eq("questão que nenhuma leitura viu fica em branco e para conferir", consolidar({}, {}, 2), {
  respostas: [null, null], revisar: [1, 2], motivos: { 1: "Não foi lida", 2: "Não foi lida" }, concordancia: 0, refazer: true,
});

// ── Lote (pasta com dezenas de fotos) ──
eq("lote: só fotos, sem lixo de pasta", ["IMG_1.jpg", "a.JPEG", "b.png", "c.heic", ".DS_Store", "._IMG_1.jpg", "Thumbs.db", "notas.xlsx", "sem-extensao"].map((n) => ehFotoDeCartao(n)),
  [true, true, true, true, false, false, false, false, false]);
eq("lote: tipo image/* sem extensão conta", ehFotoDeCartao("foto", "image/jpeg"), true);
eq("lote: HEIC é avisado", [ehHeic("x.HEIC"), ehHeic("x", "image/heif"), ehHeic("x.jpg", "image/jpeg")], [true, true, false]);
eq("lote: ordem natural (2 antes de 10)", ordenarPorNome([{ name: "IMG_10.jpg" }, { name: "IMG_2.jpg" }, { name: "img_1.jpg" }]).map((f) => f.name), ["img_1.jpg", "IMG_2.jpg", "IMG_10.jpg"]);
const lote = arquivosDoLote(
  [{ name: "b.jpg", size: 5 }, { name: "a.jpg", size: 3 }, { name: "a.jpg", size: 3 }, { name: "x.txt", size: 1 }, { name: "c.jpg", size: 9 }],
  [{ arquivo: "c.jpg", tamanho: 9 }],
);
eq("lote: mesma pasta duas vezes não duplica", [lote.novos.map((f) => f.name), lote.ignorados, lote.repetidos], [["a.jpg", "b.jpg"], 1, 2]);
const base = { estado: "lido" as const, inscritoId: "1", confianca: "numero", suspeito: false, revisar: [] as number[] };
eq("lote: pilhas", [
  situacaoDoCartao(base, false), situacaoDoCartao({ ...base, revisar: [3] }, false), situacaoDoCartao({ ...base, inscritoId: null }, false),
  situacaoDoCartao({ ...base, confianca: "parecido" }, false), situacaoDoCartao(base, true), situacaoDoCartao({ ...base, suspeito: true }, false),
  situacaoDoCartao({ ...base, estado: "erro" }, false), situacaoDoCartao({ ...base, estado: "lendo" }, false),
], ["pronto", "duvida", "duvida", "duvida", "duvida", "duvida", "erro", "lendo"]);

// Nome em letra de mão lido errado + a sala escrita no cartão
const turma: Inscrito[] = [
  { id: "p5", numero: 5, protocolo: "2026-0005", nome: "Pedro Miguel Bernardo", sala: 5 },
  { id: "p2", numero: 6, protocolo: "2026-0006", nome: "Pedro Henrique Bernardes", sala: 2 },
  { id: "v1", numero: 7, protocolo: "2026-0007", nome: "Vera Lucia Pereira", sala: 1 },
];
eq("cursiva: 'Vedra Mizael Bernarda' acha o Pedro Miguel Bernardo", acharAluno({ nome: "Vedra Mizael Bernarda", inscricao: null }, turma).inscrito?.id, "p5");
eq("a sala do cartão desempata homônimos parecidos", acharAluno({ nome: "Pedro Bernard", inscricao: null, sala: 2 }, turma).inscrito?.id, "p2");
const semAcerto = acharAluno({ nome: "Pedr Bernrd", inscricao: null }, [...turma, { id: "x", numero: 9, protocolo: "2026-0009", nome: "Joana Prado", sala: 3 }]);
eq("nome ruim demais: não chuta, mas sugere os parecidos", [semAcerto.inscrito === null || semAcerto.confianca === "parecido", semAcerto.inscrito ? true : semAcerto.alternativas.length > 0], [true, true]);

if (falhas) { console.error(`\n${falhas} falha(s)`); process.exit(1); }
console.log("\ntudo ok");
