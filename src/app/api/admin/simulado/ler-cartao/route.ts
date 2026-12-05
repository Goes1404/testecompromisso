import { NextResponse } from "next/server";
import { OpenAI } from "openai";
import { exigirAdmin } from "@/lib/server-auth";
import { respostaFalhaIA } from "@/lib/ia-status";
import { lerCartao, modeloOpenAI } from "@/lib/leitura-cartao";

/**
 * Lê a foto de um cartão-resposta do simulado (gabarito oficial ou cartão de
 * aluno). Só LÊ: quem corrige é `corrigir()`. Só admin/staff. A foto não é
 * guardada (entra, é lida e some).
 *
 * Devolve `respostas` (palpite por questão) e `revisar` (questões que a equipe
 * precisa conferir: leituras diferentes, duas marcadas, em branco, pouco
 * nítida). A tela não deixa lançar cartão com `revisar` pendente. Como a
 * leitura funciona: `src/lib/leitura-cartao.ts`.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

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
    const modelo = modeloOpenAI(new OpenAI({ apiKey: process.env.OPENAI_API_KEY }));
    const r = await lerCartao({ image, tipo, total }, modelo);
    if (!r.respostas.length) {
      return NextResponse.json({ error: "Não achei questões nesta foto. Confira se é o cartão-resposta inteiro." }, { status: 422 });
    }
    return NextResponse.json({
      nome: r.nome,
      inscricao: r.inscricao,
      sala: r.sala,
      respostas: r.respostas,
      revisar: r.revisar,
      motivos: r.motivos,
      refazer: r.refazer,
      concordancia: Math.round(r.concordancia * 100) / 100,
      legivel: r.legivel,
      observacao: r.observacao,
      metodo: r.metodo,
      avisoNome: r.avisoNome,
    });
  } catch (e) {
    return respostaFalhaIA("simulado-ler-cartao", e);
  }
}
