/**
 * Correção do Simulado Pré-Etec por foto (pedido da coordenação, 21/11).
 *
 * A equipe manda a foto do gabarito certo e as fotos dos cartões dos alunos. A
 * IA só LÊ (nome escrito, nº de inscrição e as bolinhas marcadas); quem corrige
 * é este arquivo, comparando com o gabarito — para a nota não depender do
 * humor do modelo, e para a equipe poder corrigir a leitura na tela e a nota
 * mudar na hora.
 *
 * Regras puras: mesma conta na tela e no Excel. Prova: scripts/test-correcao-gabarito.ts.
 */
import { normalizarNome } from "@/lib/primeiro-acesso";

/** "A".."E"; null = em branco; "*" = mais de uma marcada (anula a questão). */
export type Marca = "A" | "B" | "C" | "D" | "E" | "*" | null;
export const LETRAS = ["A", "B", "C", "D", "E"] as const;

/** O que a IA devolve de um cartão. */
export interface LeituraDoCartao {
  nome: string | null;
  inscricao: string | null;
  respostas: Marca[]; // índice 0 = questão 1
}

export type ResultadoDaQuestao = "certa" | "errada" | "branco" | "anulada";

export interface Correcao {
  acertos: number;
  total: number;
  porQuestao: ResultadoDaQuestao[];
}

/** Normaliza o que vem da IA (ou de quem edita) para uma Marca. */
export function marca(v: unknown): Marca {
  const s = String(v ?? "").trim().toUpperCase();
  if (!s || ["-", "NULL", "BRANCO", "NENHUMA"].includes(s)) return null;
  if (s === "*") return "*";
  const letras = s.replace(/[\s,/;]+/g, "");
  if (/^[A-E]$/.test(letras)) return letras as Marca;
  if (/^[A-E]{2,5}$/.test(letras)) return "*"; // duas ou mais marcadas
  return null;
}

/** Converte {"1":"A","2":"B"} ou ["A","B"] numa lista de Marcas do tamanho certo. */
export function respostasDe(entrada: unknown, total?: number): Marca[] {
  let lista: Marca[] = [];
  if (Array.isArray(entrada)) lista = entrada.map(marca);
  else if (entrada && typeof entrada === "object") {
    const obj = entrada as Record<string, unknown>;
    const n = Math.max(0, ...Object.keys(obj).map((k) => Number(k)).filter((k) => Number.isInteger(k) && k > 0 && k <= 300));
    lista = Array.from({ length: n }, (_, i) => marca(obj[String(i + 1)]));
  }
  if (total !== undefined) {
    if (lista.length > total) lista = lista.slice(0, total);
    while (lista.length < total) lista.push(null);
  }
  return lista;
}

/**
 * Corrige pelo gabarito. Questão com gabarito em branco ou "*" é ANULADA no
 * gabarito: conta como certa para todos (é o costume de vestibular quando a
 * banca anula uma questão).
 */
export function corrigir(chave: Marca[], respostas: Marca[]): Correcao {
  const porQuestao: ResultadoDaQuestao[] = chave.map((g, i) => {
    const r = respostas[i] ?? null;
    if (g === null || g === "*") return "certa";
    if (r === null) return "branco";
    if (r === "*") return "anulada";
    return r === g ? "certa" : "errada";
  });
  return { acertos: porQuestao.filter((q) => q === "certa").length, total: chave.length, porQuestao };
}

/**
 * Detecta leituras em que a IA inventou um padrão repetitivo (ex.: A-B-C-D-E em
 * sequência ou quase todas com a mesma letra) em vez de ler as bolinhas reais.
 */
export function leituraSuspeita(respostas: Marca[]): string | null {
  const marcadas = respostas.filter((r): r is Exclude<Marca, null> => r !== null);
  if (marcadas.length < 20) return null;

  const contagem = new Map<string, number>();
  for (const r of marcadas) contagem.set(r, (contagem.get(r) ?? 0) + 1);
  const maxFreq = Math.max(...contagem.values());
  if (maxFreq / marcadas.length >= 0.85) {
    return "Leitura suspeita (quase todas as questões com a mesma letra). Confira ou lance manualmente.";
  }

  const cauda = respostas.slice(Math.min(15, Math.floor(respostas.length / 3)));
  if (cauda.length >= 20 && cauda.every((r) => r !== null)) {
    for (let periodo = 1; periodo <= 6; periodo++) {
      let iguais = 0;
      for (let i = 0; i < cauda.length; i++) {
        if (cauda[i] === cauda[i % periodo]) iguais++;
      }
      if (iguais / cauda.length >= 0.9) {
        return "Leitura suspeita (sequência repetida gerada pela foto). Confira ou lance na aba Pesquisar aluno.";
      }
    }
  }
  return null;
}

// ── Leitura da IA: formato fixo, duas leituras e consenso (04/12) ─────────
//
// A IA devolve SÓ {questao, marcada, certeza} por número (schema fixo). Quem
// decide é o código: duas leituras independentes da mesma foto (folha inteira
// e recortes ampliados) precisam concordar, com certeza alta, para a questão
// passar sozinha. Divergência, duas marcadas, em branco, certeza baixa ou
// número que faltou vão para `revisar` — e o cartão só é lançado depois que a
// equipe confere. Errar para o lado da revisão é o que se quer: uma letra
// errada que passa calada vira nota errada de aluno.

export type Certeza = "alta" | "baixa";
export interface LeituraDaQuestao { marca: Marca; certeza: Certeza }
/** questão (1..N) → leitura. Questão ausente = a leitura não viu aquela linha. */
export type MapaDeLeitura = Record<number, LeituraDaQuestao>;

/** Valores que a IA pode devolver em `marcada` (schema fixo). */
export const MARCADAS_DA_IA = ["A", "B", "C", "D", "E", "BRANCO", "DUPLA"] as const;

/**
 * Lê `{itens: [{questao, marcada, certeza}]}`. Número fora de 1..300 é
 * ignorado; número repetido na MESMA leitura (sinal de linha trocada) fica
 * com certeza baixa — e com a letra da primeira vez, se as duas divergem.
 */
export function itensDaIA(entrada: unknown): MapaDeLeitura {
  const mapa: MapaDeLeitura = {};
  const itens = (entrada && typeof entrada === "object" ? (entrada as { itens?: unknown }).itens : null);
  if (!Array.isArray(itens)) return mapa;
  for (const it of itens) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const q = Number(o.questao ?? o.q);
    if (!Number.isInteger(q) || q < 1 || q > 300) continue;
    const bruto = String(o.marcada ?? "").trim().toUpperCase();
    const m: Marca = bruto === "DUPLA" ? "*" : bruto === "BRANCO" ? null : marca(bruto);
    const certeza: Certeza = o.certeza === "alta" ? "alta" : "baixa";
    const ja = mapa[q];
    if (ja) {
      mapa[q] = { marca: ja.marca, certeza: "baixa" };
      continue;
    }
    mapa[q] = { marca: m, certeza };
  }
  return mapa;
}

/**
 * Junta as leituras dos recortes sobrepostos numa leitura só. Recortes que
 * concordam confirmam (alta só se todos disseram alta); letra contra letra
 * diferente, ou letra contra branco, fica com a mais votada e certeza baixa.
 */
export function mesclarRecortes(mapas: MapaDeLeitura[]): MapaDeLeitura {
  const saida: MapaDeLeitura = {};
  const numeros = new Set(mapas.flatMap((m) => Object.keys(m).map(Number)));
  for (const q of numeros) {
    const vistos = mapas.map((m) => m[q]).filter(Boolean) as LeituraDaQuestao[];
    const votos = new Map<string, number>();
    for (const v of vistos) votos.set(String(v.marca), (votos.get(String(v.marca)) ?? 0) + 1);
    if (votos.size === 1) {
      saida[q] = { marca: vistos[0].marca, certeza: vistos.every((v) => v.certeza === "alta") ? "alta" : "baixa" };
      continue;
    }
    // Discordância: letra (ou dupla) vence branco; entre letras, a mais votada.
    const candidatos = [...votos.entries()].filter(([k]) => k !== "null").sort((a, b) => b[1] - a[1]);
    const escolhida = candidatos.length ? candidatos[0][0] : "null";
    saida[q] = { marca: escolhida === "null" ? null : (escolhida as Marca), certeza: "baixa" };
  }
  return saida;
}

export interface Consenso {
  /** Melhor palpite por questão (índice 0 = questão 1). */
  respostas: Marca[];
  /** Questões (1..N) que a equipe precisa conferir antes de lançar. */
  revisar: number[];
  /** Por que cada questão foi para revisão (questão → texto curto). */
  motivos: Record<number, string>;
  /** Fração das questões em que as duas leituras deram a mesma marca. */
  concordancia: number;
  /** Leituras discordam demais (foto torta/cortada, linhas trocadas): refazer a foto ou lançar à mão. */
  refazer: boolean;
}

export const nomeDaMarca = (m: Marca) => (m === null ? "branco" : m === "*" ? "duas marcadas" : m);

/** Abaixo disto as duas leituras não estão vendo a mesma folha: o cartão inteiro vai para conferência. */
export const CONCORDANCIA_MINIMA = 0.7;

/**
 * Consenso entre a leitura dos recortes (`a`, ampliada) e a da folha inteira
 * (`b`). Só passa sozinha a questão em que as duas viram a MESMA letra A–E com
 * certeza alta. O palpite, quando divergem, é o do recorte (mais ampliado).
 */
export function consolidar(a: MapaDeLeitura, b: MapaDeLeitura, total: number): Consenso {
  const respostas: Marca[] = [];
  const revisar: number[] = [];
  const motivos: Record<number, string> = {};
  let iguais = 0;
  const marcar = (q: number, motivo: string) => { revisar.push(q); motivos[q] = motivo; };

  for (let q = 1; q <= total; q++) {
    const x = a[q], y = b[q];
    if (!x && !y) { respostas.push(null); marcar(q, "Não foi lida"); continue; }
    if (!x || !y) {
      const so = (x ?? y)!;
      respostas.push(so.marca);
      marcar(q, `Lida só uma vez (${nomeDaMarca(so.marca)})`);
      continue;
    }
    if (x.marca !== y.marca) {
      respostas.push(x.marca);
      marcar(q, `Leituras diferentes: ${nomeDaMarca(x.marca)} ou ${nomeDaMarca(y.marca)}`);
      continue;
    }
    iguais++;
    respostas.push(x.marca);
    if (x.marca === "*") marcar(q, "Duas ou mais marcadas");
    // Branco nas duas leituras, com certeza: o aluno não respondeu — fica em branco.
    else if (x.marca === null) { if (x.certeza === "baixa" || y.certeza === "baixa") marcar(q, "Em branco ou marcação fraca"); }
    else if (x.certeza === "baixa" || y.certeza === "baixa") marcar(q, `Marcação pouco nítida (${x.marca})`);
  }
  const concordancia = total ? iguais / total : 0;
  return { respostas, revisar, motivos, concordancia, refazer: total > 0 && concordancia < CONCORDANCIA_MINIMA };
}

/** Compatibilidade: mescla mapas simples (questão → marca) como antes. */
export function mesclarLeituras(
  leituras: Record<number, Marca>[],
  total?: number,
): { respostas: Marca[]; conflitos: number[] } {
  const mapas: MapaDeLeitura[] = leituras.map((l) =>
    Object.fromEntries(Object.entries(l).map(([k, v]) => [Number(k), { marca: v, certeza: "alta" as Certeza }])));
  const m = mesclarRecortes(mapas);
  const maxQ = total ?? Math.max(0, ...Object.keys(m).map(Number));
  const respostas: Marca[] = [];
  const conflitos: number[] = [];
  for (let q = 1; q <= maxQ; q++) {
    respostas.push(m[q]?.marca ?? null);
    const vistos = leituras.map((l) => l[q]).filter((v) => v !== undefined && v !== null);
    if (new Set(vistos).size > 1) conflitos.push(q);
  }
  return { respostas, conflitos };
}

// ── Achar o aluno ───────────────────────────────────────────────────────────
export interface Inscrito {
  id: string;
  numero: number;
  protocolo: string;
  nome: string;
  sala: number | null;
}

export type Confianca = "numero" | "nome" | "parecido" | "nenhum";

export interface Achado {
  inscrito: Inscrito | null;
  confianca: Confianca;
  /** Outros que também batem (para a equipe escolher). */
  alternativas: Inscrito[];
}

/**
 * Letras que a letra de mão (principalmente cursiva) faz parecerem iguais: trocar uma
 * pela outra custa meio erro, não um inteiro ("Vedra" ~ "Pedro", "Mizael" ~ "Miguel").
 */
const CONFUNDEM = ["ao", "oe", "ae", "nm", "nu", "mu", "ij", "il", "jl", "gq", "gy", "qy", "pv", "bh", "bl", "hl", "ce", "rn", "td", "fs", "zr", "cl", "dl"];
const PARES_CONFUNDIDOS = new Set(CONFUNDEM.flatMap((p) => [p, p[1] + p[0]]));
const custoDaTroca = (x: string, y: string) => (x === y ? 0 : PARES_CONFUNDIDOS.has(x + y) ? 0.5 : 1);

/** Distância de edição (para letra de mão lida errada: "Lucaz" ~ "Lucas"). */
function distancia(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  let ant = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + custoDaTroca(a[i - 1], b[j - 1]));
    ant = cur;
  }
  return ant[n];
}

const PREPOSICOES = new Set(["de", "da", "do", "das", "dos", "e"]);
const palavras = (s: string) => normalizarNome(s).split(" ").filter((p) => p && !PREPOSICOES.has(p));

/** 0–1: quanto o nome lido parece com o nome cadastrado (palavra a palavra, tolera erro de leitura). */
export function semelhanca(lido: string, cadastrado: string): number {
  const a = palavras(lido), b = palavras(cadastrado);
  if (!a.length || !b.length) return 0;
  let soma = 0;
  for (const p of a) {
    let melhor = 0;
    for (const q of b) {
      const d = distancia(p, q);
      const s = 1 - d / Math.max(p.length, q.length);
      if (s > melhor) melhor = s;
    }
    soma += melhor;
  }
  // Primeiro nome errado pesa: "Ana" lida como "Ama" ainda passa, mas "João" ≠ "Pedro".
  const primeiro = 1 - distancia(a[0], b[0]) / Math.max(a[0].length, b[0].length);
  const base = soma / Math.max(a.length, Math.min(b.length, a.length + 1));
  return primeiro < 0.5 ? base * 0.6 : base;
}

/**
 * Acha o inscrito do cartão. O nº de inscrição, se legível e existente, ganha
 * de tudo (desde que o nome não contradiga de vez). Depois, o nome: ≥ 0,85 é
 * "nome"; 0,6–0,85 é "parecido" (a tela pede para conferir).
 */
export function acharAluno(
  leitura: Pick<LeituraDoCartao, "nome" | "inscricao"> & { sala?: number | null },
  inscritos: Inscrito[],
): Achado {
  const num = Number(String(leitura.inscricao ?? "").replace(/\D/g, "").slice(-4));
  if (num > 0) {
    const porNumero = inscritos.find((i) => i.numero === num);
    if (porNumero && (!leitura.nome || semelhanca(leitura.nome, porNumero.nome) >= 0.45)) {
      return { inscrito: porNumero, confianca: "numero", alternativas: [] };
    }
  }
  if (!leitura.nome || !normalizarNome(leitura.nome)) return { inscrito: null, confianca: "nenhum", alternativas: [] };
  // A sala do simulado escrita no cartão estreita a busca: na mesma sala, um nome meio
  // errado ainda é o aluno (são ~40); fora dela, o mesmo nome valeria menos.
  const sala = leitura.sala ?? null;
  const todos = inscritos
    .map((i) => {
      const s = semelhanca(leitura.nome!, i.nome);
      return { i, s, na: sala !== null && i.sala === sala, nota: s + (sala !== null && i.sala === sala ? 0.1 : 0) };
    })
    .sort((x, y) => y.nota - x.nota);
  const notas = todos.filter((x) => x.s >= 0.6 || (x.na && x.s >= 0.5));
  if (!notas.length) {
    // Ninguém passou: ainda assim oferece os mais parecidos para a equipe escolher na lista.
    const sugeridos = todos.filter((x) => x.s >= 0.4).slice(0, 5).map((x) => x.i);
    return { inscrito: null, confianca: "nenhum", alternativas: sugeridos };
  }
  const [melhor, ...resto] = notas;
  const empatados = resto.filter((x) => melhor.nota - x.nota < 0.05).map((x) => x.i);
  const confianca: Confianca = melhor.s >= 0.85 && !empatados.length ? "nome" : "parecido";
  return { inscrito: melhor.i, confianca, alternativas: [...empatados, ...resto.filter((x) => !empatados.includes(x.i)).map((x) => x.i)].slice(0, 5) };
}

/** Linha do Excel de resultados. */
export function linhaDoResultado(
  r: { nomeLido: string | null; inscrito: Inscrito | null; correcao: Correcao | null; respostas: Marca[] },
): Record<string, string | number> {
  const linha: Record<string, string | number> = {
    "Nº de inscrição": r.inscrito ? r.inscrito.protocolo.split("-").pop()! : "",
    "Nome (inscrição)": r.inscrito?.nome ?? "",
    "Nome lido no cartão": r.nomeLido ?? "",
    Sala: r.inscrito?.sala ?? "",
    Acertos: r.correcao?.acertos ?? "",
    Questões: r.correcao?.total ?? "",
    "%": r.correcao && r.correcao.total ? Math.round((r.correcao.acertos / r.correcao.total) * 1000) / 10 : "",
  };
  r.respostas.forEach((m, i) => { linha[`Q${i + 1}`] = m ?? ""; });
  return linha;
}
