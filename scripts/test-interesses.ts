/**
 * Testes do teste de interesses (orientação de curso).
 * `npx tsx scripts/test-interesses.ts`
 */
import { readFileSync } from "node:fs";
import {
  AVISO_DO_TESTE, ESCALA, PERFIS, PONTOS_POR_TIPO, QUESTOES, TIPOS, TAMANHO_DO_RANKING, calcularInteresses, rankingDeProfissoes, respondidas,
  type Respostas, type Tipo,
} from "../src/lib/interesses";

let falhas = 0;
const eq = (nome: string, obtido: unknown, esperado: unknown) => {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${ok ? "" : ` → obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
};

const todas = (v: number): Respostas => Object.fromEntries(QUESTOES.map((q) => [q.id, v]));
const so = (tipo: Tipo, alto: number, resto: number): Respostas => Object.fromEntries(QUESTOES.map((q) => [q.id, q.tipo === tipo ? alto : resto]));

/* ─── o instrumento ─── */
eq("24 perguntas", QUESTOES.length, 24);
eq("ids de 1 a 24, sem repetir", QUESTOES.map((q) => q.id), Array.from({ length: 24 }, (_, i) => i + 1));
eq("4 perguntas por tipo", TIPOS.map((t) => QUESTOES.filter((q) => q.tipo === t).length), [4, 4, 4, 4, 4, 4]);
eq("tipos misturados (nunca dois iguais em seguida)", QUESTOES.every((q, i) => i === 0 || QUESTOES[i - 1].tipo !== q.tipo), true);
eq("texto de pergunta único e não vazio", new Set(QUESTOES.map((q) => q.texto)).size === 24 && QUESTOES.every((q) => q.texto.trim().length > 10), true);
eq("escala de 5 pontos e teto de 16 por tipo", [ESCALA.length, PONTOS_POR_TIPO], [5, 16]);
eq("todo tipo tem perfil, profissões e buscas", TIPOS.every((t) => PERFIS[t].nome && PERFIS[t].profissoes.length >= 3 && PERFIS[t].buscas.length >= 3), true);
eq("buscas já sem acento e em minúsculas (a busca do SISU é assim)", TIPOS.every((t) => PERFIS[t].buscas.every((b) => b === b.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase())), true);

/* ─── a conta ─── */
const r = calcularInteresses(so("I", 4, 0))!;
eq("tipo marcado 4× = 16 pontos, os outros 0", r.pontos, { R: 0, I: 16, A: 0, S: 0, E: 0, C: 0 });
eq("destaque: o tipo forte e o próximo na ordem fixa", [r.ordem[0], r.destaque[0], r.semPerfil], ["I", "I", false]);
eq("empate entre os fracos entra por ordem fixa (R antes de A)", r.ordem, ["I", "R", "A", "S", "E", "C"]);
{
  const respostas = Object.fromEntries(QUESTOES.map((q) => [q.id, q.tipo === "S" ? 4 : q.tipo === "A" ? 3 : q.tipo === "C" ? 1 : 0]));
  const x = calcularInteresses(respostas)!;
  eq("perfil misto: os dois mais altos", x.destaque, ["S", "A"]);
  eq("pontos somados por tipo", x.pontos, { R: 0, I: 0, A: 12, S: 16, E: 0, C: 4 });
}
{
  const respostas = Object.fromEntries(QUESTOES.map((q) => [q.id, q.tipo === "R" ? 4 : q.tipo === "E" ? 4 : q.tipo === "C" ? 4 : 0]));
  eq("empate no 2º lugar traz o 3º junto", calcularInteresses(respostas)!.destaque, ["R", "E", "C"]);
}
eq("tudo no máximo: nada se destaca (sem perfil)", calcularInteresses(todas(4))!.semPerfil, true);
eq("tudo no zero: sem perfil", calcularInteresses(todas(0))!.semPerfil, true);
eq("tudo 'mais ou menos': sem perfil", calcularInteresses(todas(2))!.semPerfil, true);
eq("sem perfil não destaca ninguém", calcularInteresses(todas(3))!.destaque, []);
eq("diferença pequena entre os tipos (≤4 pontos): sem perfil", calcularInteresses(so("A", 2, 1))!.semPerfil, true);
eq("diferença de 5 pontos já é perfil", calcularInteresses(Object.fromEntries(QUESTOES.map((q) => [q.id, q.tipo === "A" ? 4 : 2])))!.semPerfil, false);

/* ─── o que NÃO se chuta ─── */
eq("resposta faltando: sem resultado", calcularInteresses({ ...todas(2), 7: undefined as unknown as number }), null);
{ const incompleta = todas(2); delete incompleta[24]; eq("só 23 respostas: sem resultado", calcularInteresses(incompleta), null); }
eq("resposta fora da escala (5): sem resultado", calcularInteresses({ ...todas(2), 3: 5 }), null);
eq("resposta negativa: sem resultado", calcularInteresses({ ...todas(2), 3: -1 }), null);
eq("resposta fracionária: sem resultado", calcularInteresses({ ...todas(2), 3: 2.5 }), null);
eq("resposta em texto: sem resultado", calcularInteresses({ ...todas(2), 3: "4" as unknown as number }), null);

/* ─── ranking de profissões (sugestão, em ordem) ─── */
eq("toda profissão tem curso de busca (sem acento e minúsculo)", TIPOS.every((t) => PERFIS[t].profissoes.every((p) => p.curso && p.curso === p.curso.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase())), true);
{
  const rk = rankingDeProfissoes(calcularInteresses(so("I", 4, 0))!);
  eq("ranking com 5 posições numeradas de 1 a 5", rk.map((s) => s.posicao), [1, 2, 3, 4, 5]);
  eq("sem nome repetido no ranking", new Set(rk.map((s) => s.profissao.nome)).size, rk.length);
  eq("a primeira vem da área mais forte", rk[0].area, "I");
}
{
  const x = calcularInteresses(Object.fromEntries(QUESTOES.map((q) => [q.id, q.tipo === "S" ? 4 : q.tipo === "A" ? 3 : q.tipo === "C" ? 1 : 0])))!;
  const rk = rankingDeProfissoes(x);
  eq("áreas em destaque se alternam: 1ª de cada, depois 2ª de cada", rk.slice(0, 4).map((s) => s.area), [x.destaque[0], x.destaque[1], x.destaque[0], x.destaque[1]]);
  eq("nunca passa do tamanho do ranking", rk.length <= TAMANHO_DO_RANKING && rk.length >= 3, true);
  eq("só profissões das áreas em destaque", rk.every((s) => x.destaque.includes(s.area)), true);
}
eq("sem perfil: sem ranking", rankingDeProfissoes(calcularInteresses(todas(2))!), []);
eq("limite respeitado", rankingDeProfissoes(calcularInteresses(so("A", 4, 0))!, 3).length, 3);
eq("progresso conta só respostas válidas", respondidas({ 1: 0, 2: 4, 3: 9, 4: -1, 5: 2.5 }), 2);

/* ─── privacidade: nada é gravado ─── */
const codigo = readFileSync(new URL("../src/lib/interesses.ts", import.meta.url), "utf8");
eq("a biblioteca não importa nada (nem banco nem armazenamento)", /^\s*import\s/m.test(codigo), false);
eq("nem menciona localStorage/sessionStorage/supabase/fetch no código", /(localStorage|sessionStorage|supabase|fetch\()/.test(codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), false);
for (const arq of ["src/components/sisu/TesteDeInteresses.tsx"]) {
  try {
    const c = readFileSync(new URL(`../${arq}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    eq(`${arq}: sem storage, banco ou rede`, /(localStorage|sessionStorage|supabase|fetch\(|indexedDB)/.test(c), false);
  } catch { eq(`${arq} existe`, false, true); }
}
eq("o aviso diz que não é exame e que nada fica salvo", /não é um exame/.test(AVISO_DO_TESTE) && /não ficam salvas/.test(AVISO_DO_TESTE), true);

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
