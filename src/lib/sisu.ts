/**
 * SISU: a conta do aluno e a importação feita pela secretaria.
 *
 * Duas decisões moram aqui, e as duas existem porque o SISU não nos dá uma API:
 *
 * 1. A nota de corte parcial entra por **importação diária** (planilha colada
 *    pela secretaria), não por leitura automática do site do MEC. O servidor
 *    do SISU recusa acesso automático, e uma ferramenta que cai na semana da
 *    inscrição é pior do que uma que depende de alguém colar a planilha.
 * 2. O servidor **refaz a leitura** da planilha (`lerOfertas`/`lerCortes`) em
 *    vez de aceitar o que o navegador já tratou. A prévia na tela usa as mesmas
 *    funções, então o que a secretaria vê é o que será gravado.
 *
 * A nota calculada aqui é estimativa: vale a que o SISU mostrar. A nota de corte
 * parcial também muda a cada dia até o fim da inscrição.
 */

export const EDICAO_ATUAL = 2027;
/** O edital da edição 2027 aceita as notas dos três últimos ENEM. */
export const ANOS_DE_ENEM = [2026, 2025, 2024] as const;

export const AREAS = ["ling", "ch", "cn", "mat", "red"] as const;
export type Area = (typeof AREAS)[number];
export type Notas = Record<Area, number>;
export type Pesos = Record<Area, number>;
export type Minimos = Record<Area, number | null>;

export const ROTULO_DA_AREA: Record<Area, string> = {
  ling: "Linguagens",
  ch: "Ciências Humanas",
  cn: "Ciências da Natureza",
  mat: "Matemática",
  red: "Redação",
};

export const NOTA_MAXIMA = 1000;
/** Quantos pontos acima do corte contam como "folga" (o corte parcial ainda pode subir). */
export const MARGEM_DE_FOLGA = 20;
/** Quantos pontos abaixo do corte ainda contam como "quase". */
export const MARGEM_DE_QUASE = 20;
export const MAXIMO_DE_LINHAS = 6000;

/** Duas casas, com meio-ponto para longe do zero. O 1e-9 evita que 10,555 vire 10,55 por erro de ponto flutuante. */
const arredondar = (n: number) => Math.sign(n) * (Math.round((Math.abs(n) + 1e-9) * 100) / 100);

/* ─── Números e datas ─────────────────────────────────────────── */

/** "685,4", "685.4" e "1.000,00" viram número; o resto é `null`. */
export function numeroDe(valor: unknown): number | null {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== "string") return null;
  let t = valor.trim().replace(/\s/g, "");
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) t = t.replace(/\./g, "").replace(",", ".");
  else if (t.includes(",")) t = t.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Nota de prova: 0 a 1000. Vazio ou fora da faixa é `null`. */
export function notaValida(valor: unknown): number | null {
  const n = numeroDe(valor);
  return n !== null && n >= 0 && n <= NOTA_MAXIMA ? arredondar(n) : null;
}

/** Data de hoje em Brasília (`AAAA-MM-DD`): o servidor roda em UTC. */
export function hojeEmBrasilia(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

export const ehDataISO = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [a, m, d] = s.split("-").map(Number);
  const x = new Date(Date.UTC(a, m - 1, d));
  return x.getUTCFullYear() === a && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};

/** "2027-01-20" → "20/01". Monta pelas partes: `new Date("2027-01-20")` seria UTC e atrasaria um dia à noite. */
/** "23/01". Com `edicao`, a data de outro ano leva o ano ("23/01/2026"): corte antigo não pode parecer deste ano. */
export function rotuloDaData(iso: string | null | undefined, edicao?: number): string {
  if (!iso || !ehDataISO(iso.slice(0, 10))) return "";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return edicao !== undefined && +a !== edicao ? `${d}/${m}/${a}` : `${d}/${m}`;
}

/** O corte é de um SISU anterior ao da edição atual (ex.: o de janeiro de 2026 aparecendo em dezembro). */
export function ehDeEdicaoAnterior(iso: string, edicao: number = EDICAO_ATUAL): boolean {
  return +iso.slice(0, 4) < edicao;
}

/* ─── A conta ─────────────────────────────────────────────────── */

export function pesosValidos(p: Pesos): boolean {
  return AREAS.every((a) => Number.isFinite(p[a]) && p[a] >= 0 && p[a] <= 10) && AREAS.some((a) => p[a] > 0);
}

/**
 * Média ponderada pelos pesos do curso, com o bônus (%) da universidade, se houver.
 * `null` quando os pesos não fecham (soma zero) ou falta nota.
 */
export function notaPonderada(notas: Notas, pesos: Pesos, bonusPct = 0): number | null {
  if (!pesosValidos(pesos)) return null;
  if (!AREAS.every((a) => Number.isFinite(notas[a]))) return null;
  const soma = AREAS.reduce((s, a) => s + pesos[a], 0);
  const media = AREAS.reduce((s, a) => s + notas[a] * pesos[a], 0) / soma;
  const bonus = Number.isFinite(bonusPct) && bonusPct > 0 ? bonusPct : 0;
  return arredondar(media * (1 + bonus / 100));
}

/** Áreas abaixo da nota mínima que o curso exige (a redação zerada barra em qualquer curso). */
export function minimosNaoAtendidos(notas: Notas, minimos: Minimos): Area[] {
  return AREAS.filter((a) => {
    if (a === "red" && notas.red === 0) return true;
    const m = minimos[a];
    return m !== null && m !== undefined && notas[a] < m;
  });
}

export interface NotasDoAno { ano: number; notas: Notas }
export interface MelhorEdicao {
  ano: number;
  nota: number;
  /** Áreas que barram esta edição neste curso. Vazio = a nota vale. */
  barradoEm: Area[];
}

/**
 * O SISU usa, curso a curso, a maior média entre as edições do ENEM que o aluno
 * quer usar. Edição que não atinge o mínimo do curso não conta; se nenhuma
 * atinge, devolve a melhor mesmo assim, marcada como barrada, para a tela
 * explicar o motivo em vez de sumir com o curso.
 */
export function melhorEdicao(edicoes: NotasDoAno[], pesos: Pesos, bonusPct: number, minimos: Minimos): MelhorEdicao | null {
  const contas = edicoes
    .map((e) => ({ ano: e.ano, nota: notaPonderada(e.notas, pesos, bonusPct), barradoEm: minimosNaoAtendidos(e.notas, minimos) }))
    .filter((c): c is MelhorEdicao => c.nota !== null);
  if (!contas.length) return null;
  const maior = (xs: MelhorEdicao[]) => xs.reduce((a, b) => (b.nota > a.nota ? b : a));
  const aptas = contas.filter((c) => c.barradoEm.length === 0);
  return maior(aptas.length ? aptas : contas);
}

export type Faixa = "folga" | "dentro" | "quase" | "longe" | "sem_corte";
export interface Situacao { faixa: Faixa; diferenca: number | null; texto: string }

/** Onde a nota do aluno cai em relação à nota de corte (parcial) da modalidade. */
export function situacao(nota: number, corte: number | null | undefined): Situacao {
  if (corte === null || corte === undefined || !Number.isFinite(corte)) {
    return { faixa: "sem_corte", diferenca: null, texto: "Ainda sem nota de corte para esta modalidade" };
  }
  const dif = arredondar(nota - corte);
  const pts = (n: number) => `${Math.abs(n).toFixed(2).replace(".", ",")} pontos`;
  if (dif >= MARGEM_DE_FOLGA) return { faixa: "folga", diferenca: dif, texto: `${pts(dif)} acima do corte` };
  if (dif >= 0) return { faixa: "dentro", diferenca: dif, texto: `${pts(dif)} acima do corte, com pouca folga` };
  if (dif >= -MARGEM_DE_QUASE) return { faixa: "quase", diferenca: dif, texto: `${pts(dif)} abaixo do corte` };
  return { faixa: "longe", diferenca: dif, texto: `${pts(dif)} abaixo do corte` };
}

export interface PontoDoCorte { data: string; nota: number }

/** Quanto o corte andou entre a primeira e a última leitura (precisa de duas). */
export function variacaoDoCorte(historico: PontoDoCorte[]): { delta: number; desde: string } | null {
  if (historico.length < 2) return null;
  const ord = [...historico].sort((a, b) => a.data.localeCompare(b.data));
  return { delta: arredondar(ord[ord.length - 1].nota - ord[0].nota), desde: ord[0].data };
}

/* ─── Texto: busca e nomes ────────────────────────────────────── */

export const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Texto da busca guardado na oferta: minúsculo, sem acento, só letras, números e espaço. */
export function textoDeBusca(...partes: Array<string | null | undefined>): string {
  return semAcento(partes.filter(Boolean).join(" ")).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Palavras do que o aluno digitou, já seguras para virar `ilike '%palavra%'` (sem `%`, `,`, `(`, `*`…). */
export function palavrasDaBusca(q: string): string[] {
  return textoDeBusca(q).split(" ").filter((p) => p.length >= 2).slice(0, 6);
}

export function rotuloDaModalidade(m: string): string {
  return m === "AC" ? "Ampla concorrência" : m;
}

export function modalidadeNormalizada(s: string): string {
  const t = semAcento(s).trim().replace(/\s+/g, " ").toUpperCase();
  if (t === "AMPLA CONCORRENCIA") return "AC";
  return t.slice(0, 80);
}

const UFS = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

/* ─── Planilha colada pela secretaria ─────────────────────────── */

export interface ErroDeLinha { linha: number; motivo: string }
export interface LinhaLida { linha: number; campos: Record<string, string> }
export interface TabelaLida { linhas: LinhaLida[]; erros: ErroDeLinha[]; faltando: string[] }

const normalizarCabecalho = (s: string) =>
  semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

const ALIAS: Record<string, string> = {
  co_oferta: "codigo", cod: "codigo", codigo_do_curso: "codigo", codigo_curso: "codigo", id_curso: "codigo",
  universidade: "instituicao", ies: "instituicao", no_ies: "instituicao", nome_instituicao: "instituicao",
  sg_ies: "sigla", sigla_ies: "sigla",
  sg_uf: "uf", estado: "uf",
  cidade: "municipio", no_municipio_campus: "municipio",
  nome_curso: "curso", nome_do_curso: "curso", no_curso: "curso", nome_da_instituicao: "instituicao",
  ds_grau: "grau", ds_turno: "turno",
  peso_linguagens: "peso_ling", peso_l: "peso_ling", peso_ch: "peso_ch", peso_humanas: "peso_ch",
  peso_cn: "peso_cn", peso_natureza: "peso_cn", peso_matematica: "peso_mat", peso_m: "peso_mat",
  peso_redacao: "peso_red", peso_r: "peso_red",
  bonus: "bonus_pct", bonificacao: "bonus_pct",
  modalidade_concorrencia: "modalidade", tipo_concorrencia: "modalidade",
  nota: "nota_corte", corte: "nota_corte", nota_de_corte: "nota_corte", nota_corte_parcial: "nota_corte",
  qt_vagas: "vagas", vagas_ofertadas: "vagas",
  data_da_nota: "data", dia: "data",
};

function dividirLinha(linha: string, sep: string): string[] {
  const out: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') {
      if (aspas && linha[i + 1] === '"') { atual += '"'; i++; } else aspas = !aspas;
    } else if (c === sep && !aspas) { out.push(atual); atual = ""; }
    else atual += c;
  }
  out.push(atual);
  return out.map((s) => s.trim());
}

/**
 * Lê texto colado do Excel (tabulação) ou CSV (`;` ou `,`). A primeira linha é o
 * cabeçalho; os nomes das colunas aceitam acento e variações comuns.
 */
export function lerTabela(texto: string, obrigatorias: string[]): TabelaLida {
  const bruto = (texto ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
  const linhasTexto = bruto.map((t, i) => ({ t, n: i + 1 })).filter((x) => x.t.trim() !== "");
  if (!linhasTexto.length) return { linhas: [], erros: [{ linha: 0, motivo: "Nada foi colado." }], faltando: obrigatorias };
  if (linhasTexto.length - 1 > MAXIMO_DE_LINHAS) {
    return { linhas: [], erros: [{ linha: 0, motivo: `São linhas demais de uma vez (máximo ${MAXIMO_DE_LINHAS}). Divida em partes.` }], faltando: [] };
  }
  const cab = linhasTexto[0].t;
  const sep = [["\t", (cab.match(/\t/g) || []).length], [";", (cab.match(/;/g) || []).length], [",", (cab.match(/,/g) || []).length]]
    .sort((a, b) => (b[1] as number) - (a[1] as number))[0][0] as string;
  const nomes = dividirLinha(cab, sep).map((c) => {
    const n = normalizarCabecalho(c);
    return ALIAS[n] ?? n;
  });
  const faltando = obrigatorias.filter((o) => !nomes.includes(o));
  if (faltando.length) return { linhas: [], erros: [], faltando };
  const linhas: LinhaLida[] = [];
  for (const { t, n } of linhasTexto.slice(1)) {
    const cel = dividirLinha(t, sep);
    const campos: Record<string, string> = {};
    nomes.forEach((nome, i) => { if (nome && !(nome in campos)) campos[nome] = (cel[i] ?? "").trim(); });
    linhas.push({ linha: n, campos });
  }
  return { linhas, erros: [], faltando: [] };
}

const limpar = (s: string | undefined, max = 200) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export interface OfertaLida {
  codigo: string; instituicao: string; sigla: string | null; uf: string | null; municipio: string | null;
  curso: string; grau: string | null; turno: string | null;
  pesos: Pesos; bonus_pct: number; minimos: Minimos; busca: string;
}
export const COLUNAS_DE_OFERTAS = [
  "codigo", "instituicao", "sigla", "uf", "municipio", "curso", "grau", "turno",
  "peso_ling", "peso_ch", "peso_cn", "peso_mat", "peso_red", "bonus_pct",
  "min_ling", "min_ch", "min_cn", "min_mat", "min_red",
] as const;

/** Cursos e pesos. Linha com problema é recusada com o motivo; as boas seguem. */
export function lerOfertas(texto: string): { ofertas: OfertaLida[]; erros: ErroDeLinha[]; faltando: string[] } {
  const t = lerTabela(texto, ["codigo", "instituicao", "curso", "peso_ling", "peso_ch", "peso_cn", "peso_mat", "peso_red"]);
  const erros = [...t.erros];
  const ofertas: OfertaLida[] = [];
  const vistos = new Set<string>();
  for (const { linha, campos: c } of t.linhas) {
    const codigo = limpar(c.codigo, 40);
    const instituicao = limpar(c.instituicao);
    const curso = limpar(c.curso);
    if (!codigo || !instituicao || !curso) { erros.push({ linha, motivo: "Falta código, instituição ou curso." }); continue; }
    if (vistos.has(codigo)) { erros.push({ linha, motivo: `O código ${codigo} aparece duas vezes.` }); continue; }
    const pesos = {} as Pesos;
    let ruim: string | null = null;
    for (const a of AREAS) {
      const v = numeroDe(c[`peso_${a}`]);
      if (v === null || v < 0 || v > 10) { ruim = `Peso de ${ROTULO_DA_AREA[a]} inválido.`; break; }
      pesos[a] = v;
    }
    if (ruim) { erros.push({ linha, motivo: ruim }); continue; }
    if (!pesosValidos(pesos)) { erros.push({ linha, motivo: "Todos os pesos são zero." }); continue; }
    const uf = limpar(c.uf, 2).toUpperCase();
    if (uf && !UFS.has(uf)) { erros.push({ linha, motivo: `UF "${uf}" não existe.` }); continue; }
    const bonusTxt = c.bonus_pct ?? "";
    const bonus = bonusTxt === "" ? 0 : numeroDe(bonusTxt.replace("%", ""));
    if (bonus === null || bonus < 0 || bonus > 100) { erros.push({ linha, motivo: "Bônus inválido (use 0 a 100)." }); continue; }
    const minimos = {} as Minimos;
    for (const a of AREAS) {
      const txt = c[`min_${a}`] ?? "";
      if (txt === "") { minimos[a] = null; continue; }
      const v = notaValida(txt);
      if (v === null) { ruim = `Nota mínima de ${ROTULO_DA_AREA[a]} inválida.`; break; }
      minimos[a] = v;
    }
    if (ruim) { erros.push({ linha, motivo: ruim }); continue; }
    vistos.add(codigo);
    const sigla = limpar(c.sigla, 40) || null;
    const municipio = limpar(c.municipio) || null;
    ofertas.push({
      codigo, instituicao, sigla, uf: uf || null, municipio, curso,
      grau: limpar(c.grau, 60) || null, turno: limpar(c.turno, 60) || null,
      pesos, bonus_pct: bonus, minimos,
      busca: textoDeBusca(curso, instituicao, sigla, municipio, uf),
    });
  }
  return { ofertas, erros, faltando: t.faltando };
}

export interface CorteLido { linha: number; codigo: string; modalidade: string; nota_corte: number; vagas: number | null; data: string }

/**
 * Notas de corte do dia. `dataPadrao` vale para toda linha sem coluna `data`.
 * Nota de corte 0 ou vazia é recusada: o SISU mostra "—" quando ainda não há corte.
 */
export function lerCortes(texto: string, dataPadrao: string, hoje: string = hojeEmBrasilia()): { cortes: CorteLido[]; erros: ErroDeLinha[]; faltando: string[] } {
  const t = lerTabela(texto, ["codigo", "nota_corte"]);
  const erros = [...t.erros];
  const cortes: CorteLido[] = [];
  const vistos = new Set<string>();
  const amanha = new Date(`${hoje}T00:00:00Z`);
  amanha.setUTCDate(amanha.getUTCDate() + 1);
  const limite = amanha.toISOString().slice(0, 10);
  for (const { linha, campos: c } of t.linhas) {
    const codigo = limpar(c.codigo, 40);
    if (!codigo) { erros.push({ linha, motivo: "Falta o código do curso." }); continue; }
    const nota = numeroDe(c.nota_corte);
    if (nota === null || nota <= 0 || nota > NOTA_MAXIMA) { erros.push({ linha, motivo: "Nota de corte inválida (use 0,01 a 1000)." }); continue; }
    const modalidade = modalidadeNormalizada(c.modalidade || "AC");
    if (!modalidade) { erros.push({ linha, motivo: "Modalidade vazia." }); continue; }
    const data = c.data ? limpar(c.data, 10) : dataPadrao;
    const dataISO = /^\d{2}\/\d{2}\/\d{4}$/.test(data) ? data.split("/").reverse().join("-") : data;
    if (!ehDataISO(dataISO)) { erros.push({ linha, motivo: `Data "${data}" inválida.` }); continue; }
    if (dataISO > limite) { erros.push({ linha, motivo: "Data no futuro." }); continue; }
    const vagasTxt = c.vagas ?? "";
    const vagas = vagasTxt === "" ? null : numeroDe(vagasTxt);
    if (vagas !== null && (!Number.isInteger(vagas) || vagas < 0)) { erros.push({ linha, motivo: "Vagas inválidas." }); continue; }
    const chave = `${codigo}|${modalidade}|${dataISO}`;
    if (vistos.has(chave)) { erros.push({ linha, motivo: `${codigo} / ${modalidade} aparece duas vezes na mesma data.` }); continue; }
    vistos.add(chave);
    cortes.push({ linha, codigo, modalidade, nota_corte: arredondar(nota), vagas, data: dataISO });
  }
  return { cortes, erros, faltando: t.faltando };
}

export const MODELO_DE_OFERTAS =
  `${COLUNAS_DE_OFERTAS.join(";")}\n` +
  "12345;Universidade Federal de Exemplo;UFEX;SP;São Paulo;Medicina;Bacharelado;Integral;3;3;3;3;2;0;;;;;\n";
export const MODELO_DE_CORTES =
  "codigo;modalidade;nota_corte;vagas\n12345;AC;812,35;40\n12345;L1;745,10;10\n";
