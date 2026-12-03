import { NextResponse } from "next/server";
import { OpenAI } from "openai";
import { exigirAdmin } from "@/lib/server-auth";
import { respostaFalhaIA } from "@/lib/ia-status";
import { Marca, leituraSuspeita, marca, mesclarLeituras, respostasDe } from "@/lib/correcao-gabarito";

/**
 * Lê a foto de um cartão-resposta do simulado (gabarito oficial ou cartão de
 * aluno) e devolve nome, nº de inscrição e a alternativa marcada em cada
 * questão.
 *
 * Para evitar que o modelo de visão encolha as bolinhas e invente sequências
 * (ex.: A-B-C-D-E), a imagem é normalizada em alto contraste e fatiada com
 * `sharp` em 4 quadrantes sobrepostos (ampliados), lidos em paralelo e
 * mesclados por número de questão. Só LÊ: quem corrige é `corrigir()`.
 * Só admin/staff. A foto não é guardada em lugar nenhum (entra, é lida e some).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const SISTEMA_CABECALHO =
  "Você lê o cabeçalho e a legibilidade da foto de um cartão-resposta escolar brasileiro. " +
  "Responda SOMENTE com um objeto JSON: " +
  "{\"nome\": string|null, \"inscricao\": string|null, \"total_questoes\": número|null, \"legivel\": true|false, \"observacao\": string|null}. " +
  "\"nome\" é o nome do aluno escrito à mão ou impresso, exatamente como está escrito. " +
  "\"inscricao\" é o número de inscrição (só os dígitos), se houver. " +
  "\"total_questoes\" é quantas questões numeradas existem na folha (ex.: 50). " +
  "\"legivel\" é false se a foto estiver cortada, muito desfocada ou não for um cartão-resposta.";

const SISTEMA_RECORTE =
  "Você lê APENAS um recorte ampliado de um cartão-resposta escolar brasileiro (alternativas A, B, C, D, E). " +
  "Responda SOMENTE com JSON no formato {\"itens\": [{\"q\": número, \"marcada\": \"A\"|\"B\"|\"C\"|\"D\"|\"E\"|\"*\"|null}]}. " +
  "Regras rígidas: " +
  "1) Leia SOMENTE as questões cujo número impresso (ex.: 1, 2, 15, 28) e todas as 5 bolinhas/quadrados (A B C D E) estejam INTEIRAMENTE visíveis neste recorte. Ignore questões cortadas na borda. " +
  "2) Use exatamente o número impresso ao lado da linha — nunca renumere a partir de 1 se as questões do recorte começarem em outro número. " +
  "3) Alternativa marcada = bolinha/quadrado preenchido escuro, riscado ou com X. Sem marcação = null. Duas ou mais marcadas = \"*\". Rasura apagada clara não conta. " +
  "4) PROIBIDO inventar, adivinhar ou preencher seguindo sequência repetitiva (ex.: A, B, C, D, E). Em gabaritos reais, as respostas variam de forma irregular.";

const SISTEMA_UNICO =
  "Você lê fotos de cartões-resposta (folhas de gabarito) de um simulado escolar brasileiro. " +
  "Responda SOMENTE com um objeto JSON: " +
  "{\"nome\": string|null, \"inscricao\": string|null, \"total_questoes\": número, " +
  "\"respostas\": {\"1\": \"A\", \"2\": null, ...}, \"legivel\": true|false, \"observacao\": string|null}. " +
  "Alternativa marcada = bolinha/quadrado preenchido, riscado ou com X (A..E). Sem marcação = null. Duas ou mais = \"*\". " +
  "PROIBIDO inventar ou seguir sequência repetitiva (ex.: A, B, C, D, E).";

interface Recorte {
  rotulo: string;
  url: string;
}

async function prepararImagens(dataUrl: string): Promise<{ inteira: string; recortes: Recorte[] }> {
  try {
    const sharp = (await import("sharp")).default;
    const base64 = dataUrl.split(",")[1] || "";
    const raw = Buffer.from(base64, "base64");
    const base = sharp(raw).rotate();
    const meta = await base.metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (w < 400 || h < 400) return { inteira: dataUrl, recortes: [] };

    const tratada = await base.grayscale().normalize().sharpen({ sigma: 1.0 }).jpeg({ quality: 90 }).toBuffer();
    const inteira = `data:image/jpeg;base64,${tratada.toString("base64")}`;

    // 4 quadrantes com 16% de sobreposição no centro para nenhuma questão na divisa ser cortada.
    const xMeio = Math.round(w * 0.42);
    const yMeio = Math.round(h * 0.42);
    const wLado = Math.min(w, Math.round(w * 0.58));
    const hLado = Math.min(h, Math.round(h * 0.58));
    const caixas = [
      { rotulo: "superior-esquerdo", left: 0, top: 0, width: wLado, height: hLado },
      { rotulo: "superior-direito", left: xMeio, top: 0, width: w - xMeio, height: hLado },
      { rotulo: "inferior-esquerdo", left: 0, top: yMeio, width: wLado, height: h - yMeio },
      { rotulo: "inferior-direito", left: xMeio, top: yMeio, width: w - xMeio, height: h - yMeio },
    ];

    const recortes = await Promise.all(
      caixas.map(async (c) => {
        let pipe = sharp(tratada).extract({ left: c.left, top: c.top, width: c.width, height: c.height });
        // Garante largura mínima para o detail:"high" da OpenAI não comprimir bolinhas.
        if (c.width < 1100) pipe = pipe.resize({ width: 1100, kernel: "lanczos3" });
        const buf = await pipe.jpeg({ quality: 92 }).toBuffer();
        return { rotulo: c.rotulo, url: `data:image/jpeg;base64,${buf.toString("base64")}` };
      }),
    );
    return { inteira, recortes };
  } catch {
    return { inteira: dataUrl, recortes: [] };
  }
}

function extrairMapaDeRecorte(bruto: string): Record<number, Marca> {
  const mapa: Record<number, Marca> = {};
  const dados = JSON.parse(bruto || "{}") as { itens?: unknown; respostas?: unknown };
  if (Array.isArray(dados.itens)) {
    for (const item of dados.itens) {
      if (!item || typeof item !== "object") continue;
      const q = Number((item as { q?: unknown }).q);
      if (Number.isInteger(q) && q >= 1 && q <= 300) {
        mapa[q] = marca((item as { marcada?: unknown }).marcada);
      }
    }
  } else if (dados.respostas && typeof dados.respostas === "object") {
    for (const [k, v] of Object.entries(dados.respostas as Record<string, unknown>)) {
      const q = Number(k);
      if (Number.isInteger(q) && q >= 1 && q <= 300) mapa[q] = marca(v);
    }
  }
  return mapa;
}

export async function POST(req: Request) {
  const auth = await exigirAdmin();
  if (auth.negado) return auth.negado;

  let corpo: { image?: unknown; tipo?: unknown; total?: unknown };
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }
  const { image } = corpo;
  const tipo = corpo.tipo === "gabarito" ? "gabarito" : "aluno";
  const total = typeof corpo.total === "number" && corpo.total > 0 && corpo.total <= 200 ? Math.floor(corpo.total) : undefined;

  if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) {
    return NextResponse.json({ error: "Envie uma foto (JPEG, PNG ou WEBP)." }, { status: 400 });
  }
  if (((image.split(",")[1] || "").length * 3) / 4 > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "Foto muito grande (máximo 8 MB)." }, { status: 413 });
  }

  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const { inteira, recortes } = await prepararImagens(image);
    const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 140) : null);

    if (recortes.length === 0) {
      const pedido = tipo === "gabarito"
        ? "Esta é a folha do GABARITO OFICIAL. Leia a alternativa correta de cada questão (nome e inscricao = null)."
        : "Este é o cartão-resposta de um ALUNO. Leia o nome, nº de inscrição e a alternativa marcada em cada questão.";
      const tamanho = total ? ` A prova tem ${total} questões (1 a ${total}).` : "";
      const r = await openai.chat.completions.create({
        model: "gpt-4o",
        temperature: 0,
        max_tokens: 2500,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SISTEMA_UNICO },
          { role: "user", content: [{ type: "text", text: pedido + tamanho }, { type: "image_url", image_url: { url: inteira, detail: "high" } }] },
        ],
      });
      let dados: Record<string, unknown> = {};
      try { dados = JSON.parse(r.choices[0]?.message?.content || "{}"); } catch {
        return NextResponse.json({ error: "Não deu para ler este cartão. Tire outra foto, mais de perto e com luz." }, { status: 422 });
      }
      const n = total ?? (typeof dados.total_questoes === "number" ? dados.total_questoes : undefined);
      const respostas = respostasDe(dados.respostas, n && n > 0 && n <= 200 ? n : undefined);
      if (!respostas.length) {
        return NextResponse.json({ error: "Não achei questões nesta foto. Confira se é o cartão-resposta inteiro." }, { status: 422 });
      }
      const suspeita = leituraSuspeita(respostas);
      return NextResponse.json({
        nome: tipo === "gabarito" ? null : texto(dados.nome),
        inscricao: tipo === "gabarito" ? null : texto(dados.inscricao),
        respostas,
        legivel: !suspeita && dados.legivel !== false,
        observacao: suspeita ?? texto(dados.observacao),
      });
    }

    const pedidoCabecalho = tipo === "gabarito"
      ? "Folha do GABARITO OFICIAL. Informe apenas total_questoes, legivel e observacao (nome e inscricao = null)."
      : "Cartão-resposta de ALUNO. Leia nome escrito, número de inscrição (se houver), total_questoes, legivel e observacao.";

    const [cabRes, ...recortesRes] = await Promise.all([
      openai.chat.completions.create({
        model: "gpt-4o",
        temperature: 0,
        max_tokens: 400,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SISTEMA_CABECALHO },
          { role: "user", content: [{ type: "text", text: pedidoCabecalho }, { type: "image_url", image_url: { url: inteira, detail: "high" } }] },
        ],
      }),
      ...recortes.map((rec) =>
        openai.chat.completions.create({
          model: "gpt-4o",
          temperature: 0,
          max_tokens: 1400,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SISTEMA_RECORTE },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `Recorte ${rec.rotulo} (${tipo === "gabarito" ? "gabarito oficial" : "cartão do aluno"}).${total ? ` A prova vai até a questão ${total}.` : ""} Leia somente as questões inteiramente visíveis neste recorte.`,
                },
                { type: "image_url", image_url: { url: rec.url, detail: "high" } },
              ],
            },
          ],
        }),
      ),
    ]);

    let cab: Record<string, unknown> = {};
    try { cab = JSON.parse(cabRes.choices[0]?.message?.content || "{}"); } catch { /* segue com padrões */ }

    const mapas = recortesRes.map((res) => {
      try { return extrairMapaDeRecorte(res.choices[0]?.message?.content || "{}"); }
      catch { return {}; }
    });

    const nCab = typeof cab.total_questoes === "number" && cab.total_questoes > 0 && cab.total_questoes <= 200
      ? Math.floor(cab.total_questoes)
      : undefined;
    const alvoTotal = total ?? nCab;
    const { respostas, conflitos } = mesclarLeituras(mapas, alvoTotal);

    if (!respostas.length) {
      return NextResponse.json({ error: "Não achei questões nesta foto. Confira se é o cartão-resposta inteiro." }, { status: 422 });
    }

    const nenhumaMarcada = respostas.every((m) => m === null);
    const suspeita = leituraSuspeita(respostas);
    const notasObs = [
      suspeita,
      nenhumaMarcada ? "Nenhuma marcação visível foi encontrada nesta foto." : null,
      conflitos.length ? `Confira as questões: ${conflitos.slice(0, 12).join(", ")}${conflitos.length > 12 ? "…" : ""}.` : null,
      texto(cab.observacao),
    ].filter(Boolean);

    return NextResponse.json({
      nome: tipo === "gabarito" ? null : texto(cab.nome),
      inscricao: tipo === "gabarito" ? null : texto(cab.inscricao),
      respostas,
      legivel: !suspeita && !nenhumaMarcada && conflitos.length === 0 && cab.legivel !== false,
      observacao: notasObs.length ? notasObs.join(" ").slice(0, 220) : null,
    });
  } catch (e) {
    return respostaFalhaIA("simulado-ler-cartao", e);
  }
}
