"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/app/lib/supabase";
import { EDICAO_ATUAL, melhorEdicao, palavrasDaBusca, situacao, type Faixa, type NotasDoAno } from "@/lib/sisu";
import { COLUNAS_DA_OFERTA, TITULO_DA_FAIXA, fmt, minimosDe, pesosDe, type CorteAtual, type LinhaDoCurso, type Oferta } from "./comum";
import { SeloDaFaixa } from "./SeloDaFaixa";

/** Quantos cursos aparecem por profissão (os que mais interessam ao aluno primeiro). */
const CURSOS_POR_PROFISSAO = 3;
/** Teto de cursos lidos por termo: o suficiente para achar os de melhor faixa sem puxar a base inteira. */
const LIMITE_DE_LEITURA = 60;
/** Ordem de exibição: quem passa vem antes de quem não passa. */
const ORDEM: Faixa[] = ["folga", "dentro", "quase", "longe", "sem_corte"];
const PASSA: Faixa[] = ["folga", "dentro"];

/**
 * Cursos do SISU que casam com o termo de uma profissão, com a situação do aluno em cada um.
 * A nota vem da página do teste (`notas`); o cálculo é o mesmo da tela do Meu SISU. Só lê: nada é gravado.
 */
export function CursosDaSugestao({ curso, notas, falhouNotas }: {
  /** Termo de busca do curso (ex.: "engenharia civil"). */
  curso: string;
  /** Notas do ENEM do aluno. `null` = ainda carregando. */
  notas: NotasDoAno[] | null;
  falhouNotas: boolean;
}) {
  const [linhas, setLinhas] = useState<LinhaDoCurso[] | null>(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const palavras = palavrasDaBusca(curso);
      if (!palavras.length) { setLinhas([]); return; }
      let q = supabase.from("sisu_ofertas").select(COLUNAS_DA_OFERTA).eq("edicao", EDICAO_ATUAL);
      for (const p of palavras) q = q.ilike("busca", `%${p}%`);
      const r = await q.order("curso").order("instituicao").limit(LIMITE_DE_LEITURA);
      if (!vivo) return;
      if (r.error) { setFalhou(true); return; }
      const ofertas = (r.data ?? []) as unknown as Oferta[];
      let cortes: CorteAtual[] = [];
      if (ofertas.length) {
        const c = await supabase.from("sisu_cortes_atuais").select("oferta_id, modalidade, data, nota_corte, vagas")
          .in("oferta_id", ofertas.map((o) => o.id)).eq("modalidade", "AC");
        if (!vivo) return;
        if (c.error) { setFalhou(true); return; }
        cortes = (c.data ?? []) as CorteAtual[];
      }
      const cortePor = new Map(cortes.map((c) => [c.oferta_id, c]));
      setLinhas(ofertas.map((o) => {
        const corte = cortePor.get(o.id) ?? null;
        const melhor = notas && notas.length ? melhorEdicao(notas, pesosDe(o), +o.bonus_pct, minimosDe(o)) : null;
        const sit = melhor ? situacao(melhor.nota, corte?.nota_corte ?? null) : null;
        return { o, melhor, corte, sit, estimada: null };
      }));
    })();
    return () => { vivo = false; };
  }, [curso]);

  if (falhou || falhouNotas) return <p className="text-xs text-slate-500">Não consegui buscar os cursos agora. Tente de novo mais tarde.</p>;
  if (linhas === null || notas === null) return <p className="text-xs text-slate-500" aria-live="polite">Buscando cursos…</p>;
  if (!linhas.length) return <p className="text-xs text-slate-500">Nenhum curso com esse nome no SISU {EDICAO_ATUAL} ainda.</p>;

  const ordenadas = [...linhas].sort((a, b) => rankDaFaixa(a) - rankDaFaixa(b));
  const passa = linhas.filter((l) => l.sit && PASSA.includes(l.sit.faixa)).length;
  const temNota = notas.length > 0;
  const buscaNoMeuSisu = `/dashboard/student/sisu?busca=${encodeURIComponent(curso)}`;

  return (
    <div className="space-y-2">
      <p className="text-xs font-bold text-slate-700">
        {temNota
          ? `Você passa em ${passa} de ${linhas.length} ${linhas.length === 1 ? "curso" : "cursos"} com esse nome.`
          : "Salve suas notas do ENEM no Meu SISU para ver em quais você passa."}
      </p>
      <ul className="space-y-2" aria-label={`Cursos de ${curso}`}>
        {ordenadas.slice(0, CURSOS_POR_PROFISSAO).map((l) => (
          <li key={l.o.id} className="rounded-2xl bg-slate-50 p-3 space-y-1.5">
            <p className="text-sm font-black text-slate-900 leading-snug">{l.o.curso}</p>
            <p className="text-xs text-slate-600">{l.o.sigla ?? l.o.instituicao} · {l.o.municipio ?? ""}{l.o.uf ? `/${l.o.uf}` : ""}</p>
            {l.sit && <SeloDaFaixa faixa={l.sit.faixa} titulo={TITULO_DA_FAIXA[l.sit.faixa]} />}
            {l.melhor && l.corte && (
              <p className="text-xs text-slate-600">Sua nota {fmt(l.melhor.nota)} · corte {fmt(l.corte.nota_corte)}</p>
            )}
          </li>
        ))}
      </ul>
      <Link href={buscaNoMeuSisu} className="inline-block text-xs font-bold text-orange-700 underline">
        Ver todos os cursos de {curso} no Meu SISU
      </Link>
    </div>
  );
}

function rankDaFaixa(l: LinhaDoCurso): number {
  return l.sit ? ORDEM.indexOf(l.sit.faixa) : ORDEM.length;
}
