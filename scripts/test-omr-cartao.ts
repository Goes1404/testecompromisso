/**
 * Prova da leitura por GRADE (src/lib/omr-cartao.ts) e da junção grade + IA.
 *
 *   npx tsx scripts/test-omr-cartao.ts
 *
 * 1. Desenha um cartão no formato do simulado (cabeçalho com quadro, tabela 1–30 à
 *    esquerda e 31–50 à direita, quadrados com a letra impressa, marcação = quadrado
 *    pintado a lápis, com falhas) e o fotografa de vários jeitos ruins: torto, de
 *    ponta-cabeça, deitado, escuro, com sombra, pequeno, com perspectiva.
 *    Regra: NENHUMA letra errada sai com certeza alta. A grade pode recusar a foto
 *    (aí a leitura volta para a IA), mas nunca inventar.
 * 2. Dupla e marcação fraca saem com certeza baixa; branco sempre vai para conferência.
 * 3. `combinarGradeEIA`: o que vai para conferência em cada caso.
 * 4. Se houver fotos reais em scripts/fixtures/cartoes (fora do git), lê cada uma
 *    e compara com o .json conferido por uma pessoa.
 */
import fs from "fs";
import path from "path";
import sharp from "sharp";
import { lerGradeDaFoto, combinarGradeEIA, resultadoDaGrade, classificarLinha, type ResultadoDaGrade } from "../src/lib/omr-cartao";
import { lerCartao, type ModeloDeVisao } from "../src/lib/leitura-cartao";
import type { MapaDeLeitura, Marca } from "../src/lib/correcao-gabarito";

let falhas = 0;
const ok = (cond: boolean, nome: string, extra = "") => {
  console.log(`${cond ? "ok  " : "FALHOU"} ${nome}${extra ? `  (${extra})` : ""}`);
  if (!cond) falhas++;
};

// ── 1. Cartão sintético no formato do simulado ─────────────────────────────
const L = ["A", "B", "C", "D", "E"];
// Gabarito "do aluno": inclui dupla (Q7), branco (Q12) e marcação fraca (Q40).
const RESP: (string | null)[] = "CDDBDAECAEABEDADBACCDEADEBCECDADDCDABECCECDCECDDCE".split("");
RESP[6] = "*"; RESP[11] = null;
const FRACA = 40;

function desenharCartao(): string {
  const W = 1240, H = 1754; // A4 a 150 dpi
  const cw = 70, ch = 38;
  const partes: string[] = [`<rect width="${W}" height="${H}" fill="#f4f2ec"/>`];
  partes.push(`<text x="80" y="90" font-family="Arial" font-size="30" font-weight="bold">PREFEITURA - 2º SIMULADO ETEC/2026</text>`);
  partes.push(`<rect x="60" y="130" width="1120" height="190" rx="18" fill="none" stroke="#222" stroke-width="3"/>`);
  partes.push(`<text x="90" y="200" font-family="Arial" font-size="26">Aluno(a): Fulano de Tal</text>`);
  partes.push(`<text x="90" y="280" font-family="Arial" font-size="26">Escola que estuda: E. E. Exemplo</text>`);
  const tabela = (x0: number, y0: number, de: number, ate: number) => {
    for (let q = de; q <= ate; q++) {
      const y = y0 + (q - de) * ch;
      partes.push(`<text x="${x0 - 60}" y="${y + 27}" font-family="Arial" font-size="24" font-weight="bold">${q}</text>`);
      const r = RESP[q - 1];
      for (let c = 0; c < 5; c++) {
        const x = x0 + c * cw;
        partes.push(`<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="none" stroke="#333" stroke-width="2"/>`);
        partes.push(`<text x="${x + cw / 2 - 8}" y="${y + 26}" font-family="Arial" font-size="20">${L[c]}</text>`);
        const pinta = r === L[c] || (r === "*" && (c === 1 || c === 3));
        if (pinta) {
          const fraca = q === FRACA;
          // lápis: preenche quase todo o quadrado, com falhas nas bordas
          partes.push(`<rect x="${x + 4}" y="${y + 4}" width="${cw - 9}" height="${ch - 7}" fill="${fraca ? "#777777" : "#2a2a2a"}" opacity="${fraca ? 0.6 : 0.93}"/>`);
          if (!fraca) partes.push(`<rect x="${x + 12}" y="${y + 10}" width="6" height="${ch - 20}" fill="#555"/>`);
        }
      }
    }
  };
  tabela(200, 380, 1, 30);
  tabela(760, 380, 31, 50);
  partes.push(`<text x="760" y="1350" font-family="Arial" font-size="22">Atenção: pinte todo o quadrado da alternativa.</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${partes.join("")}</svg>`;
}

async function fotos(base: Buffer): Promise<[string, Buffer][]> {
  const meta = await sharp(base).metadata();
  const W = meta.width!, H = meta.height!;
  const sombra = Buffer.from(`<svg width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="black" stop-opacity="0.5"/><stop offset="0.7" stop-color="black" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
  const mesa = (b: Buffer, graus: number) => sharp(b).rotate(graus, { background: "#5b4a3a" }).jpeg({ quality: 80 }).toBuffer();
  return [
    ["reta", await sharp(base).jpeg({ quality: 85 }).toBuffer()],
    ["torta +5°", await mesa(base, 5)],
    ["torta -8°", await mesa(base, -8)],
    ["ponta-cabeça", await mesa(base, 180)],
    ["deitada", await mesa(base, 90)],
    ["perspectiva", await sharp(base).affine([[1, 0.06], [0.04, 1]], { background: "#5b4a3a" }).jpeg().toBuffer()],
    ["escura", await sharp(base).linear(0.5, 0).jpeg().toBuffer()],
    ["sem contraste", await sharp(base).linear(0.35, 120).jpeg().toBuffer()],
    ["sombra", await sharp(base).composite([{ input: sombra }]).jpeg().toBuffer()],
    ["pequena (700 px)", await sharp(base).resize({ width: 700 }).jpeg({ quality: 55 }).toBuffer()],
  ];
}

function erradasCaladas(r: ResultadoDaGrade, verdade: (string | null)[]): number[] {
  const lista: number[] = [];
  for (let q = 1; q <= verdade.length; q++) {
    const l = r.questoes[q];
    // Branco nunca passa calado (sempre vai para conferência): conta só LETRA errada.
    if (l && l.certeza === "alta" && l.marca !== null && l.marca !== verdade[q - 1]) lista.push(q);
  }
  return lista;
}

(async () => {
  const base = await sharp(Buffer.from(desenharCartao())).png().toBuffer();
  let lidas = 0;
  for (const [nome, foto] of await fotos(base)) {
    const r = await lerGradeDaFoto(foto, 50);
    const caladas = r.ok ? erradasCaladas(r, RESP) : [];
    ok(caladas.length === 0, `${nome}: nenhuma letra errada com certeza alta`, r.ok ? `giro ${r.giro}°` : `recusou: ${r.motivo}`);
    if (r.ok) {
      lidas++;
      ok(r.questoes[7].marca === "*" && r.questoes[7].certeza === "baixa", `${nome}: dupla (Q7) vai para conferência`);
      ok(r.questoes[12].marca === null, `${nome}: branco (Q12)`);
      ok(r.questoes[FRACA].certeza === "baixa" || r.questoes[FRACA].marca === null, `${nome}: marcação fraca (Q${FRACA}) não passa como certa`, `${r.questoes[FRACA].marca} ${r.questoes[FRACA].certeza} ${r.questoes[FRACA].preenchimento.join(" ")}`);
    }
  }
  ok(lidas >= 8, "a grade fecha na maioria das fotos ruins", `${lidas} de 10`);

  // Gabarito com outro nº de questões: a grade recusa em vez de encaixar à força.
  const errado = await lerGradeDaFoto(await sharp(base).jpeg().toBuffer(), 45);
  ok(!errado.ok && /50 linhas/.test(errado.motivo ?? ""), "total diferente do gabarito: recusa com o motivo", errado.motivo);

  // Foto que não é cartão: recusa.
  const branca = await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#eeeeee" } }).jpeg().toBuffer();
  ok(!(await lerGradeDaFoto(branca, 50)).ok, "foto sem grade: recusa");

  // ── 2. Classificação de uma linha ────────────────────────────────────────
  ok(classificarLinha([0.95, 0.05, 0.1, 0.08, 0.06]).marca === "A" && classificarLinha([0.95, 0.05, 0.1, 0.08, 0.06]).certeza === "alta", "linha: A nítido");
  ok(classificarLinha([0.9, 0.05, 0.85, 0.08, 0.06]).marca === "*", "linha: duas pintadas = dupla");
  ok(classificarLinha([0.05, 0.05, 0.1, 0.08, 0.06]).marca === null, "linha: branco");
  ok(classificarLinha([0.05, 0.42, 0.1, 0.08, 0.06]).certeza === "baixa", "linha: marcação a meio = certeza baixa");
  ok(classificarLinha([0.9, 0.38, 0.1, 0.08, 0.06]).certeza === "baixa", "linha: rasura ao lado = certeza baixa");

  // ── 3. Grade + IA ────────────────────────────────────────────────────────
  const grade = (marcas: { m: Marca; f: number[]; c?: "alta" | "baixa" }[]): ResultadoDaGrade => ({
    ok: true, tabelas: [], questoes: Object.fromEntries(marcas.map((x, i) => [i + 1, { marca: x.m, certeza: x.c ?? "alta", preenchimento: x.f }])),
  });
  const nit = (m: "A" | "B" | "C" | "D" | "E") => ({ m, f: L.map((l) => (l === m ? 0.95 : 0.05)) });
  const meia = (m: "A" | "B" | "C" | "D" | "E") => ({ m, f: L.map((l) => (l === m ? 0.62 : 0.05)) });
  const ia = (s: string): MapaDeLeitura => Object.fromEntries(s.split("").map((c, i) => [i + 1, { marca: c === "-" ? null : (c as Marca), certeza: "alta" as const }]));

  const g10 = grade(["A", "B", "C", "D", "E", "A", "B", "C", "D", "E"].map((m) => nit(m as "A")));
  let c = combinarGradeEIA(g10, ia("ABCDEABCDE"), 10);
  ok(c.revisar.length === 0 && c.respostas.join("") === "ABCDEABCDE", "grade e IA iguais: nada a conferir");
  c = combinarGradeEIA(g10, ia("ABCDEABCDA"), 10);
  ok(c.revisar.length === 0 && c.respostas[9] === "E", "IA erra uma, grade nítida: vale a grade");
  c = combinarGradeEIA(grade([nit("A"), meia("B"), nit("C"), nit("D"), nit("E"), nit("A")]), ia("ACCDEA"), 6);
  ok(c.revisar.join() === "2" && /Grade leu B, IA leu C/.test(c.motivos[2]), "marcação não nítida + IA diferente: conferir", c.motivos[2]);
  c = combinarGradeEIA(grade([nit("A"), meia("B"), nit("C"), nit("D"), nit("E"), nit("A")]), ia("ABCDEA"), 6);
  ok(c.revisar.length === 0, "marcação não nítida + IA igual: passa");
  c = combinarGradeEIA(g10, ia("EDCBAEDCBA"), 10);
  ok(c.refazer && c.revisar.length === 8, "grade e IA discordam na folha toda: nenhuma divergência passa", `${c.revisar.length} para conferir`);
  c = combinarGradeEIA(g10, {}, 10);
  ok(c.revisar.length === 0 && !c.refazer, "IA falhou: vale a grade nítida");
  c = combinarGradeEIA(grade([nit("A"), { m: "*", f: [0.9, 0.9, 0, 0, 0], c: "baixa" }, { m: null, f: [0, 0, 0, 0, 0] }, { m: "D", f: [0, 0, 0, 0.45, 0], c: "baixa" }]), ia("A*-D"), 4);
  ok(c.revisar.join() === "2,4" && c.respostas[2] === null, "dupla e fraca vão para conferência; branco limpo fica em branco", c.revisar.join());
  c = combinarGradeEIA(grade([nit("A"), { m: null, f: [0, 0, 0, 0, 0] }, { m: null, f: [0, 0, 0.14, 0, 0], c: "baixa" }]), ia("ACC"), 3);
  ok(c.revisar.join() === "2,3", "branco com letra vista pela IA ou lápis fraco: conferir", c.revisar.join());

  // lerCartao com grade: só 2 chamadas à IA (cabeçalho + conferência)
  let chamadas = 0;
  const modelo: ModeloDeVisao = async ({ esquema }) => {
    chamadas++;
    if (esquema.nome === "cabecalho_cartao") return JSON.stringify({ nome: "Fulano de Tal", inscricao: "12", total_questoes: 50, legivel: true, observacao: null });
    return JSON.stringify({ itens: RESP.map((m, i) => ({ questao: i + 1, marcada: m === null ? "BRANCO" : m === "*" ? "DUPLA" : m, certeza: "alta" })) });
  };
  const dataUrl = `data:image/jpeg;base64,${(await sharp(base).jpeg().toBuffer()).toString("base64")}`;
  const r = await lerCartao({ image: dataUrl, tipo: "aluno", total: 50 }, modelo);
  ok(r.metodo === "grade" && chamadas === 1, "lerCartao: grade fechou, IA só lê o cabeçalho (1 chamada)", `${r.metodo}, ${chamadas} chamadas`);
  ok(r.revisar.join() === `7,${FRACA}` && r.respostas[11] === null, "lerCartao: conferir só dupla e fraca; branco (Q12) fica em branco", r.revisar.join());
  ok(r.nome === "Fulano de Tal" && r.inscricao === "12", "lerCartao: nome e inscrição vêm da IA");

  const falha: ModeloDeVisao = async () => { throw new Error("rede"); };
  const semIA = await lerCartao({ image: dataUrl, tipo: "aluno", total: 50 }, falha);
  ok(semIA.metodo === "grade" && semIA.respostas.filter((m, i) => m === RESP[i]).length >= 49, "lerCartao: IA fora do ar, a grade ainda lê");
  ok(!!semIA.avisoNome && semIA.nome === null, "lerCartao: IA fora do ar avisa que o nome não foi lido (não cala)", String(semIA.avisoNome));
  const semCredito: ModeloDeVisao = async () => { throw Object.assign(new Error("429"), { status: 429, code: "insufficient_quota" }); };
  const semCred = await lerCartao({ image: dataUrl, tipo: "aluno", total: 50 }, semCredito);
  ok(/sem crédito/.test(semCred.avisoNome ?? "") && semCred.respostas.filter((m, i) => m === RESP[i]).length >= 49, "lerCartao: sem crédito da OpenAI diz isso e a grade ainda lê", String(semCred.avisoNome));
  ok(r.avisoNome === null, "lerCartao: IA no ar, sem aviso de nome");

  // resultadoDaGrade: a grade decide sozinha
  const rg = resultadoDaGrade(grade([nit("A"), meia("B"), { m: "*", f: [0.9, 0.9, 0, 0, 0], c: "baixa" }, { m: null, f: [0, 0, 0, 0, 0] },
    { m: null, f: [0, 0, 0.14, 0, 0], c: "baixa" }, { m: "C", f: [0, 0, 0.45, 0, 0], c: "baixa" }, nit("E"), nit("D"), nit("C"), nit("B")]), 10);
  ok(rg.revisar.join() === "3,5,6" && rg.respostas.slice(0, 4).join() === "A,B,*," && !rg.refazer,
    "grade sozinha: conferir só dupla, branco com lápis fraco e marcação fraca", rg.revisar.join());
  ok(resultadoDaGrade(grade([{ m: "*", f: [], c: "baixa" }, { m: "A", f: [], c: "baixa" }, nit("A"), nit("B")]), 4).refazer,
    "mais de 30% da folha em conferência: foto ruim, conferir o cartão todo");

  // IA lendo tudo errado (como no 1º lote real) não muda nada quando a grade fecha.
  const iaRuim: ModeloDeVisao = async ({ esquema }) =>
    esquema.nome === "cabecalho_cartao"
      ? JSON.stringify({ nome: "Fulano de Tal", inscricao: "12", total_questoes: 50, legivel: false, observacao: null })
      : JSON.stringify({ itens: RESP.map((_, i) => ({ questao: i + 1, marcada: "E", certeza: "alta" })) });
  const r2 = await lerCartao({ image: dataUrl, tipo: "aluno", total: 50 }, iaRuim);
  ok(r2.revisar.join() === `7,${FRACA}` && !r2.refazer && r2.respostas.filter((m, i) => m === RESP[i]).length === 50,
    "IA lendo tudo errado: a grade decide, conferir só dupla e fraca", r2.revisar.join());

  // ── 4. Fotos reais (fora do git) ─────────────────────────────────────────
  const pasta = path.join(__dirname, "fixtures", "cartoes");
  const reais = fs.existsSync(pasta) ? fs.readdirSync(pasta).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)) : [];
  for (const f of reais) {
    const json = path.join(pasta, f.replace(/\.[^.]+$/, ".json"));
    if (!fs.existsSync(json)) continue;
    const verdade = (JSON.parse(fs.readFileSync(json, "utf8")).respostas as string).replace(/\s/g, "").split("").map((x) => (x === "-" ? null : x));
    const real = await lerCartao({ image: `data:image/jpeg;base64,${fs.readFileSync(path.join(pasta, f)).toString("base64")}`, tipo: "aluno", total: verdade.length }, iaRuim);
    const erradasReal = real.respostas.map((m, i) => (m !== verdade[i] && !real.revisar.includes(i + 1) ? i + 1 : 0)).filter(Boolean);
    ok(real.metodo === "grade" && erradasReal.length === 0 && real.revisar.length <= 2, `foto real ${f} na tela: nota certa e quase nada para conferir (IA ruim)`,
      `${real.revisar.length} para conferir, ${erradasReal.length} erradas`);
    // A foto como veio e a mesma foto piorada (torta, de ponta-cabeça, com sombra).
    for (const [como, foto] of await fotos(fs.readFileSync(path.join(pasta, f)))) {
      const g = await lerGradeDaFoto(foto, verdade.length);
      const caladas = g.ok ? erradasCaladas(g, verdade) : [];
      const certas = g.ok ? verdade.filter((v, i) => g.questoes[i + 1]?.marca === v && g.questoes[i + 1].certeza === "alta").length : 0;
      ok(caladas.length === 0, `foto real ${f} (${como}): nenhuma errada com certeza alta`, g.ok ? `${certas}/${verdade.length} lidas sozinhas` : `grade recusou: ${g.motivo}`);
    }
  }
  if (!reais.length) console.log("(sem fotos reais em scripts/fixtures/cartoes — veja o LEIA-ME)");

  console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo ok");
  process.exit(falhas ? 1 : 0);
})();
