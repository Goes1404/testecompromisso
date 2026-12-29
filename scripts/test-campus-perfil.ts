/**
 * Testes do "Mais detalhes" do campus: a chave que liga o pino ao perfil, o que sai para o aluno,
 * e a validação do relato. `npx tsx scripts/test-campus-perfil.ts`
 *
 * Errar a chave põe o painel de um campus no outro (ou não acha o perfil). Errar a regra de
 * publicação mostra para o aluno texto que a equipe ainda não revisou.
 */
import { campusChave, mensagemDeFeedbackValida, podeMostrarAoAluno, type PerfilDoCampus } from "../src/lib/campus-perfil";

let falhas = 0;
function ok(nome: string, obtido: unknown, esperado: unknown) {
  const passou = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!passou) falhas++;
  console.log(`${passou ? "ok  " : "FALHA"} ${nome}${passou ? "" : `\n     esperado ${JSON.stringify(esperado)}\n     obtido   ${JSON.stringify(obtido)}`}`);
}

// Chave: acento, caixa e espaços não mudam o campus; cidade e UF diferentes mudam.
ok("mesma instituição com caixa e acento diferentes: mesma chave",
  campusChave("Universidade Federal de São Paulo", "São Paulo", "sp"),
  campusChave("UNIVERSIDADE  FEDERAL DE SAO PAULO", "sao paulo", "SP"));
ok("chave tem instituição|município|UF", campusChave("Instituto Federal de São Paulo", "Avaré", "SP"), "instituto federal de sao paulo|avare|SP");
ok("mesma instituição em outra cidade: outra chave",
  campusChave("IFSP", "Avaré", "SP") === campusChave("IFSP", "Sorocaba", "SP"), false);
ok("sem município: sem chave", campusChave("IFSP", null, "SP"), null);
ok("UF com tamanho errado: sem chave", campusChave("IFSP", "Avaré", "SPP"), null);

// Publicação: só revisado ou confirmado pela instituição sai para o aluno.
const perfil = (status: PerfilDoCampus["status"]) => ({ status }) as Pick<PerfilDoCampus, "status">;
ok("rascunho não sai", podeMostrarAoAluno(perfil("rascunho")), false);
ok("gerado não sai (ainda não revisado)", podeMostrarAoAluno(perfil("gerado")), false);
ok("revisado sai", podeMostrarAoAluno(perfil("revisado")), true);
ok("confirmado pela instituição sai", podeMostrarAoAluno(perfil("confirmado_pela_instituicao")), true);

// Relato: 10 a 600 caracteres, sem espaços de sobra.
ok("relato curto recusado", mensagemDeFeedbackValida("oi").ok, false);
ok("relato de espaços não conta como texto", mensagemDeFeedbackValida("          ").ok, false);
ok("relato com 10 caracteres aceito", mensagemDeFeedbackValida("0123456789").ok, true);
ok("relato com 601 caracteres recusado", mensagemDeFeedbackValida("x".repeat(601)).ok, false);
ok("relato é gravado sem as bordas", mensagemDeFeedbackValida("  endereço mudou  "), { ok: true, texto: "endereço mudou" });

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
