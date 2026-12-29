"use client";

import { useEffect, useState } from "react";
import { X, Loader2, MapPin, ExternalLink } from "lucide-react";
import { supabase } from "@/app/lib/supabase";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { SeloDaFaixa, type FaixaOuDepende } from "./SeloDaFaixa";
import { TITULO_DA_FAIXA, type LinhaDoCurso } from "./comum";
import {
  mensagemDeFeedbackValida,
  podeMostrarAoAluno,
  rotuloDoStatus,
  type CampusNoMapa,
  type PerfilDoCampus,
} from "@/lib/campus-perfil";

/**
 * "Mais detalhes" do campus, aberto pelo botão no pino do mapa. Fica embaixo do mapa.
 *
 * - Os cursos desta cidade que o aluno pesquisou, com a situação de cada um na nota dele.
 * - O panorama do campus e da cidade, só quando a equipe já revisou (RLS de `campus_perfis`).
 * - Um campo para o aluno reportar erro. O relato vai para a equipe, nunca direto para a instituição.
 */

const ROTULO_DA_SITUACAO = (faixa: FaixaOuDepende | null): string =>
  faixa === null ? "Sem nota para calcular" : faixa === "depende" ? "Depende da escala" : TITULO_DA_FAIXA[faixa];

export function CampusDetalhes({
  campus,
  cursos,
  onFechar,
}: {
  campus: CampusNoMapa;
  /** Cursos deste campus na pesquisa atual, já com a situação do aluno. */
  cursos: LinhaDoCurso[];
  onFechar: () => void;
}) {
  const { toast } = useToast();
  const [perfil, setPerfil] = useState<PerfilDoCampus | null | "carregando">("carregando");
  const [relato, setRelato] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setPerfil("carregando");
    setEnviado(false);
    void (async () => {
      const { data, error } = await supabase
        .from("campus_perfis")
        .select("campus_chave, instituicao, sigla, uf, municipio, ibge, secoes, fontes, status")
        .eq("campus_chave", campus.chave)
        .maybeSingle();
      if (cancelado) return;
      // Erro de rede não é "sem perfil": mostra o estado de preparação, sem alarmar o aluno.
      setPerfil(error || !data ? null : (data as PerfilDoCampus));
    })();
    return () => { cancelado = true; };
  }, [campus.chave]);

  const enviarRelato = async () => {
    const valida = mensagemDeFeedbackValida(relato);
    if (!valida.ok) {
      toast({ title: "Confira o relato", description: valida.motivo, variant: "destructive" });
      return;
    }
    setEnviando(true);
    const { error } = await supabase.from("campus_feedback").insert({ campus_chave: campus.chave, mensagem: valida.texto });
    setEnviando(false);
    if (error) {
      toast({ title: "Não consegui enviar", description: "Tente de novo em instantes.", variant: "destructive" });
      return;
    }
    setRelato("");
    setEnviado(true);
    toast({ title: "Relato enviado", description: "A equipe recebe e revisa." });
  };

  const mostrar = perfil && perfil !== "carregando" && podeMostrarAoAluno(perfil) ? perfil : null;
  const nomeDoCampus = mostrar?.instituicao ?? campus.instituicao;

  return (
    <section
      id="mais-detalhes"
      aria-labelledby="titulo-campus"
      className="space-y-5 rounded-3xl border border-orange-200 bg-white p-4 shadow-2xl md:p-6"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-orange-600">
            <MapPin className="h-3.5 w-3.5" aria-hidden /> Mais detalhes do campus
          </p>
          <h3 id="titulo-campus" className="text-xl font-black italic leading-tight text-slate-900 md:text-2xl">{nomeDoCampus}</h3>
          <p className="text-sm text-slate-600">{campus.municipio} · {campus.uf}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={onFechar} aria-label="Fechar detalhes do campus" className="shrink-0 rounded-full">
          <X className="h-5 w-5" aria-hidden />
        </Button>
      </header>

      <div className="space-y-2">
        <h4 className="text-sm font-black uppercase tracking-widest text-slate-500">Os cursos que você pesquisou aqui</h4>
        {cursos.length === 0 ? (
          <p className="text-sm text-slate-600">Nenhum curso deste campus na pesquisa atual.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
            {cursos.map((l) => {
              const faixa = l.sit?.faixa ?? l.estimada?.sit.faixa ?? null;
              return (
                <li key={l.o.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span className="min-w-0 text-sm font-bold text-slate-900">{l.o.curso}</span>
                  {faixa ? (
                    <SeloDaFaixa faixa={faixa} titulo={ROTULO_DA_SITUACAO(faixa)} />
                  ) : (
                    <span className="text-xs text-slate-500">Sem nota para calcular</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-black uppercase tracking-widest text-slate-500">Sobre o campus e a cidade</h4>
        {perfil === "carregando" && (
          <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando…
          </p>
        )}
        {perfil !== "carregando" && !mostrar && (
          <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
            O panorama deste campus ainda está sendo preparado e revisado pela equipe. Enquanto isso, a lista acima mostra a sua situação em cada curso.
          </div>
        )}
        {mostrar && (
          <>
            <p className="inline-flex w-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">{rotuloDoStatus(mostrar.status)}</p>
            {typeof mostrar.ibge?.populacao === "number" && (
              <p className="text-sm text-slate-700">
                População de {campus.municipio}: <b>{mostrar.ibge.populacao.toLocaleString("pt-BR")}</b>
                {mostrar.ibge.ano ? ` (IBGE, ${mostrar.ibge.ano})` : " (IBGE)"}.
              </p>
            )}
            {mostrar.secoes.map((s) => (
              <div key={s.titulo} className="space-y-2">
                <h5 className="font-black italic text-slate-900">{s.titulo}</h5>
                {s.paragrafos.map((p, i) => (
                  <p key={i} className="text-sm leading-relaxed text-slate-700">{p.texto}</p>
                ))}
              </div>
            ))}
            {mostrar.fontes.length > 0 && (
              <div className="space-y-1 border-t border-slate-100 pt-3">
                <p className="text-xs font-black uppercase tracking-widest text-slate-500">Fontes</p>
                <ul className="space-y-1">
                  {mostrar.fontes.map((f) => (
                    <li key={f.id} className="text-xs">
                      <a href={f.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-sky-700 underline underline-offset-2">
                        {f.titulo} <ExternalLink className="h-3 w-3" aria-hidden />
                      </a>
                      <span className="text-slate-500"> · consultada em {f.consultada_em}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      <form
        className="space-y-2 border-t border-slate-100 pt-4"
        onSubmit={(e) => { e.preventDefault(); void enviarRelato(); }}
      >
        <label htmlFor="relato-campus" className="text-sm font-bold text-slate-900">Encontrou algum erro?</label>
        <p className="text-xs text-slate-500">Conte o que está errado. A equipe revisa antes de qualquer mudança.</p>
        <textarea
          id="relato-campus"
          value={relato}
          onChange={(e) => { setRelato(e.target.value); setEnviado(false); }}
          maxLength={600}
          rows={3}
          placeholder="Ex.: o endereço do campus mudou em 2026."
          className="w-full rounded-2xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-200"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500" aria-live="polite">
            {enviado ? "Relato enviado. Obrigado!" : `${relato.length}/600`}
          </span>
          <Button type="submit" disabled={enviando || relato.trim().length < 10} className="rounded-full bg-orange-500 font-bold hover:bg-orange-600">
            {enviando ? "Enviando…" : "Enviar relato"}
          </Button>
        </div>
      </form>
    </section>
  );
}
