/**
 * Leitura de cartão-resposta por foto — parte do servidor (sharp + modelo de visão).
 *
 * Duas leituras INDEPENDENTES da mesma foto, as duas no mesmo formato fixo
 * ({questao, marcada, certeza}, schema estrito da OpenAI):
 *   A) 6 recortes sobrepostos e ampliados (`JANELAS`), cada um lendo só as linhas inteiras;
 *   B) a folha inteira, de 1 a N, em ordem.
 * `consolidar()` (correcao-gabarito.ts) só deixa passar sozinha a questão em
 * que A e B concordam com certeza alta; o resto vai para revisão na tela.
 * Por que duas: o erro que estragava a nota era a letra "escorregar" para a
 * questão vizinha (coluna lida torta, número pulado). Uma leitura sozinha não
 * tem como perceber isso; duas leituras feitas de jeitos diferentes quase nunca
 * escorregam igual.
 *
 * DESDE 04/12, a leitura é a GRADE (`omr-cartao.ts`): o código acha a tabela na foto
 * e mede quanto de cada quadrado está pintado, e as letras saem só dela
 * (`resultadoDaGrade`). A IA lê só nome e inscrição (no 1º lote real ela lia pior
 * que a grade e enchia a conferência de questões certas). Só quando a grade não
 * fecha (foto cortada, borrada, cartão de outro formato) a leitura volta ao modo
 * antigo de duas leituras por IA.
 *
 * O cliente do modelo e o leitor da grade são injetados (`ModeloDeVisao`,
 * `LeitorDeGrade`) para dar para testar o caminho inteiro sem rede:
 * scripts/test-leitura-cartao.ts e scripts/test-omr-cartao.ts.
 */
import {
  Marca, MapaDeLeitura, Consenso, MARCADAS_DA_IA, itensDaIA, mesclarRecortes, consolidar, leituraSuspeita,
} from "@/lib/correcao-gabarito";
import { lerGradeDaFoto, resultadoDaGrade, type ResultadoDaGrade } from "@/lib/omr-cartao";

export type LeitorDeGrade = (foto: string, total?: number) => Promise<ResultadoDaGrade>;

export type TipoDeCartao = "gabarito" | "aluno";

/** Uma chamada ao modelo: devolve o texto (JSON) da resposta. */
export type ModeloDeVisao = (pedido: {
  sistema: string;
  texto: string;
  imagem: string; // data URL
  esquema: { nome: string; schema: Record<string, unknown> };
  maxTokens: number;
}) => Promise<string>;

export interface ResultadoDaLeitura extends Consenso {
  /** "grade" = medida na tabela (IA só conferiu); "ia" = duas leituras por IA. */
  metodo: "grade" | "ia";
  nome: string | null;
  inscricao: string | null;
  legivel: boolean;
  observacao: string | null;
  /** Preenchido quando a IA falhou ao ler o nome (ex.: sem crédito): a tela avisa em vez de calar. */
  avisoNome: string | null;
  /** Sala do simulado escrita no cartão (ajuda a achar o aluno). */
  sala: number | null;
}

/** Schema fixo de cada leitura: uma entrada por questão, sem texto solto. */
export const ESQUEMA_ITENS = {
  nome: "leitura_cartao",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["itens"],
    properties: {
      itens: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["questao", "marcada", "certeza"],
          properties: {
            questao: { type: "integer", description: "Número IMPRESSO ao lado da linha de bolinhas." },
            marcada: { type: "string", enum: [...MARCADAS_DA_IA] },
            certeza: { type: "string", enum: ["alta", "baixa"] },
          },
        },
      },
    },
  },
};

export const ESQUEMA_CABECALHO = {
  nome: "cabecalho_cartao",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["nome", "inscricao", "sala", "total_questoes", "legivel", "observacao"],
    properties: {
      nome: { type: ["string", "null"] },
      inscricao: { type: ["string", "null"] },
      sala: { type: ["integer", "null"] },
      total_questoes: { type: ["integer", "null"] },
      legivel: { type: "boolean" },
      observacao: { type: ["string", "null"] },
    },
  },
};

const REGRAS_DE_MARCACAO =
  "Para cada questão devolva {questao, marcada, certeza}. " +
  "\"questao\" é o NÚMERO IMPRESSO ao lado da linha — nunca conte linhas nem renumere. " +
  "\"marcada\": a letra (A, B, C, D ou E) cuja bolinha/quadrado está preenchida, riscada ou com X; " +
  "se cada alternativa é um quadrado com a letra impressa dentro, a marcada é o quadrado PINTADO (escuro, letra coberta) — não os que mostram a letra. " +
  "\"BRANCO\" se nenhuma está marcada; \"DUPLA\" se duas ou mais estão marcadas. Rasura bem apagada não conta. " +
  "\"certeza\": \"alta\" só se a marcação está nítida e você tem certeza de que ela está NA LINHA daquele número; " +
  "\"baixa\" se está fraca, borrada, entre duas bolinhas, ou se a linha pode ser a de cima/de baixo. " +
  "Na dúvida, \"baixa\": uma pessoa vai conferir. " +
  "Leia linha por linha, seguindo cada número até as bolinhas da MESMA linha. Colunas lado a lado são questões diferentes. " +
  "PROIBIDO adivinhar ou completar por padrão (ex.: A, B, C, D, E).";

export const SISTEMA_RECORTE =
  "Você lê um RECORTE ampliado de um cartão-resposta escolar brasileiro (alternativas A a E). " +
  "Inclua SOMENTE as questões cujo número impresso e as 5 alternativas estão INTEIRAMENTE dentro do recorte; ignore linhas cortadas na borda. " +
  REGRAS_DE_MARCACAO;

export const SISTEMA_FOLHA =
  "Você lê a foto inteira de um cartão-resposta escolar brasileiro (alternativas A a E). " +
  "Devolva TODAS as questões da folha, em ordem crescente, cada número uma vez só. " +
  REGRAS_DE_MARCACAO;

export const SISTEMA_CABECALHO =
  "Você lê o cabeçalho de um cartão-resposta escolar brasileiro preenchido À MÃO por um adolescente (letra cursiva ou de forma). " +
  "\"nome\": o nome do campo \"Aluno/a\", letra por letra, em português do Brasil (nomes e sobrenomes comuns: Pedro, Miguel, Silva, Souza, Oliveira…). " +
  "NÃO inclua o texto do campo \"Escola que estuda\" nem rótulos impressos. " +
  "Se a letra for difícil, devolva o seu MELHOR PALPITE — só use null se o campo estiver realmente em branco. " +
  "\"inscricao\": só os dígitos do número de inscrição (null se não houver). " +
  "\"sala\": o número da \"Sala do SIMULADO\" escrito no cartão (inteiro; null se não houver). " +
  "\"total_questoes\": quantas questões numeradas a folha tem (null se o recorte não mostrar). " +
  "\"legivel\": false se a foto estiver cortada, muito desfocada, muito torta ou não for um cartão-resposta. " +
  "\"observacao\": um problema da foto em poucas palavras, ou null.";

export interface Recorte { rotulo: string; url: string }

/**
 * Janelas dos recortes, em fração da folha. Três faixas verticais de METADE da
 * largura, andando de 1/4 em 1/4 — qualquer coluna de questões com até 1/4 da
 * largura da folha (cartão de 4 ou 5 colunas) cabe INTEIRA em pelo menos uma
 * faixa. As 4 janelas antigas (0–58% e 42–100%) cortavam a coluna do meio de
 * todo cartão de 5 colunas (questões 21–30 ficam entre 40% e 60%): a IA lia
 * meia coluna e a letra caía na questão errada. Na altura, duas faixas com 10%
 * de sobreposição (uma linha de questão tem bem menos que isso).
 * Prova: scripts/test-leitura-cartao.ts ("toda questão cabe inteira...").
 */
export const JANELAS: { rotulo: string; x1: number; x2: number; y1: number; y2: number }[] = [
  { rotulo: "esquerda superior", x1: 0, x2: 0.5, y1: 0, y2: 0.55 },
  { rotulo: "meio superior", x1: 0.25, x2: 0.75, y1: 0, y2: 0.55 },
  { rotulo: "direita superior", x1: 0.5, x2: 1, y1: 0, y2: 0.55 },
  { rotulo: "esquerda inferior", x1: 0, x2: 0.5, y1: 0.45, y2: 1 },
  { rotulo: "meio inferior", x1: 0.25, x2: 0.75, y1: 0.45, y2: 1 },
  { rotulo: "direita inferior", x1: 0.5, x2: 1, y1: 0.45, y2: 1 },
];

/** Foto em alto contraste + os recortes de `JANELAS`, ampliados. */
export async function prepararImagens(dataUrl: string, cortarCabecalho = true): Promise<{ inteira: string; recortes: Recorte[]; faixa?: string }> {
  try {
    const sharp = (await import("sharp")).default;
    const raw = Buffer.from(dataUrl.split(",")[1] || "", "base64");
    const girada = await sharp(raw).rotate().toBuffer();
    const meta = await sharp(girada).metadata();
    const w = meta.width ?? 0, h = meta.height ?? 0;
    if (w < 400 || h < 400) return { inteira: dataUrl, recortes: [] };

    const tratada = await sharp(girada).grayscale().normalize().sharpen({ sigma: 1 }).jpeg({ quality: 90 }).toBuffer();
    const inteira = `data:image/jpeg;base64,${tratada.toString("base64")}`;
    const recortes = await Promise.all(JANELAS.map(async (j) => {
      const left = Math.round(w * j.x1), top = Math.round(h * j.y1);
      const width = Math.min(w - left, Math.round(w * (j.x2 - j.x1)));
      const height = Math.min(h - top, Math.round(h * (j.y2 - j.y1)));
      let pipe = sharp(tratada).extract({ left, top, width, height });
      if (width < 1100) pipe = pipe.resize({ width: 1100, kernel: "lanczos3" });
      const buf = await pipe.jpeg({ quality: 92 }).toBuffer();
      return { rotulo: j.rotulo, url: `data:image/jpeg;base64,${buf.toString("base64")}` };
    }));
    // Faixa do topo (nome, escola, sala), ampliada: a letra de mão é lida muito melhor de perto.
    let faixa: string | undefined;
    if (cortarCabecalho) {
      const alto = Math.round(h * 0.3);
      let pipe = sharp(girada).extract({ left: 0, top: 0, width: w, height: alto }).grayscale().normalize();
      if (w < 1800) pipe = pipe.resize({ width: 1800, kernel: "lanczos3" });
      faixa = `data:image/jpeg;base64,${(await pipe.jpeg({ quality: 92 }).toBuffer()).toString("base64")}`;
    }
    return { inteira, recortes, faixa };
  } catch {
    return { inteira: dataUrl, recortes: [] };
  }
}

const json = (bruto: string): unknown => { try { return JSON.parse(bruto || "{}"); } catch { return {}; } };
const numeroPequeno = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 99 ? v : null);
const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 140) : null);

/**
 * Lê um cartão. `total` = nº de questões do gabarito (para cartão de aluno ele
 * sempre vem; para o gabarito, sai do cabeçalho).
 */
export async function lerCartao(
  entrada: { image: string; tipo: TipoDeCartao; total?: number },
  modelo: ModeloDeVisao,
  leitorDeGrade: LeitorDeGrade = lerGradeDaFoto,
): Promise<ResultadoDaLeitura> {
  const { image, tipo } = entrada;
  // A grade primeiro: é rápida (~0,3 s) e decide quantas chamadas à IA são precisas.
  let grade: ResultadoDaGrade | null = null;
  try { grade = await leitorDeGrade(image, entrada.total); } catch { grade = null; }
  const comGrade = !!grade?.ok;

  // Foto girada pela grade: o topo não é mais o cabeçalho, então não corta a faixa.
  const { inteira, recortes, faixa } = await prepararImagens(image, !grade?.giro);
  const qual = tipo === "gabarito" ? "a folha do GABARITO OFICIAL" : "o cartão-resposta de um ALUNO";
  const totalConhecido = entrada.total ?? (comGrade ? Object.keys(grade!.questoes).length : undefined);
  const ate = totalConhecido ? ` A prova tem ${totalConhecido} questões (1 a ${totalConhecido}).` : "";

  const pedidoDoCabecalho = (imagem: string, ehFaixa: boolean) => modelo({
    sistema: SISTEMA_CABECALHO,
    texto: ehFaixa
      ? "Esta é a FAIXA DO TOPO do cartão-resposta de um ALUNO (nome, escola, sala). total_questoes = null."
      : `Esta é ${qual}.${tipo === "gabarito" ? " nome e inscricao = null." : ""}`,
    imagem, esquema: ESQUEMA_CABECALHO, maxTokens: 300,
  });
  // Aluno com a grade fechada: só a faixa ampliada do topo (1 chamada). Sem grade, a folha
  // inteira também vale (total de questões, legibilidade) e a faixa ajuda a ler o nome.
  const soFaixa = !!faixa && comGrade && tipo !== "gabarito";
  const cabecalho = soFaixa ? pedidoDoCabecalho(faixa!, true) : pedidoDoCabecalho(inteira, false);
  const cabecalhoFaixa = !soFaixa && faixa && tipo !== "gabarito" ? pedidoDoCabecalho(faixa, true).catch(() => "{}") : Promise.resolve("{}");
  // Com a grade fechada, as letras saem só dela: a IA lê apenas nome e nº.
  const folha = comGrade ? Promise.resolve("{}") : modelo({
    sistema: SISTEMA_FOLHA, texto: `Esta é ${qual}.${ate}`, imagem: inteira, esquema: ESQUEMA_ITENS, maxTokens: 6000,
  });
  // Com a grade lida, a IA só confere (folha inteira). Sem ela, volta o modo de
  // duas leituras: recortes + folha (ou a foto crua de novo, se não deu para recortar).
  const partes = comGrade ? [] : recortes.length
    ? recortes.map((r) => modelo({
        sistema: SISTEMA_RECORTE,
        texto: `Recorte ${r.rotulo} de ${qual}.${ate} Leia só as linhas inteiras deste recorte.`,
        imagem: r.url, esquema: ESQUEMA_ITENS, maxTokens: 3000,
      }))
    : [modelo({ sistema: SISTEMA_FOLHA, texto: `Esta é ${qual}.${ate}`, imagem: image, esquema: ESQUEMA_ITENS, maxTokens: 6000 })];

  // Uma chamada que falha não derruba a leitura: com a grade, a IA é só conferência.
  const seguro = (p: Promise<string>) => (comGrade ? p.catch(() => "{}") : p);
  // Mas a falha da leitura do NOME não pode ser calada: sem ela, a tela só dizia
  // "não achei o aluno" e ninguém sabia que a IA estava fora (ex.: sem crédito).
  let falhaDoNome: unknown = null;
  const cabecalhoAnotado = comGrade && tipo !== "gabarito"
    ? cabecalho.catch((e) => { falhaDoNome = e ?? new Error("falha"); return "{}"; })
    : seguro(cabecalho);
  const [cabBruto, folhaBruta, faixaBruta, ...partesBrutas] = await Promise.all([cabecalhoAnotado, seguro(folha), cabecalhoFaixa, ...partes]);
  const cab = json(cabBruto) as Record<string, unknown>;
  const cabFaixa = json(faixaBruta) as Record<string, unknown>;
  const leituraFolha: MapaDeLeitura = itensDaIA(json(folhaBruta));

  let consenso: Consenso;
  if (comGrade) {
    consenso = resultadoDaGrade(grade!, totalConhecido!);
  } else {
    const leituraRecortes: MapaDeLeitura = mesclarRecortes(partesBrutas.map((p) => itensDaIA(json(p))));
    const nCab = typeof cab.total_questoes === "number" && cab.total_questoes > 0 && cab.total_questoes <= 200 ? Math.floor(cab.total_questoes) : undefined;
    const maiorLido = Math.max(0, ...Object.keys(leituraFolha).map(Number), ...Object.keys(leituraRecortes).map(Number));
    const total = entrada.total ?? nCab ?? Math.min(200, maiorLido);
    consenso = consolidar(leituraRecortes, leituraFolha, total);
  }

  const nenhumaMarcada = consenso.respostas.every((m: Marca) => m === null);
  const suspeita = leituraSuspeita(consenso.respostas);
  const observacoes = [
    consenso.refazer
      ? comGrade
        ? "Muitas marcações pouco nítidas nesta foto: confira o cartão ou tire outra foto."
        : "As duas leituras da foto discordam muito: tire outra foto (reta, inteira, com luz) ou lance à mão."
      : null,
    !comGrade && grade?.motivo ? `${grade.motivo} Lida só por IA: confira com atenção.` : null,
    suspeita,
    nenhumaMarcada ? "Nenhuma marcação visível nesta foto." : null,
    consenso.revisar.length && !consenso.refazer ? `${consenso.revisar.length} questão(ões) para conferir.` : null,
    texto(cab.observacao),
  ].filter(Boolean);

  const f = falhaDoNome as { status?: number; code?: string } | null;
  const semCredito = !!f && (f.status === 429 || f.code === "insufficient_quota" || f.code === "credit_balance_exhausted");
  const avisoNome = f
    ? semCredito
      ? "A IA que lê o nome está sem crédito (OpenAI). As respostas foram lidas, mas o aluno precisa ser escolhido olhando a foto."
      : "A IA não conseguiu ler o nome desta foto. Escolha o aluno olhando a foto."
    : null;

  return {
    ...consenso,
    avisoNome,
    metodo: comGrade ? "grade" : "ia",
    // O nome da faixa ampliada vence: é a leitura de perto da letra de mão.
    nome: tipo === "gabarito" ? null : texto(cabFaixa.nome) ?? texto(cab.nome),
    inscricao: tipo === "gabarito" ? null : texto(cabFaixa.inscricao) ?? texto(cab.inscricao),
    sala: tipo === "gabarito" ? null : numeroPequeno(cabFaixa.sala) ?? numeroPequeno(cab.sala),
    // Com a grade fechada, "ilegível" segundo a IA não derruba a leitura medida.
    legivel: (comGrade || cab.legivel !== false) && !consenso.refazer && !suspeita && !nenhumaMarcada,
    observacao: observacoes.length ? observacoes.join(" ").slice(0, 300) : null,
  };
}

/** Cliente real (OpenAI, saída estruturada estrita). */
export function modeloOpenAI(openai: {
  chat: { completions: { create: (args: any) => Promise<{ choices: { message?: { content?: string | null } }[] }> } };
}, nomeDoModelo = process.env.OPENAI_MODELO_CARTAO || "gpt-4o"): ModeloDeVisao {
  return async ({ sistema, texto: t, imagem, esquema, maxTokens }) => {
    const r = await openai.chat.completions.create({
      model: nomeDoModelo,
      temperature: 0,
      max_tokens: maxTokens,
      response_format: { type: "json_schema", json_schema: { name: esquema.nome, strict: true, schema: esquema.schema } },
      messages: [
        { role: "system", content: sistema },
        { role: "user", content: [{ type: "text", text: t }, { type: "image_url", image_url: { url: imagem, detail: "high" } }] },
      ],
    });
    return r.choices[0]?.message?.content || "{}";
  };
}
