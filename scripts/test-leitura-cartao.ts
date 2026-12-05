/**
 * Leitura de cartão por foto, de ponta a ponta, sem rede.
 * `npx tsx scripts/test-leitura-cartao.ts` — roda dentro de `npm test`.
 *
 * Gera a foto de um cartão-resposta (50 questões em 5 colunas, nome escrito,
 * foto torta, com sombra e desfocada, em JPEG como sai do celular), passa pela
 * preparação real (`sharp`: contraste e 4 recortes) e troca só o modelo de
 * visão por um simulado, que erra dos jeitos que o GPT erra na prática:
 * letra escorregando para a questão vizinha, recorte renumerando a partir de 1,
 * número repetido, linha pulada. A regra que o teste cobra: **nenhuma questão
 * errada pode passar sem ir para conferência**.
 *
 * Com fotos de verdade e a chave da OpenAI: scripts/avaliar-cartoes-reais.ts.
 */
import sharp from "sharp";
import { lerCartao, ModeloDeVisao, prepararImagens, SISTEMA_RECORTE, SISTEMA_FOLHA, SISTEMA_CABECALHO, JANELAS } from "../src/lib/leitura-cartao";
import { Marca } from "../src/lib/correcao-gabarito";

let falhas = 0;
const eq = (n: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${n}${ok ? "" : ` → ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`}`);
};

// Gabarito real do simulado de 14/11 (o do quadro), como respostas de um aluno.
const VERDADE: Marca[] = [
  "C","D","D","B","D","D","E","C","A","E","A","B","E","A","A","B","C","A","E","C",
  "D","E","A","C","E","E","A","E","B","D","A","E","D","D","B","A","D","C","B","D",
  "E","C","C","A","B","C","D","D","C","E",
];
const COLUNAS = 5, LINHAS = 10, W = 1240, H = 1754; // A4 a 150 dpi

// Geometria do cartão (usada para desenhar e para saber o que cada recorte "vê").
const X0 = 70, Y0 = 330, LARG_COL = (W - 2 * X0) / COLUNAS, ALT_LIN = 120;
const caixaDaQuestao = (q: number) => {
  const col = Math.floor((q - 1) / LINHAS), lin = (q - 1) % LINHAS;
  return { x1: X0 + col * LARG_COL + 8, x2: X0 + (col + 1) * LARG_COL - 8, y1: Y0 + lin * ALT_LIN, y2: Y0 + lin * ALT_LIN + 60 };
};

function svgDoCartao(respostas: Marca[]): string {
  const partes: string[] = [];
  for (let q = 1; q <= 50; q++) {
    const c = caixaDaQuestao(q);
    partes.push(`<text x="${c.x1}" y="${c.y1 + 40}" font-size="26" font-family="Arial" font-weight="bold">${q}</text>`);
    ["A", "B", "C", "D", "E"].forEach((l, i) => {
      const cx = c.x1 + 62 + i * 33, cy = c.y1 + 31;
      const cheia = respostas[q - 1] === l || (respostas[q - 1] === "*" && (l === "A" || l === "C"));
      partes.push(`<circle cx="${cx}" cy="${cy}" r="13" fill="${cheia ? "#111" : "none"}" stroke="#333" stroke-width="2"/>`);
      if (!cheia) partes.push(`<text x="${cx}" y="${cy + 6}" font-size="14" text-anchor="middle" font-family="Arial">${l}</text>`);
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="100%" height="100%" fill="#fbfaf6"/>
    <text x="70" y="110" font-size="40" font-family="Arial" font-weight="bold">SIMULADO PRÉ-ETEC — CARTÃO-RESPOSTA</text>
    <text x="70" y="190" font-size="30" font-family="Arial">Nome: Maria Eduarda dos Santos</text>
    <text x="70" y="250" font-size="30" font-family="Arial">Inscrição: 0040</text>
    ${partes.join("\n")}
  </svg>`;
}

/** Foto de celular: papel sobre a mesa, girado 3°, sombra num canto, desfocado, JPEG. */
async function fotoDoCartao(respostas: Marca[]): Promise<string> {
  const papel = await sharp(Buffer.from(svgDoCartao(respostas))).png().toBuffer();
  const girado = await sharp(papel).rotate(3, { background: "#8a7a66" }).toBuffer();
  const meta = await sharp(girado).metadata();
  const sombra = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="0.5" stop-color="#000" stop-opacity="0"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/></svg>`);
  const foto = await sharp(girado).composite([{ input: sombra }]).blur(1.2).jpeg({ quality: 72 }).toBuffer();
  return `data:image/jpeg;base64,${foto.toString("base64")}`;
}

// Quais questões cada recorte enxerga inteiras (mesmas janelas de prepararImagens).
// A foto é girada 3°, então a folha ocupa uma caixa um pouco maior: a conta usa
// a geometria do papel, o que basta para a cobertura (as janelas sobram muito).
function questoesDoRecorte(rotulo: string): number[] {
  const j = JANELAS.find((x) => x.rotulo === rotulo);
  if (!j) return [];
  const x1 = W * j.x1, x2 = W * j.x2, y1 = H * j.y1, y2 = H * j.y2;
  return Array.from({ length: 50 }, (_, i) => i + 1).filter((q) => {
    const c = caixaDaQuestao(q);
    return c.x1 >= x1 && c.x2 <= x2 && c.y1 >= y1 && c.y2 <= y2;
  });
}

const itens = (qs: number[], letra: (q: number) => Marca, certeza: (q: number) => "alta" | "baixa" = () => "alta") => JSON.stringify({
  itens: qs.map((q) => {
    const m = letra(q);
    return { questao: q, marcada: m === null ? "BRANCO" : m === "*" ? "DUPLA" : m, certeza: certeza(q) };
  }),
});

interface Defeitos {
  folha?: (q: number) => Marca;               // letra que a leitura da folha inteira dá para a questão q
  recorteRenumera?: string;                    // recorte que renumera a partir de 1
  recorteDuvida?: number[];                    // questões que os recortes leem com certeza baixa
}

function modeloSimulado(respostas: Marca[], d: Defeitos = {}, chamadas: { sistema: string; texto: string; largura?: number }[] = []): ModeloDeVisao {
  return async ({ sistema, texto, imagem }) => {
    const largura = (await sharp(Buffer.from(imagem.split(",")[1], "base64")).metadata()).width;
    chamadas.push({ sistema, texto, largura });
    const certa = (q: number) => respostas[q - 1] ?? null;
    if (sistema === SISTEMA_CABECALHO) {
      return JSON.stringify({ nome: "Maria Eduarda dos Santos", inscricao: "0040", total_questoes: 50, legivel: true, observacao: null });
    }
    if (sistema === SISTEMA_FOLHA) {
      return itens(Array.from({ length: 50 }, (_, i) => i + 1), d.folha ?? certa);
    }
    if (sistema === SISTEMA_RECORTE) {
      const rotulo = /Recorte ([a-z ]+?) de/.exec(texto)?.[1] ?? "";
      const qs = questoesDoRecorte(rotulo);
      if (d.recorteRenumera === rotulo) {
        // Erro clássico: renumera do 1 as linhas do recorte.
        return itens(qs.map((_, i) => i + 1), (n) => certa(qs[n - 1]));
      }
      return itens(qs, certa, (q) => (d.recorteDuvida?.includes(q) ? "baixa" : "alta"));
    }
    throw new Error("pedido inesperado ao modelo");
  };
}

/** A regra que importa: questão com palpite errado tem que estar em `revisar`. */
const erradasCaladas = (respostas: Marca[], revisar: number[], verdade: Marca[]) =>
  respostas.map((m, i) => (m !== verdade[i] && !revisar.includes(i + 1) ? i + 1 : 0)).filter(Boolean);

(async () => {
  const foto = await fotoDoCartao(VERDADE);

  // 1) A preparação real da imagem: 4 recortes ampliados e cobertura total.
  const prep = await prepararImagens(foto);
  eq("preparação: 6 recortes", prep.recortes.length, 6);
  const larguras = await Promise.all(prep.recortes.map(async (r) => (await sharp(Buffer.from(r.url.split(",")[1], "base64")).metadata()).width));
  eq("recortes ampliados (≥ 1100 px de largura)", larguras.every((w) => (w ?? 0) >= 1100), true);
  const cobertas = new Set(JANELAS.map((j) => j.rotulo).flatMap(questoesDoRecorte));
  eq("toda questão cabe inteira em pelo menos um recorte (5 colunas)", cobertas.size, 50);
  // Regressão: as 4 janelas antigas (0–58% / 42–100%) deixavam a coluna 21–30 sem recorte inteiro.
  const antigas = [[0, 0.58, 0, 0.58], [0.42, 1, 0, 0.58], [0, 0.58, 0.42, 1], [0.42, 1, 0.42, 1]];
  const cobertasAntes = new Set(antigas.flatMap(([a, b, c, d]) => Array.from({ length: 50 }, (_, i) => i + 1).filter((q) => {
    const k = caixaDaQuestao(q);
    return k.x1 >= W * a && k.x2 <= W * b && k.y1 >= H * c && k.y2 <= H * d;
  })));
  eq("regressão: as 4 janelas antigas perdiam a coluna do meio (21–30)", [...Array(10)].map((_, i) => 21 + i).filter((q) => !cobertasAntes.has(q)).length, 10);
  for (const colunas of [3, 4]) {
    const larg = (W - 2 * X0) / colunas;
    const ok = Array.from({ length: colunas }, (_, c) => ({ x1: X0 + c * larg + 8, x2: X0 + (c + 1) * larg - 8 }))
      .every((col) => JANELAS.some((j) => col.x1 >= W * j.x1 && col.x2 <= W * j.x2));
    eq(`toda coluna cabe inteira num recorte (cartão de ${colunas} colunas)`, ok, true);
  }

  // 2) Leitura certa nas duas: nada para conferir, nota igual à verdade.
  const chamadas: { sistema: string; texto: string; largura?: number }[] = [];
  const ok = await lerCartao({ image: foto, tipo: "aluno", total: 50 }, modeloSimulado(VERDADE, {}, chamadas));
  eq("chamadas: cabeçalho + faixa ampliada do nome + folha + 6 recortes", chamadas.length, 9);
  eq("leituras certas: respostas = cartão, nada a conferir", [ok.respostas, ok.revisar, ok.legivel], [VERDADE, [], true]);
  eq("nome e inscrição", [ok.nome, ok.inscricao], ["Maria Eduarda dos Santos", "0040"]);

  // 3) O bug relatado: na folha inteira a letra escorrega uma questão a partir da 21.
  const esc = await lerCartao({ image: foto, tipo: "aluno", total: 50 }, modeloSimulado(VERDADE, {
    folha: (q) => (q < 21 ? VERDADE[q - 1] : VERDADE[q] ?? null),
  }));
  eq("letra escorregada: nenhuma errada passa calada", erradasCaladas(esc.respostas, esc.revisar, VERDADE), []);
  eq("letra escorregada: palpite certo (o do recorte)", esc.respostas, VERDADE);
  eq("letra escorregada: questões a conferir são as que mudaram", esc.revisar.length > 0 && esc.revisar.every((q) => q >= 21), true);

  // 4) Um recorte renumera do 1 (põe as letras da 41–50 nas questões 1–…).
  const ren = await lerCartao({ image: foto, tipo: "aluno", total: 50 }, modeloSimulado(VERDADE, { recorteRenumera: "direita inferior" }));
  eq("recorte renumerado: nenhuma errada passa calada", erradasCaladas(ren.respostas, ren.revisar, VERDADE), []);

  // 5) Folha inteira com linha pulada E recorte renumerado: as duas leituras erradas juntas.
  const pior = await lerCartao({ image: foto, tipo: "aluno", total: 50 }, modeloSimulado(VERDADE, {
    folha: (q) => VERDADE[q] ?? null, recorteRenumera: "esquerda superior",
  }));
  eq("duas leituras ruins: vira 'tire outra foto'", [pior.refazer, pior.legivel], [true, false]);
  eq("duas leituras ruins: nenhuma errada passa calada", erradasCaladas(pior.respostas, pior.revisar, VERDADE), []);

  // 6) Aluno com dupla e branco: a dupla vai para conferência; o branco fica em branco.
  const comDupla = [...VERDADE]; comDupla[4] = "*"; comDupla[9] = null;
  const fotoDupla = await fotoDoCartao(comDupla);
  const dup = await lerCartao({ image: fotoDupla, tipo: "aluno", total: 50 }, modeloSimulado(comDupla));
  eq("dupla (Q5) vai para conferência; branco (Q10) fica em branco", [dup.revisar, dup.respostas[9]], [[5], null]);

  // 7) Marcação fraca lida com certeza baixa.
  const fraca = await lerCartao({ image: foto, tipo: "aluno", total: 50 }, modeloSimulado(VERDADE, { recorteDuvida: [17] }));
  eq("certeza baixa (Q17) vai para conferência", fraca.revisar, [17]);

  // 8) Gabarito: sem nome, total sai do cabeçalho.
  const gab = await lerCartao({ image: foto, tipo: "gabarito" }, modeloSimulado(VERDADE));
  eq("gabarito: 50 questões do cabeçalho, sem nome", [gab.respostas.length, gab.nome, gab.revisar], [50, null, []]);

  // 9) Resposta da IA quebrada (não-JSON) numa leitura: tudo vai para conferência, nada passa calado.
  const quebrado: ModeloDeVisao = async (p) => (p.sistema === SISTEMA_FOLHA ? "desculpe, não consigo" : modeloSimulado(VERDADE)(p));
  const qb = await lerCartao({ image: foto, tipo: "aluno", total: 50 }, quebrado);
  eq("leitura da folha falhou: todas as 50 para conferir", qb.revisar.length, 50);

  if (falhas) { console.error(`\n${falhas} falha(s)`); process.exit(1); }
  console.log("\ntudo ok");
})();
