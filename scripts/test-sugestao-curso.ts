/**
 * Testes da sugestão de curso por nota (src/lib/sugestao-curso.ts).
 * `npx tsx scripts/test-sugestao-curso.ts`
 */
import { readFileSync } from "node:fs";
import { TAMANHO_DO_GRUPO, montarSugestoes, ufsDasLinhas } from "../src/lib/sugestao-curso";
import type { LinhaDoCurso } from "../src/components/sisu/comum";

let falhas = 0;
const eq = (nome: string, obtido: unknown, esperado: unknown) => {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${ok ? "" : ` → obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`}`);
};

let seq = 0;
/** Linha de teste: `diferenca` é a folga oficial; `estimativa` é a faixa média da estimativa (null = sem estimativa). */
function linha(curso: string, instituicao: string, municipio: string, uf: string, sitFaixa: string | null, diferenca: number | null, corte = 700, estimativa: number | null = null): LinhaDoCurso {
  seq++;
  const sit = sitFaixa ? { faixa: sitFaixa, diferenca, texto: "" } : null;
  return {
    o: { id: `id${seq}`, curso, instituicao, sigla: "", municipio, uf } as unknown as LinhaDoCurso["o"],
    melhor: sit ? ({ ano: 2025, nota: corte + (diferenca ?? 0), areasQueBarram: [] } as unknown as LinhaDoCurso["melhor"]) : null,
    corte: { oferta_id: `id${seq}`, modalidade: "AC", data: "2026-01-23", nota_corte: corte, vagas: 1 } as unknown as LinhaDoCurso["corte"],
    sit: sit as LinhaDoCurso["sit"],
    estimada: estimativa === null ? null : ({ faixa: { baixo: estimativa - 10, medio: estimativa, alto: estimativa + 10 }, sit: { faixa: sitFaixa ?? "longe", texto: "" } } as unknown as LinhaDoCurso["estimada"]),
  };
}

/* ─── grupos pela faixa ─── */
{
  const s = montarSugestoes([
    linha("Direito", "USP", "São Paulo", "SP", "folga", 45),
    linha("Medicina", "UNIFESP", "São Paulo", "SP", "dentro", 5),
    linha("Engenharia", "UFABC", "Santo André", "SP", "quase", -12),
    linha("Filosofia", "UFSCAR", "São Carlos", "SP", "longe", -90),
  ], "oficial");
  eq("folga entra em 'segura'", s.segura.map((x) => x.linha.o.curso), ["Direito"]);
  eq("dentro entra em 'no_limite'", s.no_limite.map((x) => x.linha.o.curso), ["Medicina"]);
  eq("quase entra em 'vale_tentar'", s.vale_tentar.map((x) => x.linha.o.curso), ["Engenharia"]);
  eq("longe não entra em nenhum grupo", [s.segura, s.no_limite, s.vale_tentar].flat().some((x) => x.linha.o.curso === "Filosofia"), false);
  eq("grupo guarda a folga", s.segura[0].margem, 45);
}

/* ─── dentro de cada grupo: o mais perto do corte primeiro na 'segura' ─── */
{
  const s = montarSugestoes([
    linha("Ciências", "UFRJ", "Rio", "RJ", "folga", 90),
    linha("Letras", "UFF", "Niterói", "RJ", "folga", 22),
    linha("História", "UERJ", "Rio", "RJ", "folga", 55),
  ], "oficial");
  eq("'segura' ordena da folga menor para a maior", s.segura.map((x) => x.linha.o.curso), ["Letras", "História", "Ciências"]);
}
{
  const s = montarSugestoes([
    linha("A", "X1", "Cidade", "SP", "dentro", 1),
    linha("B", "X2", "Cidade", "SP", "dentro", 9),
    linha("C", "X3", "Cidade", "SP", "dentro", 4),
  ], "oficial");
  eq("'no_limite' ordena da maior folga para a menor (menos arriscado primeiro)", s.no_limite.map((x) => x.linha.o.curso), ["B", "C", "A"]);
}
{
  const s = montarSugestoes([
    linha("A", "Y1", "Cidade", "SP", "quase", -30),
    linha("B", "Y2", "Cidade", "SP", "quase", -4),
    linha("C", "Y3", "Cidade", "SP", "quase", -15),
  ], "oficial");
  eq("'vale_tentar' ordena do mais perto do corte para o mais longe", s.vale_tentar.map((x) => x.linha.o.curso), ["B", "C", "A"]);
}

/* ─── limite e campus ─── */
{
  const muitos = Array.from({ length: 8 }, (_, i) => linha(`Curso ${i}`, `Campus ${i}`, "Cidade", "SP", "folga", 20 + i));
  eq("cada grupo mostra no máximo 3", montarSugestoes(muitos, "oficial").segura.length, TAMANHO_DO_GRUPO);
  eq("o limite é 3", TAMANHO_DO_GRUPO, 3);
}
{
  const s = montarSugestoes([
    linha("Direito", "USP", "São Paulo", "SP", "folga", 30),
    linha("Economia", "USP", "São Paulo", "SP", "folga", 40),
    linha("Engenharia", "USP", "São Carlos", "SP", "folga", 50),
  ], "oficial");
  eq("mesmo campus não repete no mesmo grupo (USP São Paulo aparece uma vez)", s.segura.map((x) => x.linha.o.curso), ["Direito", "Engenharia"]);
}
{
  const s = montarSugestoes([
    linha("Direito", "USP", "São Paulo", "SP", "folga", 30),
    linha("Medicina", "USP", "São Paulo", "SP", "dentro", 3),
  ], "oficial");
  eq("mesmo campus não repete entre grupos", [s.segura.length, s.no_limite.length], [1, 0]);
}
{
  const s = montarSugestoes([
    linha("Direito", "USP", "São Paulo", "SP", "folga", 30),
    linha("Direito", "  usp ", "São  Paulo", "SP", "folga", 31),
  ], "oficial");
  eq("campus com espaço e caixa diferentes é o mesmo", s.segura.length, 1);
}

/* ─── estado ─── */
{
  const linhas = [
    linha("Direito", "USP", "São Paulo", "SP", "folga", 30),
    linha("Direito", "UFRJ", "Rio", "RJ", "folga", 30),
  ];
  eq("filtro por estado deixa só o estado escolhido", montarSugestoes(linhas, "oficial", "RJ").segura.map((x) => x.linha.o.uf), ["RJ"]);
  eq("sem estado escolhido, todos entram", montarSugestoes(linhas, "oficial", null).segura.length, 2);
  eq("estados em ordem alfabética", ufsDasLinhas(linhas), ["RJ", "SP"]);
}

/* ─── modo ─── */
{
  // Oficial "sem nota" (sit null) não entra no modo oficial; a estimativa é usada só no modo estimativa.
  const semOficial = linha("Direito", "USP", "São Paulo", "SP", null, null, 700, 760);
  // A estimativa tem a própria faixa (folga), independente de existir nota oficial.
  (semOficial.estimada as unknown as { sit: { faixa: string } }).sit.faixa = "folga";
  const linhas = [semOficial];
  eq("sem nota oficial, o modo oficial não sugere nada", [montarSugestoes(linhas, "oficial").segura.length], [0]);
  const estim = montarSugestoes(linhas, "estimativa");
  eq("modo estimativa usa a média da estimativa menos o corte", estim.segura[0]?.margem, 60);
}
{
  eq("sem nenhuma linha: tudo vazio", montarSugestoes([], "oficial"), { segura: [], no_limite: [], vale_tentar: [] });
}

/* ─── a sugestão nunca decide sozinha ─── */
{
  const codigo = readFileSync(new URL("../src/lib/sugestao-curso.ts", import.meta.url), "utf8");
  eq("a regra não grava nada (sem supabase, storage ou rede)", /(localStorage|sessionStorage|supabase|fetch\(|indexedDB)/.test(codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), false);
  eq("a regra não recalcula a faixa (usa a que já vem da tela)", /situacao\(|situacaoDaFaixa\(/.test(codigo), false);
}

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
