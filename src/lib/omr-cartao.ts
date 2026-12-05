/**
 * Leitura de cartão-resposta por GRADE (OMR), sem IA.
 *
 * O cartão do simulado é uma tabela: cada questão é uma linha com 5 quadrados
 * (A–E, a letra impressa dentro) e o aluno pinta o quadrado inteiro. Em vez de
 * pedir a um modelo de visão que "leia" as letras — que era o que trocava as
 * alternativas de questão —, aqui o código MEDE a folha:
 *
 *  1. binariza a foto com limiar adaptativo (sombra e luz desigual não atrapalham);
 *  2. acha as linhas da grade: só traço FINO conta como linha (o quadrado pintado e
 *     a mesa escura ao fundo não são finos) e uma transformada de Hough acha as
 *     retas quase verticais e quase horizontais, mesmo com a foto torta ou inclinada;
 *  3. agrupa as verticais em tabelas de 6 linhas igualmente espaçadas (5 colunas) e,
 *     dentro de cada tabela, acha as horizontais (uma por divisão de questão);
 *  4. em cada quadrado (o quadrilátero entre duas verticais e duas horizontais, então
 *     a perspectiva da foto é respeitada) mede a FRAÇÃO PINTADA do miolo;
 *  5. numera as questões pela ordem das tabelas (esquerda → direita) e das linhas
 *     (cima → baixo), e só aceita a leitura se o número de linhas bater com o total
 *     de questões do gabarito.
 *
 * Funções puras sobre pixels: `lerGrade()` recebe a imagem em tons de cinza. Prova:
 * scripts/test-omr-cartao.ts (foto real + variações tortas/escuras/borradas).
 */
import type { Marca, MapaDeLeitura, Consenso } from "@/lib/correcao-gabarito";
import { nomeDaMarca } from "@/lib/correcao-gabarito";

export const LETRAS_OMR = ["A", "B", "C", "D", "E"] as const;

export interface ImagemCinza { w: number; h: number; px: Uint8Array }

export interface QuestaoLida {
  marca: Marca;
  certeza: "alta" | "baixa";
  /** Fração pintada do miolo de cada quadrado A..E (0–1). */
  preenchimento: number[];
}

export interface ResultadoDaGrade {
  ok: boolean;
  motivo?: string;
  /** questão (1..N) → leitura */
  questoes: Record<number, QuestaoLida>;
  tabelas: { colunas: number; linhas: number }[];
  /** Posição de cada tabela (para conferir a orientação da foto). */
  bordas?: { topo: number; base: number; passo: number }[];
  /** Quanto a foto precisou ser girada para a grade fechar (0, 90, 180, 270). */
  giro?: number;
}

/** Acima disto o quadrado está pintado. */
export const PINTADO = 0.5;
/** Abaixo disto está limpo (a letra impressa e a sujeira ficam bem abaixo). */
export const LIMPO = 0.3;

// ── Binarização adaptativa (Bradley/Roth) ──────────────────────────────────
function binarizar(img: ImagemCinza, janela: number, fator = 0.82): Uint8Array {
  const { w, h, px } = img;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let soma = 0;
    for (let x = 0; x < w; x++) {
      soma += px[y * w + x];
      integral[(y + 1) * (w + 1) + (x + 1)] = integral[y * (w + 1) + (x + 1)] + soma;
    }
  }
  const s = Math.floor(janela / 2);
  const escuro = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - s), y2 = Math.min(h - 1, y + s);
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - s), x2 = Math.min(w - 1, x + s);
      const n = (x2 - x1 + 1) * (y2 - y1 + 1);
      const soma = integral[(y2 + 1) * (w + 1) + (x2 + 1)] - integral[y1 * (w + 1) + (x2 + 1)]
        - integral[(y2 + 1) * (w + 1) + x1] + integral[y1 * (w + 1) + x1];
      if (px[y * w + x] * n < soma * fator) escuro[y * w + x] = 1;
    }
  }
  return escuro;
}

// ── Traços finos (candidatos a linha da grade) ─────────────────────────────
function tracosFinos(esc: Uint8Array, w: number, h: number, k: number) {
  const vert = new Uint8Array(w * h), horiz = new Uint8Array(w * h);
  for (let y = k; y < h - k; y++) {
    for (let x = k; x < w - k; x++) {
      const i = y * w + x;
      if (!esc[i]) continue;
      // Vertical: claro de pelo menos um lado — linha da grade ou a borda lateral de um
      // quadrado pintado (que coincide com a linha). Miolo pintado e mesa escura não entram.
      // Traços de letras também entram, mas o agrupamento em 6 colunas iguais os descarta.
      if (!esc[i - k] || !esc[i + k]) vert[i] = 1;
      // Horizontal: claro em cima E embaixo (traço fino de verdade). Mais rígido porque
      // bordas de quadrado pintado e traços das letras inventariam linhas no meio da célula.
      if (!esc[i - k * w] && !esc[i + k * w]) horiz[i] = 1;
    }
  }
  return { vert, horiz };
}

interface Reta { a: number; b: number; votos: number } // vertical: x = a + b*(y - yc) ; horizontal: y = a + b*(x - xc)

/**
 * Hough restrito a retas quase alinhadas (|b| ≤ bMax; a foto já vem endireitada
 * por `inclinacaoDaFolha`). `mask` são os
 * pontos; `eixoLongo` diz se a reta varre y (vertical) ou x (horizontal).
 */
function hough(
  mask: Uint8Array, w: number, h: number, vertical: boolean,
  caixa: { x1: number; x2: number; y1: number; y2: number },
  minVotos: number, separacao: number, bMax = 0.14, bCentro = 0,
): Reta[] {
  const passos = Math.round(bMax / 0.005) * 2 + 1;
  const bs = Array.from({ length: passos }, (_, i) => bCentro - bMax + (2 * bMax * i) / (passos - 1));
  const tam = vertical ? w : h;
  const centro = vertical ? (caixa.y1 + caixa.y2) / 2 : (caixa.x1 + caixa.x2) / 2;
  const acc = new Int32Array(passos * tam);
  for (let y = caixa.y1; y < caixa.y2; y++) {
    for (let x = caixa.x1; x < caixa.x2; x++) {
      if (!mask[y * w + x]) continue;
      for (let j = 0; j < passos; j++) {
        const a = Math.round(vertical ? x - bs[j] * (y - centro) : y - bs[j] * (x - centro));
        if (a >= 0 && a < tam) acc[j * tam + a]++;
      }
    }
  }
  // Melhor inclinação para cada posição, depois picos com supressão de vizinhos.
  const melhor = new Int32Array(tam), melhorJ = new Int32Array(tam);
  for (let a = 0; a < tam; a++) {
    for (let j = 0; j < passos; j++) {
      // soma a posição vizinha: uma linha de 2–3 px de espessura se divide entre dois "a"
      const v = acc[j * tam + a] + (a + 1 < tam ? acc[j * tam + a + 1] : 0);
      if (v > melhor[a]) { melhor[a] = v; melhorJ[a] = j; }
    }
  }
  const retas: Reta[] = [];
  const ordem = Array.from({ length: tam }, (_, a) => a).sort((p, q) => melhor[q] - melhor[p]);
  const tomado = new Uint8Array(tam);
  for (const a of ordem) {
    if (melhor[a] < minVotos) break;
    if (tomado[a]) continue;
    retas.push({ a: a + 0.5, b: bs[melhorJ[a]], votos: melhor[a] });
    for (let d = -separacao; d <= separacao; d++) if (a + d >= 0 && a + d < tam) tomado[a + d] = 1;
  }
  return retas.sort((p, q) => p.a - q.a);
}

/** Trecho contínuo (mais longo) em que a reta vertical tem traço, tolerando falhas curtas. */
function extensaoVertical(mask: Uint8Array, w: number, h: number, r: Reta, yc: number): [number, number] {
  let melhor: [number, number] = [0, 0], ini = -1, falha = 0;
  const tolerancia = Math.round(h * 0.008); // falha curta (traço fraco), nunca o vão de um texto
  for (let y = 0; y < h; y++) {
    const x = Math.round(r.a + r.b * (y - yc));
    let tem = false;
    for (let d = -2; d <= 2 && !tem; d++) if (x + d >= 0 && x + d < w && mask[y * w + x + d]) tem = true;
    if (tem) { if (ini < 0) ini = y; falha = 0; }
    else if (ini >= 0 && ++falha > tolerancia) {
      if (y - falha - ini > melhor[1] - melhor[0]) melhor = [ini, y - falha];
      ini = -1; falha = 0;
    }
  }
  if (ini >= 0 && h - falha - ini > melhor[1] - melhor[0]) melhor = [ini, h - falha];
  return melhor;
}

const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/**
 * Escolhe as tabelas: grupos de 6 verticais igualmente espaçadas (5 colunas) que
 * andam juntas na altura. Traços de letras e números também viram "retas" fracas;
 * por isso, entre os candidatos de cada posição vale o mais votado, e entre os
 * grupos possíveis ganham os de mais votos, sem dois grupos se sobreporem.
 * O espaçamento é medido na mesma altura (`a` = x no meio da foto).
 */
function tabelasDasVerticais(retas: (Reta & { y1: number; y2: number; xm: number })[]) {
  type R = (typeof retas)[number];
  const candidatos: { grupo: R[]; score: number }[] = [];
  for (let i = 0; i < retas.length; i++) {
    for (let j = i + 1; j < retas.length; j++) {
      const passo = retas[j].a - retas[i].a;
      if (passo < 15) continue;
      if (passo > 200) break;
      const grupo: R[] = [retas[i], retas[j]];
      while (grupo.length < 6) {
        const alvo = grupo[grupo.length - 1].a + passo;
        const perto = retas.filter((r) => Math.abs(r.a - alvo) <= passo * 0.2);
        if (!perto.length) break;
        grupo.push(perto.reduce((m, r) => (r.votos > m.votos ? r : m)));
      }
      if (grupo.length < 6) continue;
      // Trecho comum, tolerando UMA linha quebrada: uma coluna inteira pintada
      // (várias respostas "C" seguidas) apaga o traço fino daquela linha por um tempo.
      const ys1 = grupo.map((g) => g.y1).sort((a, b) => b - a), ys2 = grupo.map((g) => g.y2).sort((a, b) => a - b);
      const y1 = ys1[1], y2 = ys2[1];
      if (y2 - y1 < passo * 3) continue;
      // Colunas de um cartão têm larguras parecidas.
      const gaps = grupo.slice(1).map((g, k) => g.a - grupo[k].a);
      if (Math.max(...gaps) > 1.2 * Math.min(...gaps)) continue;
      // As 6 linhas de uma tabela cobrem juntas a mesma altura: o trecho comum às 6
      // é quase a altura típica de cada uma. (Uma borda que continua num quadro acima
      // pode passar; seis traços soltos de alturas diferentes, não.)
      if (y2 - y1 < 0.8 * mediana(grupo.map((g) => g.y2 - g.y1))) continue;
      // A mais fraca das 6 pesa: um grupo com uma "reta" de letra no meio perde.
      const score = grupo.reduce((t, g) => t + g.votos, 0) + 3 * Math.min(...grupo.map((g) => g.votos));
      candidatos.push({ grupo, score });
    }
  }
  candidatos.sort((p, q) => q.score - p.score);
  const escolhidos: R[][] = [];
  const melhor = candidatos[0]?.score ?? 0;
  for (const c of candidatos) {
    if (c.score < melhor * 0.35) break;
    const x1 = c.grupo[0].a, x2 = c.grupo[5].a;
    if (escolhidos.some((g) => !(x2 < g[0].a - 5 || x1 > g[5].a + 5))) continue;
    escolhidos.push(c.grupo);
  }
  return escolhidos;
}

/**
 * A faixa entre duas horizontais é uma linha da grade se as linhas de coluna passam
 * por ela: para cada uma das 6 verticais, mede quanto da altura da faixa tem traço
 * escuro naquela posição — traço fino ou quadrado pintado por cima dele (a
 * binarização grossa mantém o quadrado pintado escuro). Linha da tabela: ≥ 5 das 6
 * cobertas em 60%.
 */
function linhaDeGradeTemColunas(
  esc: Uint8Array, escGrosso: Uint8Array, w: number, h: number, cols: Reta[], yc: number, de: Reta, ate: Reta, xc: number,
): boolean {
  let presentes = 0;
  for (const c of cols) {
    const [, ya] = cruzar(c, yc, de, xc), [, yb] = cruzar(c, yc, ate, xc);
    const y0 = Math.max(0, Math.round(ya + 0.2 * (yb - ya))), y1 = Math.min(h - 1, Math.round(yb - 0.2 * (yb - ya)));
    // A reta da coluna foi medida num trecho e erra alguns px nas pontas da tabela
    // (perspectiva, papel curvo): procura o traço até 14 px para cada lado (a célula tem
    // ~60 px; a letra impressa fica no meio, longe disso).
    let melhor = 0;
    for (let s = -14; s <= 14; s++) {
      let tem = 0, total = 0;
      for (let y = y0; y <= y1; y++) {
        total++;
        const x = Math.round(c.a + c.b * (y - yc)) + s;
        for (let d = -1; d <= 1; d++) if (x + d >= 0 && x + d < w && (esc[y * w + x + d] || escGrosso[y * w + x + d])) { tem++; break; }
      }
      if (total) melhor = Math.max(melhor, tem / total);
    }
    if (melhor >= 0.6) presentes++;
  }
  return presentes >= 5;
}


/**
 * As linhas de uma tabela seguem um ritmo: o espaçamento muda devagar (perspectiva).
 * Ajusta posição = a + b·i + c·i² às linhas achadas (2 passadas, sem as que destoam) e
 * põe no lugar do ajuste toda linha a mais de 20% do passo dele. Sem isso, a borda de
 * um quadrado pintado tomada por linha (e a linha de verdade descartada por estar
 * perto demais dela) desloca uma questão para a linha de baixo.
 */
function regularizar(linhas: Reta[]) {
  const n = linhas.length;
  if (n < 6) return;
  const passo = (linhas[n - 1].a - linhas[0].a) / (n - 1);
  let usar = linhas.map(() => true);
  let coef = [linhas[0].a, passo, 0];
  for (let passada = 0; passada < 3; passada++) {
    // mínimos quadrados de grau 2 (equações normais 3×3)
    const S = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
    linhas.forEach((l, i) => {
      if (!usar[i]) return;
      const v = [1, i, i * i];
      for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) S[r][c] += v[r] * v[c]; S[r][3] += v[r] * l.a; }
    });
    for (let c = 0; c < 3; c++) {
      let piv = c;
      for (let r = c + 1; r < 3; r++) if (Math.abs(S[r][c]) > Math.abs(S[piv][c])) piv = r;
      [S[c], S[piv]] = [S[piv], S[c]];
      if (Math.abs(S[c][c]) < 1e-9) return;
      for (let r = 0; r < 3; r++) if (r !== c) { const f = S[r][c] / S[c][c]; for (let k = c; k < 4; k++) S[r][k] -= f * S[c][k]; }
    }
    coef = [S[0][3] / S[0][0], S[1][3] / S[1][1], S[2][3] / S[2][2]];
    usar = linhas.map((l, i) => Math.abs(l.a - (coef[0] + coef[1] * i + coef[2] * i * i)) <= 0.2 * passo);
  }
  if (usar.filter(Boolean).length < n * 0.7) return; // ritmo não confiável: deixa como está
  linhas.forEach((l, i) => {
    const alvo = coef[0] + coef[1] * i + coef[2] * i * i;
    if (Math.abs(l.a - alvo) > 0.2 * passo) linhas[i] = { a: alvo, b: l.b, votos: 0 };
  });
}

/**
 * A reta horizontal existe de verdade como traço da grade: escuro (±1 px) em ≥ 42%
 * da largura da tabela, procurando o melhor deslocamento vertical (±5 px) para a reta
 * toda. Letra escrita à mão num quadro encostado na tabela não atravessa as 5 colunas.
 */
function horizontalExiste(
  esc: Uint8Array, escGrosso: Uint8Array, w: number, h: number, reta: Reta, x1: number, x2: number, xc: number,
): boolean {
  let melhor = 0;
  for (let dy = -5; dy <= 5; dy++) {
    let tem = 0, total = 0;
    for (let x = Math.max(0, Math.round(x1)); x <= Math.min(w - 1, Math.round(x2)); x++) {
      const y = Math.round(reta.a + reta.b * (x - xc)) + dy;
      if (y < 1 || y >= h - 1) continue;
      total++;
      for (let d = -1; d <= 1; d++) { const k = (y + d) * w + x; if (esc[k] || escGrosso[k]) { tem++; break; } }
    }
    if (total) melhor = Math.max(melhor, tem / total);
  }
  return melhor >= 0.42;
}

/** Interseção da vertical x = av + bv*(y - yc) com a horizontal y = ah + bh*(x - xc). */
function cruzar(v: Reta, yc: number, hz: Reta, xc: number): [number, number] {
  // x = av + bv*(y - yc); y = ah + bh*(x - xc)  →  resolver
  const y = (hz.a + hz.b * (v.a - v.b * yc - xc)) / (1 - hz.b * v.b);
  const x = v.a + v.b * (y - yc);
  return [x, y];
}

/** Fração escura e cinza médio no miolo (inset de 22%) do quadrilátero de 4 cantos. */
function medirQuadrado(esc: Uint8Array, img: ImagemCinza, c: [number, number][]): { fracao: number; cinza: number } {
  const { w, h, px } = img;
  const [tl, tr, bl, br] = c;
  let escuros = 0, total = 0, soma = 0;
  const N = 14, M = 8, ins = 0.22;
  for (let i = 0; i < N; i++) {
    const u = ins + ((1 - 2 * ins) * (i + 0.5)) / N;
    for (let j = 0; j < M; j++) {
      const v = ins + ((1 - 2 * ins) * (j + 0.5)) / M;
      const x = Math.round((1 - v) * ((1 - u) * tl[0] + u * tr[0]) + v * ((1 - u) * bl[0] + u * br[0]));
      const y = Math.round((1 - v) * ((1 - u) * tl[1] + u * tr[1]) + v * ((1 - u) * bl[1] + u * br[1]));
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      total++;
      soma += px[y * w + x];
      if (esc[y * w + x]) escuros++;
    }
  }
  return total ? { fracao: escuros / total, cinza: soma / total } : { fracao: 0, cinza: 255 };
}

/** Classifica uma linha de 5 quadrados. */
export function classificarLinha(f: number[]): { marca: Marca; certeza: "alta" | "baixa" } {
  const ordem = f.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
  const [p1, p2] = ordem;
  const pintados = f.filter((v) => v >= PINTADO).length;
  if (pintados >= 2) return { marca: "*", certeza: "baixa" }; // dupla sempre vai para conferência
  if (p1[0] >= PINTADO) {
    // um pintado: certeza se o segundo está claramente limpo
    return { marca: LETRAS_OMR[p1[1]], certeza: p2[0] <= LIMPO && p1[0] >= 0.6 ? "alta" : "baixa" };
  }
  // Branco. Um quadrado bem mais escuro que os outros, ainda que claro, pode ser
  // lápis fraco: certeza baixa (branco já vai para conferência; aqui só o motivo muda).
  if (p1[0] <= LIMPO) return { marca: null, certeza: p1[0] >= 0.1 && p1[0] >= 2.5 * p2[0] ? "baixa" : "alta" };
  // nem pintado nem limpo: marcação fraca/rasura
  return { marca: LETRAS_OMR[p1[1]], certeza: "baixa" };
}

/**
 * Inclinação da folha: mediana da inclinação das retas verticais mais fortes, numa
 * busca larga (até ~20°). Serve para endireitar a foto antes da leitura, que então
 * só precisa procurar retas quase verticais/horizontais.
 */
export function inclinacaoDaFolha(img: ImagemCinza): number {
  const { w, h } = img;
  const esc = binarizar(img, Math.max(15, Math.round(Math.min(w, h) / 25) | 1));
  const k = Math.max(3, Math.round(w / 260));
  const { vert } = tracosFinos(esc, w, h, k);
  const retas = hough(vert, w, h, true, { x1: 0, x2: w, y1: 0, y2: h }, Math.round(h * 0.12), Math.max(4, Math.round(w / 150)), 0.36)
    .sort((p, q) => q.votos - p.votos).slice(0, 12);
  return retas.length ? mediana(retas.map((r) => r.b)) : 0;
}

/**
 * Lê a grade. `total` = nº de questões esperado (do gabarito). Sem `total`,
 * aceita o que achar (para a foto do próprio gabarito).
 */
export function lerGrade(img: ImagemCinza, total?: number, diag?: Record<string, unknown>, kFator = 1): ResultadoDaGrade {
  const { w, h } = img;
  const vazio = (motivo: string): ResultadoDaGrade => ({ ok: false, motivo, questoes: {}, tabelas: [] });
  const esc = binarizar(img, Math.max(15, Math.round(Math.min(w, h) / 25) | 1));
  // Para medir o preenchimento, janela bem maior que um quadrado: com janela pequena,
  // o miolo de um quadrado pintado vira "claro" (a média local já é escura).
  const escPreench = binarizar(img, Math.max(31, Math.round(Math.min(w, h) / 6) | 1), 0.8);
  const k = Math.max(3, Math.round((w / 260) * kFator));
  const { vert, horiz } = tracosFinos(esc, w, h, k);

  // 1) verticais da página inteira
  const yc = h / 2;
  const vRetas = hough(vert, w, h, true, { x1: 0, x2: w, y1: 0, y2: h }, Math.round(h * 0.12), Math.max(4, Math.round(w / 150)))
    .map((r) => {
      const [y1, y2] = extensaoVertical(vert, w, h, r, yc);
      return { ...r, y1, y2, xm: r.a + r.b * ((y1 + y2) / 2 - yc) };
    })
    .filter((r) => r.y2 - r.y1 > h * 0.12)
    .sort((p, q) => p.xm - q.xm);

  if (diag) diag.verticais = vRetas.map((r) => ({ xm: Math.round(r.xm), y1: r.y1, y2: r.y2, votos: r.votos, b: r.b }));
  const grupos = tabelasDasVerticais(vRetas);
  // Inclinação das horizontais (com perspectiva, não é a mesma das verticais):
  // mediana das mais fortes numa busca larga; cada tabela procura em volta dela.
  const hFortes = hough(horiz, w, h, false, { x1: 0, x2: w, y1: 0, y2: h }, Math.round(w * 0.15), Math.max(4, Math.round(h / 150)), 0.36)
    .sort((p, q) => q.votos - p.votos).slice(0, 15);
  const bH = hFortes.length ? mediana(hFortes.map((r) => r.b)) : 0;
  if (!grupos.length) return vazio("Não achei a grade do cartão na foto.");

  const tabelas: { cols: typeof vRetas; linhas: Reta[]; xc: number }[] = [];
  for (const cols of grupos) {
    // A tabela vai de onde a MAIORIA das colunas começa até onde a maioria termina:
    // uma coluna que encostou num quadro de cima ou numa sombra não estica a tabela.
    const y1 = Math.max(0, Math.round(mediana(cols.map((c) => c.y1))) - 8);
    const y2 = Math.min(h, Math.round(mediana(cols.map((c) => c.y2))) + 8);
    const xEsq = Math.max(0, Math.floor(Math.min(cols[0].a + cols[0].b * (y1 - yc), cols[0].a + cols[0].b * (y2 - yc))) - 4);
    const xDir = Math.min(w, Math.ceil(Math.max(cols[5].a + cols[5].b * (y1 - yc), cols[5].a + cols[5].b * (y2 - yc))) + 4);
    const largura = cols[5].xm - cols[0].xm;
    const passoCol = largura / 5;
    const linhas = hough(horiz, w, h, false, { x1: xEsq, x2: xDir, y1, y2 }, Math.round(largura * 0.45), Math.max(4, Math.round(passoCol * 0.2)), 0.1, bH);
    if (linhas.length < 2) continue;
    // Linhas da grade são igualmente espaçadas: preenche as que faltaram e tira intrusas.
    const gaps = linhas.slice(1).map((l, i) => l.a - linhas[i].a);
    const passo = mediana(gaps.filter((g) => g > passoCol * 0.2));
    const limpas: Reta[] = [linhas[0]];
    for (let i = 1; i < linhas.length; i++) {
      const gap = linhas[i].a - limpas[limpas.length - 1].a;
      if (gap < passo * 0.6) continue; // dupla detecção / borda de quadrado pintado
      const faltam = Math.round(gap / passo) - 1;
      for (let f = 1; f <= faltam; f++) {
        const ant = limpas[limpas.length - 1];
        limpas.push({ a: ant.a + (linhas[i].a - ant.a) * (f / (faltam + 1)), b: (ant.b + linhas[i].b) / 2, votos: 0 });
      }
      limpas.push(linhas[i]);
    }
    // A tabela vai até onde as 6 linhas de coluna vão. Pintar várias vezes a mesma
    // coluna quebra o traço vertical e encurta a tabela achada pelo Hough; então
    // estende uma linha de cada vez, para cima e para baixo, enquanto a faixa nova
    // tiver as linhas de coluna (≥ 5 das 6). Quadro do cabeçalho e texto de
    // "Atenção" não têm, e param a extensão. Encaixa na linha horizontal real
    // mais próxima, se houver.
    const horizTodas = hough(horiz, w, h, false, { x1: xEsq, x2: xDir, y1: 0, y2: h }, Math.round(largura * 0.45), Math.max(4, Math.round(passoCol * 0.2)), 0.1, bH);
    const encaixar = (alvo: number, g: number, ref: Reta): Reta => {
      const perto = horizTodas.filter((r) => Math.abs(r.a - alvo) <= 0.3 * g);
      return perto.length ? perto.reduce((m, r) => (Math.abs(r.a - alvo) < Math.abs(m.a - alvo) ? r : m)) : { a: alvo, b: ref.b, votos: 0 };
    };
    const temColunas = (de: Reta, ate: Reta) => linhaDeGradeTemColunas(esc, escPreench, w, h, cols, yc, de, ate, (xEsq + xDir) / 2);
    const xIni = cols[0].a + cols[0].b * 0, xFim = cols[5].a;
    const linhaReal = (r: Reta) => horizontalExiste(esc, escPreench, w, h, r, xIni + 0.1 * passoCol, xFim - 0.1 * passoCol, (xEsq + xDir) / 2);
    // tira das pontas faixa sem colunas (linha de quadro contada como da tabela)
    while (limpas.length > 2 && !temColunas(limpas[0], limpas[1])) limpas.shift();
    while (limpas.length > 2 && !temColunas(limpas[limpas.length - 2], limpas[limpas.length - 1])) limpas.pop();
    // Tenta a linha real mais próxima e, se ela for de outra coisa (o quadro do
    // cabeçalho encostado na tabela), a posição pelo passo.
    for (let n = 0; n < 60 && limpas.length > 1; n++) {
      const g = limpas[1].a - limpas[0].a, alvo = limpas[0].a - g;
      const nova = [encaixar(alvo, g, limpas[0]), { a: alvo, b: limpas[0].b, votos: 0 }]
        .find((c) => c.a >= 0 && limpas[0].a - c.a >= 0.7 * g && (c.votos > 0 || linhaReal(c)) && temColunas(c, limpas[0]));
      if (!nova) break;
      limpas.unshift(nova);
    }
    for (let n = 0; n < 60 && limpas.length > 1; n++) {
      const u = limpas.length - 1, g = limpas[u].a - limpas[u - 1].a, alvo = limpas[u].a + g;
      const nova = [encaixar(alvo, g, limpas[u]), { a: alvo, b: limpas[u].b, votos: 0 }]
        .find((c) => c.a <= h && c.a - limpas[u].a >= 0.7 * g && (c.votos > 0 || linhaReal(c)) && temColunas(limpas[u], c));
      if (!nova) break;
      limpas.push(nova);
    }
    regularizar(limpas);
    if (diag) (diag.tabelas ??= [] as unknown[]) && (diag.tabelas as unknown[]).push({ cols: cols.map((c) => Math.round(c.a)), y1, y2, cruas: linhas.map((l) => [Math.round(l.a), l.votos]), passo, limpas: limpas.map((l) => Math.round(l.a)) });
    tabelas.push({ cols, linhas: limpas, xc: (xEsq + xDir) / 2 });
  }
  if (!tabelas.length) return vazio("Achei as colunas, mas não as linhas da grade.");

  // Ordem de leitura: tabela da esquerda primeiro; empate de coluna → a de cima.
  tabelas.sort((p, q) => p.cols[0].xm - q.cols[0].xm || p.linhas[0].a - q.linhas[0].a);
  const nLinhas = tabelas.map((t) => t.linhas.length - 1);
  let soma = nLinhas.reduce((s, n) => s + n, 0);
  // Cartão com linha de cabeçalho (A B C D E) em cada tabela: uma linha a mais por tabela.
  let pulaCabecalho = false;
  if (total && soma === total + tabelas.length) { pulaCabecalho = true; soma = total; }
  if (total && soma !== total) {
    return {
      ok: false, motivo: `A grade da foto tem ${soma} linhas de questão e o gabarito tem ${total}.`,
      questoes: {}, tabelas: tabelas.map((t) => ({ colunas: 5, linhas: t.linhas.length - 1 })),
    };
  }

  // Mede tudo primeiro: o tom da tinta sai da folha inteira.
  const medidas: { fracao: number; cinza: number }[][] = [];
  const tabelaDaLinha: number[] = [];
  for (const [ti, t] of tabelas.entries()) {
    for (let r = pulaCabecalho ? 1 : 0; r < t.linhas.length - 1; r++) {
      const linha: { fracao: number; cinza: number }[] = [];
      for (let c = 0; c < 5; c++) {
        const cantos = [
          cruzar(t.cols[c], yc, t.linhas[r], t.xc), cruzar(t.cols[c + 1], yc, t.linhas[r], t.xc),
          cruzar(t.cols[c], yc, t.linhas[r + 1], t.xc), cruzar(t.cols[c + 1], yc, t.linhas[r + 1], t.xc),
        ] as [number, number][];
        linha.push(medirQuadrado(escPreench, img, cantos));
      }
      medidas.push(linha);
      tabelaDaLinha.push(ti);
    }
  }
  const todos = medidas.flat();
  const cheios = todos.filter((m) => m.fracao >= 0.8).map((m) => m.cinza);
  const tinta = cheios.length ? mediana(cheios) : mediana(todos.map((m) => m.cinza).sort((a, b) => a - b).slice(0, Math.max(1, Math.floor(todos.length * 0.05))));

  const questoes: Record<number, QuestaoLida> = {};
  medidas.forEach((linha, i) => {
    // Papel = o quadrado mais claro na vizinhança (2 linhas acima/abaixo, 1 coluna de
    // cada lado, mesma tabela). Sombra e vinheta escurecem a folha aos poucos; perto do
    // quadrado sempre há papel limpo no mesmo tom. Conta o menor dos dois sinais:
    // pixel escuro (fração) e contraste com esse papel.
    const preenchimento = linha.map((m, c) => {
      let papel = m.cinza;
      for (let d = -2; d <= 2; d++) {
        const viz = medidas[i + d];
        if (!viz || tabelaDaLinha[i + d] !== tabelaDaLinha[i]) continue;
        for (let e = -1; e <= 1; e++) if (viz[c + e]) papel = Math.max(papel, viz[c + e].cinza);
      }
      const faixa = Math.max(20, papel - tinta);
      const contraste = Math.min(1, Math.max(0, (papel - m.cinza) / faixa));
      return Math.round(Math.min(m.fracao, contraste) * 100) / 100;
    });
    questoes[i + 1] = { ...classificarLinha(preenchimento), preenchimento };
  });
  return {
    ok: true, questoes,
    tabelas: tabelas.map((t) => ({ colunas: 5, linhas: t.linhas.length - 1 - (pulaCabecalho ? 1 : 0) })),
    bordas: tabelas.map((t) => ({ topo: t.linhas[0].a + t.linhas[0].b * (w / 2 - t.xc), base: t.linhas[t.linhas.length - 1].a + t.linhas[t.linhas.length - 1].b * (w / 2 - t.xc), passo: (t.linhas[t.linhas.length - 1].a - t.linhas[0].a) / (t.linhas.length - 1) })),
  } as ResultadoDaGrade;
}

/**
 * As tabelas de um cartão começam na mesma altura (o cabeçalho fica em cima). Se
 * as de tamanhos diferentes terminam juntas mas começam desalinhadas, a foto está
 * de cabeça para baixo — e a numeração sairia trocada sem ninguém ver. Topo e base
 * são medidos no meio da foto, para a inclinação não contar como desalinhamento.
 */
function orientacaoPlausivel(r: ResultadoDaGrade): boolean {
  const b = r.bordas ?? [];
  if (b.length < 2) return true;
  const passo = mediana(b.map((x) => x.passo));
  const topos = b.map((x) => x.topo), bases = b.map((x) => x.base);
  const difTopo = Math.max(...topos) - Math.min(...topos), difBase = Math.max(...bases) - Math.min(...bases);
  // Tabelas do mesmo tamanho não dizem nada (a leitura por IA, comparada depois, pega).
  if (difTopo <= passo * 0.6 && difBase <= passo * 0.6) return true;
  return difTopo < difBase;
}

/**
 * Lê direto de uma foto (data URL ou buffer). Reduz para ~1000 px de largura,
 * estica o contraste e, se a grade não fecha, tenta a foto deitada e de ponta-cabeça.
 */
export async function lerGradeDaFoto(foto: string | Buffer, total?: number, diag?: Record<string, unknown>): Promise<ResultadoDaGrade> {
  const sharp = (await import("sharp")).default;
  const buf = typeof foto === "string" ? Buffer.from(foto.split(",")[1] || "", "base64") : foto;
  let primeiro: ResultadoDaGrade | null = null;
  for (const giro of [0, 180, 90, 270]) {
    const cinza = async (graus: number) => {
      // endireita (graus) sobre fundo branco e só então reduz a 1000 px
      const base = await sharp(buf).rotate().rotate(giro).grayscale().normalize().png().toBuffer();
      const girada = graus ? await sharp(base).rotate(graus, { background: "#ffffff" }).toBuffer() : base;
      const { data, info } = await sharp(girada).resize({ width: 1000, withoutEnlargement: false })
        .toColourspace("b-w").raw().toBuffer({ resolveWithObject: true });
      if (info.channels !== 1) throw new Error("imagem em tons de cinza esperada");
      return { w: info.width, h: info.height, px: new Uint8Array(data.buffer, data.byteOffset, data.length) };
    };
    let img = await cinza(0);
    const b = inclinacaoDaFolha(img);
    // vertical x = a + b·y (b > 0: a base escorrega para a direita); o sharp gira no
    // sentido horário, e girar atan(b) graus põe a base de volta embaixo do topo
    if (Math.abs(b) > 0.02) img = await cinza((Math.atan(b) * 180) / Math.PI);
    // Foto borrada alarga as linhas da grade: segunda tentativa aceita traço mais grosso.
    for (const kFator of [1, 1.8]) {
      const r = lerGrade(img, total, giro === 0 && kFator === 1 ? diag : undefined, kFator);
      primeiro ??= r;
      if (r.ok && orientacaoPlausivel(r)) return { ...r, giro };
    }
  }
  return primeiro!;
}

/** Marcação inequívoca: um quadrado bem cheio e os outros quatro limpos. */
export function nitida(l: QuestaoLida): boolean {
  if (l.certeza !== "alta" || l.marca === null || l.marca === "*") return false;
  const ordem = [...l.preenchimento].sort((a, b) => b - a);
  return ordem[0] >= 0.75 && ordem[1] <= 0.2;
}

/** Mais que isto da folha para conferir = foto ruim: o cartão inteiro vai para conferência. */
export const LIMITE_DE_DUVIDAS = 0.3;

/**
 * Resultado final quando a grade fecha. A GRADE DECIDE SOZINHA (04/12, depois do
 * 1º lote real): no cartão do simulado a IA lia pior que a grade e, conferindo,
 * mandava dezenas de questões certas para conferência. A IA fica só para nome e nº.
 *
 * - letra com certeza alta (um quadrado pintado, os outros limpos) → vale;
 * - branco limpo → fica em branco (pedido da coordenação);
 * - duas marcadas, lápis fraco, rasura → conferência;
 * - mais de 30% da folha em conferência → `refazer` (foto ruim: confira o cartão todo).
 * A proteção contra linhas desencontradas é a própria grade: ela só fecha com o
 * número exato de linhas do gabarito.
 */
export function resultadoDaGrade(grade: ResultadoDaGrade, total: number): Consenso {
  const respostas: Marca[] = [];
  const revisar: number[] = [];
  const motivos: Record<number, string> = {};
  const marcar = (q: number, motivo: string) => { revisar.push(q); motivos[q] = motivo; };
  for (let q = 1; q <= total; q++) {
    const g = grade.questoes[q];
    if (!g) { respostas.push(null); marcar(q, "Não foi lida"); continue; }
    respostas.push(g.marca);
    if (g.marca === "*") marcar(q, "Duas ou mais marcadas");
    else if (g.certeza === "baixa") marcar(q, g.marca === null ? "Em branco ou marcação muito fraca" : `Marcação pouco nítida (${g.marca})`);
  }
  const concordancia = total ? (total - revisar.length) / total : 0;
  return { respostas, revisar, motivos, concordancia, refazer: total > 0 && revisar.length / total > LIMITE_DE_DUVIDAS };
}

/** Abaixo disto, a grade e a IA discordam demais: a grade pode ter sido achada errada. */
export const CONCORDANCIA_GRADE_IA = 0.6;

/**
 * Junta a leitura da GRADE (medida, primária) com a leitura da IA (conferência).
 *
 * - Marcação nítida na grade vale sozinha — é medida, não interpretada — desde que
 *   grade e IA concordem na folha como um todo (≥ 60% das questões marcadas).
 * - Marcação alta mas não nítida só passa se a IA disser a mesma letra.
 * - Branco limpo fica em branco (sem conferência); dupla, lápis fraco ou divergência → conferência.
 * - Se grade e IA concordam pouco na folha toda, a grade pode ter casado as linhas
 *   errado: então NENHUMA divergência passa sozinha.
 */
export function combinarGradeEIA(grade: ResultadoDaGrade, ia: MapaDeLeitura, total: number): Consenso {
  const respostas: Marca[] = [];
  const revisar: number[] = [];
  const motivos: Record<number, string> = {};
  const marcar = (q: number, motivo: string) => { revisar.push(q); motivos[q] = motivo; };

  const comLetra = Object.entries(grade.questoes).filter(([, l]) => l.certeza === "alta" && l.marca && l.marca !== "*");
  const lidasPelaIA = comLetra.filter(([q]) => ia[Number(q)]);
  const batem = lidasPelaIA.filter(([q, l]) => ia[Number(q)].marca === l.marca).length;
  // Sem IA (falhou, ou leu pouco), a concordância não diz nada: vale a grade.
  const concordanciaIA = lidasPelaIA.length >= Math.max(5, comLetra.length / 2) ? batem / lidasPelaIA.length : 1;
  const desconfiar = concordanciaIA < CONCORDANCIA_GRADE_IA;

  let aceitas = 0;
  for (let q = 1; q <= total; q++) {
    const g = grade.questoes[q];
    const x = ia[q];
    if (!g) { respostas.push(x?.marca ?? null); marcar(q, "Não foi lida"); continue; }
    respostas.push(g.marca);
    const naIA = x ? ` (IA: ${nomeDaMarca(x.marca)})` : "";
    if (g.marca === "*") { marcar(q, "Duas ou mais marcadas"); continue; }
    if (g.marca === null) {
      // Questão que o aluno não respondeu fica em branco, sem conferência (pedido da
      // coordenação, 04/12). Só vai para conferência se há sinal de lápis fraco no
      // quadrado, ou se a IA viu uma letra ali.
      if (g.certeza === "baixa") { marcar(q, `Em branco ou marcação muito fraca${naIA}`); continue; }
      if (x && x.marca !== null) { marcar(q, `Grade leu branco, IA leu ${nomeDaMarca(x.marca)}`); continue; }
      aceitas++;
      continue;
    }
    if (g.certeza === "baixa") { marcar(q, `Marcação pouco nítida (${g.marca})${naIA}`); continue; }
    const iaConcorda = x?.marca === g.marca;
    if (iaConcorda || (nitida(g) && !desconfiar)) { aceitas++; continue; }
    marcar(q, x ? `Grade leu ${g.marca}, IA leu ${nomeDaMarca(x.marca)}` : `Marcação ${g.marca} sem confirmação`);
  }
  const concordancia = total ? aceitas / total : 0;
  return { respostas, revisar, motivos, concordancia, refazer: desconfiar };
}
