/**
 * Prova da lógica pura de correção por foto (referenciada em
 * src/lib/correcao-gabarito.ts).
 *
 * Valida: marca(), respostasDe() e corrigir() com saídas realistas da IA
 * (letra limpa, pontuação, frase, múltipla marcação, branco).
 *
 * Rodar: npx tsx scripts/test-correcao-gabarito.ts
 */
import { marca, respostasDe, corrigir, type Marca } from "@/lib/correcao-gabarito";

let falhas = 0;
function chk(titulo: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) {
    falhas++;
    console.log(`FALHA: ${titulo}\n  esperado: ${JSON.stringify(esperado)}\n  obtido:   ${JSON.stringify(obtido)}`);
  } else {
    console.log(`OK: ${titulo}`);
  }
}

// ── marca(): leitura limpa ──
chk("marca 'A'", marca("A"), "A");
chk("marca null", marca(null), null);
chk("marca undefined", marca(undefined), null);
chk("marca '*'", marca("*"), "*");

// ── marca(): leitura ruidosa da IA (antes virava null/branco errado) ──
chk("marca 'A.' (ponto)", marca("A."), "A");
chk("marca '(B)' (parenteses)", marca("(B)"), "B");
chk("marca 'alternativa C'", marca("alternativa C"), "C");
chk("marca 'Resposta: D'", marca("Resposta: D"), "D");
chk("marca '1. A' (numero da questao)", marca("1. A"), "A");
chk("marca 'Q3: B'", marca("Q3: B"), "B");
chk("marca 'E -'", marca("E -"), "E");
chk("marca 'A B' (duas marcadas)", marca("A B"), "*");
chk("marca 'null' (string)", marca("null"), null);
chk("marca 'BRANCO'", marca("BRANCO"), null);
chk("marca 'nenhuma'", marca("nenhuma"), null);
chk("marca 'X' (invalido)", marca("X"), null);
chk("marca '' (vazio)", marca(""), null);

// ── respostasDe(): objeto (formato que a IA devolve) ──
chk(
  "respostasDe objeto com total",
  respostasDe({ "1": "A.", "2": "(B)", "3": null, "4": "alternativa C", "5": "A B" }, 5),
  ["A", "B", null, "C", "*"]
);
// sem total: segue a maior chave informada
chk("respostasDe objeto sem total", respostasDe({ "1": "A", "3": "C" }), ["A", null, "C"]);
// array
chk("respostasDe array", respostasDe(["A", null, "C"], 3), ["A", null, "C"]);
// objeto com total menor que lido: trunca
chk("respostasDe trunca ao total", respostasDe({ "1": "A", "2": "B", "3": "C" }, 2), ["A", "B"]);
// objeto com total maior que lido: completa com branco
chk("respostasDe completa ao total", respostasDe({ "1": "A" }, 3), ["A", null, null]);

// ── corrigir() ──
const gabarito: Marca[] = ["A", "B", "C", "D", "E"];

chk(
  "corrigir tudo certo",
  corrigir(gabarito, ["A", "B", "C", "D", "E"]),
  { acertos: 5, total: 5, porQuestao: ["certa", "certa", "certa", "certa", "certa"] }
);

chk(
  "corrigir misto (gabarito anulado/branco vale para todos; aluno branco = branco)",
  corrigir(["A", null, "*", "B", "C"], ["A", "B", "A", null, "C"]),
  {
    acertos: 4,
    total: 5,
    porQuestao: ["certa", "certa", "certa", "branco", "certa"],
  }
);

chk(
  "corrigir gabarito anulado (* ou branco) vale ponto para todos",
  corrigir(["*", null], [null, null]),
  { acertos: 2, total: 2, porQuestao: ["certa", "certa"] }
);

console.log(falhas === 0 ? "\n✔ TODOS OS TESTES PASSARAM" : `\n❌ ${falhas} TESTE(S) FALHARAM`);
process.exit(falhas === 0 ? 0 : 1);
