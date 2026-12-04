/**
 * Avaliação da leitura com FOTOS REAIS de cartões e a IA de verdade.
 *
 *   OPENAI_API_KEY=... npx tsx scripts/avaliar-cartoes-reais.ts [pasta]
 *
 * Pasta padrão: scripts/fixtures/cartoes. Para cada foto (`.jpg`/`.jpeg`/`.png`/`.webp`)
 * precisa existir um `.json` com o MESMO nome e o que está realmente marcado, conferido
 * por uma pessoa olhando o papel:
 *
 *   { "tipo": "aluno", "respostas": "CDDBD-DE*A..." }
 *
 * `respostas`: uma letra por questão, em ordem; "-" = em branco; "*" = duas ou mais.
 * `tipo`: "aluno" (padrão) ou "gabarito".
 *
 * O que é cobrado (sai com erro se falhar): NENHUMA questão com palpite errado pode
 * ficar fora da lista de conferência ("errada calada"). O resto é informação:
 * quantas a IA acertou sozinha e quantas foram para conferência (custo de trabalho).
 *
 * ⚠️ As fotos têm nome e marcações de alunos menores: a pasta está no .gitignore.
 * Não suba fotos reais para o repositório.
 */
import fs from "fs";
import path from "path";
import { OpenAI } from "openai";
import { lerCartao, modeloOpenAI } from "../src/lib/leitura-cartao";
import { marca, Marca } from "../src/lib/correcao-gabarito";

const pasta = process.argv[2] || path.join(__dirname, "fixtures", "cartoes");
const tipos: Record<string, string> = { ".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".webp": "webp" };

(async () => {
  if (!process.env.OPENAI_API_KEY) {
    console.error("Defina OPENAI_API_KEY (a mesma da Vercel) para rodar a avaliação.");
    process.exit(2);
  }
  const fotos = fs.existsSync(pasta) ? fs.readdirSync(pasta).filter((f) => tipos[path.extname(f).toLowerCase()]) : [];
  if (!fotos.length) {
    console.error(`Nenhuma foto em ${pasta}. Veja scripts/fixtures/cartoes/LEIA-ME.md.`);
    process.exit(2);
  }
  const modelo = modeloOpenAI(new OpenAI({ apiKey: process.env.OPENAI_API_KEY }));
  let caladas = 0, total = 0, acertosIA = 0, conferir = 0;

  for (const f of fotos) {
    const base = f.slice(0, -path.extname(f).length);
    const jsonPath = path.join(pasta, `${base}.json`);
    if (!fs.existsSync(jsonPath)) { console.log(`PULEI ${f}: falta ${base}.json com as respostas conferidas`); continue; }
    const certo = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as { tipo?: string; respostas: string | string[] };
    const verdade: Marca[] = (Array.isArray(certo.respostas) ? certo.respostas : certo.respostas.replace(/\s/g, "").split(""))
      .map((c) => (c === "*" ? "*" : marca(c)));
    const imagem = `data:image/${tipos[path.extname(f).toLowerCase()]};base64,${fs.readFileSync(path.join(pasta, f)).toString("base64")}`;
    const tipo = certo.tipo === "gabarito" ? "gabarito" : "aluno";

    const inicio = Date.now();
    const r = await lerCartao({ image: imagem, tipo, total: verdade.length }, modelo);
    const erradas = r.respostas.map((m, i) => (m !== verdade[i] ? i + 1 : 0)).filter(Boolean);
    const semConferir = erradas.filter((q) => !r.revisar.includes(q));
    const certasSozinhas = verdade.filter((v, i) => r.respostas[i] === v && !r.revisar.includes(i + 1)).length;

    caladas += semConferir.length; total += verdade.length; acertosIA += certasSozinhas; conferir += r.revisar.length;
    console.log(
      `${semConferir.length ? "FALHA" : "ok   "} ${f}: ${certasSozinhas}/${verdade.length} certas sem conferência · ` +
      `${r.metodo === "grade" ? "grade" : "só IA"} · ${r.revisar.length} para conferir · concordância ${Math.round(r.concordancia * 100)}%` +
      `${r.refazer ? " · pediu outra foto" : ""} · ${((Date.now() - inicio) / 1000).toFixed(1)} s` +
      (semConferir.length ? `\n      ERRADAS CALADAS: ${semConferir.map((q) => `Q${q} lida ${r.respostas[q - 1] ?? "branco"}, era ${verdade[q - 1] ?? "branco"}`).join("; ")}` : ""),
    );
  }

  console.log(`\nResumo: ${acertosIA}/${total} questões certas sem conferência (${total ? Math.round((acertosIA / total) * 100) : 0}%), ` +
    `${conferir} para conferir, ${caladas} erradas caladas.`);
  if (caladas) { console.error("REPROVADO: houve letra errada sem ir para conferência."); process.exit(1); }
  console.log("APROVADO: toda letra errada foi para conferência.");
})();
