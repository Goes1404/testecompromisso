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
  edicao: "ano", ano_da_edicao: "ano", ano_do_corte: "ano",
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

function separadorDoCabecalho(cab: string): string {
  return [["\t", (cab.match(/\t/g) || []).length], [";", (cab.match(/;/g) || []).length], [",", (cab.match(/,/g) || []).length]]
    .sort((a, b) => (b[1] as number) - (a[1] as number))[0][0] as string;
}

/** Nomes das colunas da primeira linha, já normalizados (mesma regra do `lerTabela`). Texto vazio = lista vazia. */
export function colunasDaPlanilha(texto: string): string[] {
  const cab = (texto ?? "").replace(/^\uFEFF/, "").split(/\r?\n/).find((l) => l.trim() !== "");
  if (!cab) return [];
  return dividirLinha(cab, separadorDoCabecalho(cab)).map((c) => {
    const n = normalizarCabecalho(c);
    return ALIAS[n] ?? n;
  });
}

export type TipoDePlanilha = "ofertas" | "cortes" | "cortes_anuais";

/**
 * Descobre que planilha é pelo cabeçalho, para a secretaria poder mandar vários arquivos juntos.
 * Cursos têm os pesos; cortes anuais têm `ano`; cortes do dia têm só `nota_corte`. Sem pista = null.
 */
export function tipoDaPlanilha(texto: string): TipoDePlanilha | null {
  const c = colunasDaPlanilha(texto);
  if (c.includes("peso_ling") || c.includes("peso_mat")) return "ofertas";
  if (!c.includes("codigo") || !c.includes("nota_corte")) return null;
  return c.includes("ano") ? "cortes_anuais" : "cortes";
}

/** Cursos primeiro (os cortes se ligam a eles pelo código), depois os cortes do dia, depois os anuais. */
export const ORDEM_DE_ENVIO: Record<TipoDePlanilha, number> = { ofertas: 0, cortes: 1, cortes_anuais: 2 };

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
  const sep = separadorDoCabecalho(cab);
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

/** De onde veio o número e quando foi coletado. Colunas opcionais da planilha; ausentes = não grava nada. */
export interface Procedencia { fonte: string | null; coletado_em: string | null }
function lerProcedencia(c: Record<string, string>, hoje: string): Procedencia | { erro: string } {
  const fonte = limpar(c.fonte, 40) || null;
  const bruto = limpar(c.coletado_em, 10);
  if (!bruto) return { fonte, coletado_em: null };
  const iso = /^\d{2}\/\d{2}\/\d{4}$/.test(bruto) ? bruto.split("/").reverse().join("-") : bruto;
  if (!ehDataISO(iso)) return { erro: `Data da coleta "${bruto}" inválida.` };
  const amanha = new Date(`${hoje}T00:00:00Z`);
  amanha.setUTCDate(amanha.getUTCDate() + 1);
  if (iso > amanha.toISOString().slice(0, 10)) return { erro: "Data da coleta no futuro." };
  return { fonte, coletado_em: iso };
}
const temProcedencia = (t: TabelaLida) => t.linhas.some((l) => "fonte" in l.campos || "coletado_em" in l.campos);

export type OfertaLida = {
  codigo: string; instituicao: string; sigla: string | null; uf: string | null; municipio: string | null;
  curso: string; grau: string | null; turno: string | null;
  pesos: Pesos; bonus_pct: number; minimos: Minimos; busca: string;
  /** Edição do ENEM/SISU de onde vieram os pesos; menor que a edição atual = pesos provisórios. */
  pesos_de_edicao: number | null;
} & Procedencia;
export const COLUNAS_DE_OFERTAS = [
  "codigo", "instituicao", "sigla", "uf", "municipio", "curso", "grau", "turno",
  "peso_ling", "peso_ch", "peso_cn", "peso_mat", "peso_red", "bonus_pct",
  "min_ling", "min_ch", "min_cn", "min_mat", "min_red",
] as const;

/** Cursos e pesos. Linha com problema é recusada com o motivo; as boas seguem. */
export function lerOfertas(texto: string, hoje: string = hojeEmBrasilia()): { ofertas: OfertaLida[]; erros: ErroDeLinha[]; faltando: string[]; procedencia: boolean } {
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
    const proc = lerProcedencia(c, hoje);
    if ("erro" in proc) { erros.push({ linha, motivo: proc.erro }); continue; }
    const pdeTxt = c.pesos_de_edicao ?? "";
    const pdeNum = pdeTxt === "" ? null : numeroDe(pdeTxt);
    if (pdeTxt !== "" && (pdeNum === null || !Number.isInteger(pdeNum) || pdeNum < 2009 || pdeNum > EDICAO_ATUAL)) { erros.push({ linha, motivo: `Edição dos pesos "${pdeTxt}" inválida.` }); continue; }
    vistos.add(codigo);
    const sigla = limpar(c.sigla, 40) || null;
    const municipio = limpar(c.municipio) || null;
    ofertas.push({
      codigo, instituicao, sigla, uf: uf || null, municipio, curso,
      grau: limpar(c.grau, 60) || null, turno: limpar(c.turno, 60) || null,
      pesos, bonus_pct: bonus, minimos,
      busca: textoDeBusca(curso, instituicao, sigla, municipio, uf),
      pesos_de_edicao: pdeNum, ...proc,
    });
  }
  return { ofertas, erros, faltando: t.faltando, procedencia: temProcedencia(t) || t.linhas.some((l) => "pesos_de_edicao" in l.campos) };
}

export type CorteLido = { linha: number; codigo: string; modalidade: string; nota_corte: number; vagas: number | null; data: string } & Procedencia;

/**
 * Notas de corte do dia. `dataPadrao` vale para toda linha sem coluna `data`.
 * Nota de corte 0 ou vazia é recusada: o SISU mostra "—" quando ainda não há corte.
 */
export function lerCortes(texto: string, dataPadrao: string, hoje: string = hojeEmBrasilia()): { cortes: CorteLido[]; erros: ErroDeLinha[]; faltando: string[]; procedencia: boolean } {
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
    const proc = lerProcedencia(c, hoje);
    if ("erro" in proc) { erros.push({ linha, motivo: proc.erro }); continue; }
    const chave = `${codigo}|${modalidade}|${dataISO}`;
    if (vistos.has(chave)) { erros.push({ linha, motivo: `${codigo} / ${modalidade} aparece duas vezes na mesma data.` }); continue; }
    vistos.add(chave);
    cortes.push({ linha, codigo, modalidade, nota_corte: arredondar(nota), vagas, data: dataISO, ...proc });
  }
  return { cortes, erros, faltando: t.faltando, procedencia: temProcedencia(t) };
}

export type CorteAnualLido = { linha: number; codigo: string; modalidade: string; ano: number; nota_corte: number; vagas: number | null } & Procedencia;

/**
 * Nota de corte FINAL de cada edição (uma por curso, modalidade e ano), para a tendência de anos.
 * Edição que ainda não aconteceu é recusada: o corte final de 2027 só existe depois de 29/01/2027.
 */
export function lerCortesAnuais(texto: string, hoje: string = hojeEmBrasilia()): { cortes: CorteAnualLido[]; erros: ErroDeLinha[]; faltando: string[]; procedencia: boolean } {
  const t = lerTabela(texto, ["codigo", "ano", "nota_corte"]);
  const erros = [...t.erros];
  const cortes: CorteAnualLido[] = [];
  const vistos = new Set<string>();
  const anoDeHoje = Number(hoje.slice(0, 4));
  for (const { linha, campos: c } of t.linhas) {
    const codigo = limpar(c.codigo, 40);
    if (!codigo) { erros.push({ linha, motivo: "Falta o código do curso." }); continue; }
    const ano = numeroDe(c.ano);
    if (ano === null || !Number.isInteger(ano) || ano < 2009) { erros.push({ linha, motivo: `Ano "${c.ano}" inválido.` }); continue; }
    if (ano > anoDeHoje) { erros.push({ linha, motivo: `O corte final de ${ano} ainda não existe.` }); continue; }
    const nota = numeroDe(c.nota_corte);
    if (nota === null || nota <= 0 || nota > NOTA_MAXIMA) { erros.push({ linha, motivo: "Nota de corte inválida (use 0,01 a 1000)." }); continue; }
    const modalidade = modalidadeNormalizada(c.modalidade || "AC");
    if (!modalidade) { erros.push({ linha, motivo: "Modalidade vazia." }); continue; }
    const vagasTxt = c.vagas ?? "";
    const vagas = vagasTxt === "" ? null : numeroDe(vagasTxt);
    if (vagas !== null && (!Number.isInteger(vagas) || vagas < 0)) { erros.push({ linha, motivo: "Vagas inválidas." }); continue; }
    const proc = lerProcedencia(c, hoje);
    if ("erro" in proc) { erros.push({ linha, motivo: proc.erro }); continue; }
    const chave = `${codigo}|${modalidade}|${ano}`;
    if (vistos.has(chave)) { erros.push({ linha, motivo: `${codigo} / ${modalidade} aparece duas vezes em ${ano}.` }); continue; }
    vistos.add(chave);
    cortes.push({ linha, codigo, modalidade, ano, nota_corte: arredondar(nota), vagas, ...proc });
  }
  return { cortes, erros, faltando: t.faltando, procedencia: temProcedencia(t) };
}

export interface PontoAnual { ano: number; nota: number }
export type DirecaoDoCorte = "subindo" | "caindo" | "estavel";
export interface Tendencia { pontos: PontoAnual[]; delta: number; de: number; ate: number; direcao: DirecaoDoCorte; texto: string }
/** Variação de até 5 pontos entre a primeira e a última edição é "estável": é menos que o passo de um dia de inscrição. */
export const LIMITE_DE_ESTAVEL = 5;

/**
 * Para onde o corte anda: compara a primeira e a última das últimas `quantos` edições da MESMA modalidade.
 * Ano que falta na série não é inventado — o texto diz o intervalo real ("entre 2022 e 2025").
 */
export function tendenciaDoCorte(serie: PontoAnual[], quantos = 5): Tendencia | null {
  const porAno = new Map<number, number>();
  for (const p of serie) if (Number.isFinite(p.nota) && p.nota > 0) porAno.set(p.ano, p.nota);
  const pontos = [...porAno.entries()].map(([ano, nota]) => ({ ano, nota })).sort((a, b) => a.ano - b.ano).slice(-Math.max(2, quantos));
  if (pontos.length < 2) return null;
  const primeiro = pontos[0], ultimo = pontos[pontos.length - 1];
  const delta = arredondar(ultimo.nota - primeiro.nota);
  const direcao: DirecaoDoCorte = Math.abs(delta) < LIMITE_DE_ESTAVEL ? "estavel" : delta > 0 ? "subindo" : "caindo";
  const pts = Math.abs(delta).toFixed(2).replace(".", ",");
  const intervalo = `entre ${primeiro.ano} e ${ultimo.ano}`;
  const texto = direcao === "estavel"
    ? `O corte ficou praticamente igual ${intervalo} (variou ${pts} pontos).`
    : direcao === "subindo" ? `O corte subiu ${pts} pontos ${intervalo}.` : `O corte caiu ${pts} pontos ${intervalo}.`;
  return { pontos, delta, de: primeiro.ano, ate: ultimo.ano, direcao, texto };
}

export const MODELO_DE_OFERTAS =
  `${COLUNAS_DE_OFERTAS.join(";")}\n` +
  "12345;Universidade Federal de Exemplo;UFEX;SP;São Paulo;Medicina;Bacharelado;Integral;3;3;3;3;2;0;;;;;\n";
export const MODELO_DE_CORTES =
  "codigo;modalidade;nota_corte;vagas\n12345;AC;812,35;40\n12345;L1;745,10;10\n";
export const MODELO_DE_CORTES_ANUAIS =
  "codigo;modalidade;ano;nota_corte;vagas\n12345;AC;2025;801,20;40\n12345;AC;2026;812,35;40\n";

/* ─── "e se a minha nota fosse diferente?" ─── */

export interface CaminhoParaOCorte { area: Area; peso: number; pontos: number }

/**
 * Quanto falta para empatar o corte e o que isso pede de UMA área, mantendo as outras.
 * Cada ponto a mais numa área sobe a nota do curso em `peso / soma dos pesos × (1 + bônus)`.
 * Só entram as áreas em que o aumento cabe (a nota não passa de 1000) e o peso não é zero.
 * Devolve `null` se os pesos não servem.
 */
export function caminhosParaOCorte(
  notas: Notas, pesos: Pesos, bonusPct: number, corte: number,
): { falta: number; caminhos: CaminhoParaOCorte[] } | null {
  const atual = notaPonderada(notas, pesos, bonusPct);
  if (atual === null || !Number.isFinite(corte)) return null;
  const falta = arredondar(corte - atual);
  if (falta <= 0) return { falta: 0, caminhos: [] };
  const soma = AREAS.reduce((s, a) => s + pesos[a], 0);
  const fator = 1 + (Number.isFinite(bonusPct) && bonusPct > 0 ? bonusPct : 0) / 100;
  const caminhos: CaminhoParaOCorte[] = [];
  for (const a of AREAS) {
    if (pesos[a] <= 0) continue;
    const pontos = arredondar((falta * soma) / (pesos[a] * fator));
    if (notas[a] + pontos <= 1000) caminhos.push({ area: a, peso: pesos[a], pontos });
  }
  return { falta, caminhos: caminhos.sort((x, y) => x.pontos - y.pontos || y.peso - x.peso) };
}

/* ─── prazos ─── */

export interface Prazo { id: string; titulo: string; inicio: string; fim: string }
export type EstadoDoPrazo = "futuro" | "agora" | "passou";

/**
 * Só datas já divulgadas no cronograma do SISU 2027. O que não foi confirmado não entra:
 * data inventada num calendário de estudante vira prazo perdido.
 */
export const PRAZOS_DO_SISU: Prazo[] = [
  { id: "notas", titulo: "Divulgação das notas do ENEM 2026", inicio: "2027-01-18", fim: "2027-01-18" },
  { id: "inscricao", titulo: "Inscrição no SISU 2027", inicio: "2027-01-19", fim: "2027-01-23" },
  { id: "chamada", titulo: "Resultado da chamada regular", inicio: "2027-01-29", fim: "2027-01-29" },
];

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

/** Conta por DATA (fuso da escola), nunca por hora: o prazo "dia 23" vale o dia 23 inteiro. */
export function estadoDoPrazo(p: Prazo, hoje: string): { estado: EstadoDoPrazo; dias: number } {
  if (hoje < p.inicio) return { estado: "futuro", dias: diasEntre(hoje, p.inicio) };
  if (hoje <= p.fim) return { estado: "agora", dias: diasEntre(hoje, p.fim) };
  return { estado: "passou", dias: diasEntre(p.fim, hoje) };
}

export function textoDoPrazo(p: Prazo, hoje: string): string {
  const { estado, dias } = estadoDoPrazo(p, hoje);
  const dia = (n: number) => (n === 1 ? "1 dia" : `${n} dias`);
  if (estado === "futuro") return dias === 1 ? "Amanhã" : `Faltam ${dia(dias)}`;
  if (estado === "agora") {
    if (p.inicio === p.fim) return "É hoje";
    return dias === 0 ? "Último dia" : `Em andamento: ${dias === 1 ? "falta 1 dia" : `faltam ${dias} dias`} para terminar`;
  }
  return dias === 1 ? "Foi ontem" : `Já passou (há ${dia(dias)})`;
}

/* ─── região e busca por curso ─── */

/** As cinco regiões do IBGE, com os estados de cada uma. */
export const REGIOES: Record<string, string[]> = {
  Norte: ["AC", "AP", "AM", "PA", "RO", "RR", "TO"],
  Nordeste: ["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"],
  "Centro-Oeste": ["DF", "GO", "MT", "MS"],
  Sudeste: ["ES", "MG", "RJ", "SP"],
  Sul: ["PR", "RS", "SC"],
};

/** Estados de uma região ("" ou desconhecida = todos os estados da lista). */
export function ufsDaRegiao(regiao: string): string[] {
  return REGIOES[regiao] ?? Object.values(REGIOES).flat();
}

export function regiaoDaUf(uf: string | null | undefined): string | null {
  if (!uf) return null;
  for (const [r, ufs] of Object.entries(REGIOES)) if (ufs.includes(uf)) return r;
  return null;
}

/**
 * A oferta casa com o que o aluno digitou? Cada palavra precisa aparecer no texto de busca da oferta
 * (o mesmo critério `ilike` do servidor). Sem palavras, casa com tudo.
 */
export function casaComABusca(busca: string | null | undefined, termo: string): boolean {
  const palavras = palavrasDaBusca(termo);
  if (!palavras.length) return true;
  const alvo = busca ?? "";
  return palavras.every((p) => alvo.includes(p));
}

/**
 * Sugestões de nome de curso enquanto o aluno digita (sem precisar acertar a grafia). Cada palavra
 * digitada precisa começar uma palavra do nome ("eng sof" acha "Engenharia de Software").
 * Quem começa pela palavra digitada vem primeiro; depois, em ordem alfabética. Sem repetir.
 */
export function sugestoesDeCurso(nomes: string[], termo: string, limite = 8): string[] {
  const palavras = palavrasDaBusca(termo);
  if (!palavras.length) return [];
  const pontuados: { nome: string; pontos: number }[] = [];
  const vistos = new Set<string>();
  for (const nome of nomes) {
    if (vistos.has(nome)) continue;
    const palavrasDoNome = textoDeBusca(nome).split(" ");
    const casa = palavras.every((p) => palavrasDoNome.some((w) => w.startsWith(p)));
    if (!casa) continue;
    vistos.add(nome);
    const primeiraComeca = palavrasDoNome[0]?.startsWith(palavras[0]) ? 1 : 0;
    pontuados.push({ nome, pontos: primeiraComeca });
  }
  return pontuados
    .sort((a, b) => b.pontos - a.pontos || a.nome.localeCompare(b.nome, "pt-BR"))
    .slice(0, limite)
    .map((p) => p.nome);
}

/** Filtro da busca pela situação do aluno em cada curso. */
export type FiltroDeSituacao = "todas" | "passo" | "nao_passo" | "sem_corte";

/** Passo = nota acima do corte (com folga ou apertado). Não passo = abaixo do corte. Sem corte = não há corte para comparar. */
export function casaComASituacao(faixa: Faixa | null | undefined, filtro: FiltroDeSituacao): boolean {
  if (filtro === "todas") return true;
  if (!faixa) return false;
  if (filtro === "passo") return faixa === "folga" || faixa === "dentro";
  if (filtro === "nao_passo") return faixa === "quase" || faixa === "longe";
  return faixa === "sem_corte";
}
