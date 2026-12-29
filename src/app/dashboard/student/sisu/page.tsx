"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/lib/AuthProvider";
import { useToast } from "@/hooks/use-toast";
import {
  ANOS_DE_ENEM, AREAS, EDICAO_ATUAL, ROTULO_DA_AREA, hojeEmBrasilia, melhorEdicao, notaValida, palavrasDaBusca, situacao, casaComABusca, casaComASituacao, sugestoesDeCurso, ufsDaRegiao, type FiltroDeSituacao,
  type Area, type Notas, type NotasDoAno, type PontoAnual, type PontoDoCorte,
} from "@/lib/sisu";
import {
  CAMPOS_DO_MODO, estimarNotas, estimativaParaCurso, formDeAcertos, infoDeAcertosDoForm, linhaDeAcertos,
  type LinhaDeAcertos, type ModoDeAcertos, type TabelaDeAcertos,
} from "@/lib/sisu-estimativa";
import {
  LIMITE_DE_RESULTADOS, MeuSisuView, formularioVazio, minimosDe, pesosDe, type CorteAtual, type LinhaDoCurso, type Oferta,
} from "@/components/sisu/MeuSisuView";
import { useCoordenadasDosMunicipios } from "@/components/sisu/useCoordenadasDosMunicipios";
import { COLUNAS_DA_OFERTA } from "@/components/sisu/comum";
import { carregarTudo } from "@/lib/carregar-tudo";

/**
 * Meu SISU: o aluno digita as notas do ENEM, acha o curso e vê onde a nota dele
 * cai em relação à nota de corte parcial do dia. Cursos e cortes entram por
 * planilha da secretaria (`/dashboard/admin/sisu`). A conta é estimativa — vale
 * a nota que o SISU mostrar — e o corte parcial muda até o fim da inscrição.
 * O desenho está em `components/sisu/MeuSisuView.tsx` (só props); aqui só busca e grava.
 */


export default function MeuSisuPage() {
  const coordenadas = useCoordenadasDosMunicipios();
  const { user } = useAuth();
  const { toast } = useToast();

  /* ─── notas do ENEM ─── */
  const [anoAberto, setAnoAberto] = useState<number>(ANOS_DE_ENEM[0]);
  const [forms, setForms] = useState<Record<number, Record<Area, string>>>({});
  const [salvas, setSalvas] = useState<NotasDoAno[]>([]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!user) return;
    let vivo = true;
    supabase.from("sisu_notas_enem").select("ano, ling, ch, cn, mat, red").eq("user_id", user.id).in("ano", [...ANOS_DE_ENEM]).then(({ data, error }) => {
      if (!vivo || error || !data) return;
      const edicoes: NotasDoAno[] = data.map((r) => ({ ano: r.ano, notas: { ling: +r.ling, ch: +r.ch, cn: +r.cn, mat: +r.mat, red: +r.red } }));
      setSalvas(edicoes);
      setForms(Object.fromEntries(edicoes.map((e) => [e.ano, Object.fromEntries(AREAS.map((a) => [a, String(e.notas[a]).replace(".", ",")])) as Record<Area, string>])));
    });
    return () => { vivo = false; };
  }, [user]);

  const formAtual = forms[anoAberto] ?? formularioVazio();
  const mudarNota = (a: Area, v: string) => setForms((f) => ({ ...f, [anoAberto]: { ...(f[anoAberto] ?? formularioVazio()), [a]: v } }));

  const salvar = async () => {
    if (!user) return;
    const lidas = AREAS.map((a) => [a, notaValida(formAtual[a])] as const);
    const ruim = lidas.find(([, v]) => v === null);
    if (ruim) {
      toast({ title: `Confira a nota de ${ROTULO_DA_AREA[ruim[0]]}`, description: "Use um número de 0 a 1000. Pode usar vírgula.", variant: "destructive" });
      return;
    }
    const notas = Object.fromEntries(lidas) as Notas;
    setSalvando(true);
    const { error } = await supabase.from("sisu_notas_enem").upsert({ user_id: user.id, ano: anoAberto, ...notas, atualizado_em: new Date().toISOString() }, { onConflict: "user_id,ano" });
    setSalvando(false);
    if (error) { toast({ title: "Não consegui salvar", description: "Tente de novo em instantes.", variant: "destructive" }); return; }
    setSalvas((s) => [...s.filter((e) => e.ano !== anoAberto), { ano: anoAberto, notas }]);
    toast({ title: `Notas do ENEM ${anoAberto} salvas` });
  };

  const limpar = async () => {
    if (!user) return;
    const { error } = await supabase.from("sisu_notas_enem").delete().eq("user_id", user.id).eq("ano", anoAberto);
    if (error) { toast({ title: "Não consegui apagar", variant: "destructive" }); return; }
    setSalvas((s) => s.filter((e) => e.ano !== anoAberto));
    setForms((f) => ({ ...f, [anoAberto]: formularioVazio() }));
  };

  /* ─── acertos → faixa de nota (enquanto a nota oficial não sai) ─── */
  const anoDosAcertos = ANOS_DE_ENEM[0];
  const [modoDeAcertos, setModoDeAcertos] = useState<ModoDeAcertos>("area");
  const [camposDeAcertos, setCamposDeAcertos] = useState<Record<string, string>>({});
  const [redacaoEsperada, setRedacaoEsperada] = useState("");
  const [acertosSalvos, setAcertosSalvos] = useState<{ modo: ModoDeAcertos; campos: Record<string, string>; redacao: number } | null>(null);
  const [salvandoAcertos, setSalvandoAcertos] = useState(false);
  const [tabela, setTabela] = useState<TabelaDeAcertos | null>(null);
  const [tabelaStatus, setTabelaStatus] = useState<"carregando" | "pronta" | "indisponivel">("carregando");

  useEffect(() => {
    let vivo = true;
    fetch("/enem-estimativa.json", { cache: "force-cache" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("status"))))
      .then((t: TabelaDeAcertos) => { if (vivo) { setTabela(t); setTabelaStatus("pronta"); } })
      .catch(() => { if (vivo) setTabelaStatus("indisponivel"); });
    return () => { vivo = false; };
  }, []);

  useEffect(() => {
    if (!user) return;
    let vivo = true;
    supabase.from("sisu_acertos_enem").select("nivel, ac_ling, ac_ch, ac_cn, ac_mat, ac_dia1, ac_dia2, ac_total, redacao").eq("user_id", user.id).eq("ano", anoDosAcertos).maybeSingle().then(({ data, error }) => {
      if (!vivo || error || !data) return;
      const { modo, campos } = formDeAcertos(data as LinhaDeAcertos);
      setModoDeAcertos(modo); setCamposDeAcertos(campos); setRedacaoEsperada(String(data.redacao).replace(".", ","));
      setAcertosSalvos({ modo, campos, redacao: +data.redacao });
    });
    return () => { vivo = false; };
  }, [user, anoDosAcertos]);

  const algoDigitado = CAMPOS_DO_MODO[modoDeAcertos].some((c) => (camposDeAcertos[c.chave] ?? "").trim() !== "") || redacaoEsperada.trim() !== "";
  const leitura = useMemo(() => infoDeAcertosDoForm(modoDeAcertos, camposDeAcertos), [modoDeAcertos, camposDeAcertos]);
  const redacaoLida = notaValida(redacaoEsperada);
  const erroDeAcertos = !algoDigitado ? null : "erro" in leitura ? leitura.erro : redacaoLida === null ? "Redação: digite uma nota de 0 a 1000 (pode usar vírgula)." : null;

  const salvarAcertos = async () => {
    if (!user) return;
    if (!("info" in leitura) || redacaoLida === null) {
      toast({ title: "Confira os acertos", description: ("erro" in leitura ? leitura.erro : "Redação: digite uma nota de 0 a 1000."), variant: "destructive" });
      return;
    }
    setSalvandoAcertos(true);
    const { error } = await supabase.from("sisu_acertos_enem").upsert(
      { user_id: user.id, ano: anoDosAcertos, ...linhaDeAcertos(leitura.info), redacao: redacaoLida, atualizado_em: new Date().toISOString() },
      { onConflict: "user_id,ano" },
    );
    setSalvandoAcertos(false);
    if (error) { toast({ title: "Não consegui salvar", description: "Tente de novo em instantes.", variant: "destructive" }); return; }
    setAcertosSalvos({ modo: modoDeAcertos, campos: { ...camposDeAcertos }, redacao: redacaoLida });
    toast({ title: "Faixa de nota atualizada", description: "É uma estimativa: veja a faixa em cada curso." });
  };

  const limparAcertos = async () => {
    if (!user) return;
    const { error } = await supabase.from("sisu_acertos_enem").delete().eq("user_id", user.id).eq("ano", anoDosAcertos);
    if (error) { toast({ title: "Não consegui apagar", variant: "destructive" }); return; }
    setAcertosSalvos(null); setCamposDeAcertos({}); setRedacaoEsperada("");
  };

  /** A estimativa que vale nos cursos: a que está salva, e só enquanto não há nota oficial desta edição. */
  const temNotaOficial = salvas.some((e) => e.ano === anoDosAcertos);
  const estimativa = useMemo(() => {
    if (!tabela || !acertosSalvos || temNotaOficial) return null;
    const l = infoDeAcertosDoForm(acertosSalvos.modo, acertosSalvos.campos);
    if (!("info" in l)) return null;
    const est = estimarNotas(l.info, tabela);
    return est ? { est, redacao: acertosSalvos.redacao } : null;
  }, [tabela, acertosSalvos, temNotaOficial]);

  /* ─── busca ─── */
  const [termo, setTermoBruto] = useState("");
  const [uf, setUfBruto] = useState("");
  const [regiao, setRegiaoBruta] = useState("");
  /** Curso escolhido na lista de sugestões: filtra pelo nome exato, não pelas palavras digitadas. */
  const [cursoExato, setCursoExato] = useState<string | null>(null);
  // Digitar ou trocar o estado tira o curso escolhido; trocar a região tira o estado se ele não está nela.
  const setTermo = useCallback((v: string) => { setTermoBruto(v); setCursoExato(null); }, []);
  const setUf = useCallback((v: string) => setUfBruto(v), []);
  const setRegiao = useCallback((r: string) => {
    setRegiaoBruta(r);
    setUfBruto((atual) => (atual && r && !ufsDaRegiao(r).includes(atual) ? "" : atual));
  }, []);
  const [ofertas, setOfertas] = useState<Oferta[]>([]);
  const [cortes, setCortes] = useState<CorteAtual[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [buscou, setBuscou] = useState(false);
  const [semCursos, setSemCursos] = useState(false);
  const [modalidade, setModalidade] = useState("AC");
  const [ordem, setOrdem] = useState<"nome" | "chance">("nome");
  /** Só os cursos que o aluno passa, os que não passa ou os sem corte ainda. */
  const [filtroSituacao, setFiltroSituacao] = useState<FiltroDeSituacao>("todas");
  const pedido = useRef(0);

  // `?busca=` vem do teste de interesses: preenche o campo uma vez (o valor só é usado em `palavrasDaBusca`).
  useEffect(() => {
    const b = new URLSearchParams(window.location.search).get("busca");
    if (b) setTermo(b.slice(0, 60));
  }, []);

  useEffect(() => {
    supabase.from("sisu_ofertas").select("id", { count: "exact", head: true }).eq("edicao", EDICAO_ATUAL).then(({ count, error }) => {
      if (!error && count === 0) setSemCursos(true);
    });
  }, []);

  const buscar = useCallback(async (t: string, estado: string, reg: string, exato: string | null) => {
    const palavras = exato ? [] : palavrasDaBusca(t);
    if (!palavras.length && !estado && !reg && !exato) { setOfertas([]); setCortes([]); setBuscou(false); return; }
    const meu = ++pedido.current;
    setBuscando(true);
    // As palavras já saem só com letras e números: nada de `%`, vírgula ou parêntese entra no filtro.
    let q = supabase.from("sisu_ofertas").select(COLUNAS_DA_OFERTA).eq("edicao", EDICAO_ATUAL);
    if (exato) q = q.eq("curso", exato);
    for (const p of palavras) q = q.ilike("busca", `%${p}%`);
    if (estado) q = q.eq("uf", estado);
    else if (reg) q = q.in("uf", ufsDaRegiao(reg));
    const { data, error } = await q.order("curso").order("instituicao").limit(LIMITE_DE_RESULTADOS);
    if (meu !== pedido.current) return;
    if (error) { setBuscando(false); toast({ title: "A busca falhou", description: "Tente de novo em instantes.", variant: "destructive" }); return; }
    const achadas = (data ?? []) as Oferta[];
    let achados: CorteAtual[] = [];
    if (achadas.length) {
      const r = await supabase.from("sisu_cortes_atuais").select("oferta_id, modalidade, data, nota_corte, vagas").in("oferta_id", achadas.map((o) => o.id));
      if (meu !== pedido.current) return;
      achados = ((r.data ?? []) as CorteAtual[]).map((c) => ({ ...c, nota_corte: +c.nota_corte }));
    }
    setOfertas(achadas);
    setCortes(achados);
    setBuscou(true);
    setBuscando(false);
  }, [toast]);

  useEffect(() => {
    const id = setTimeout(() => { void buscar(termo, uf, regiao, cursoExato); }, 350);
    return () => clearTimeout(id);
  }, [termo, uf, regiao, cursoExato, buscar]);

  const modalidades = useMemo(() => {
    const todas = new Set<string>(["AC", ...cortes.map((c) => c.modalidade)]);
    return [...todas].sort((a, b) => (a === "AC" ? -1 : b === "AC" ? 1 : a.localeCompare(b)));
  }, [cortes]);

  const montarLinha = useCallback((o: Oferta, corte: CorteAtual | null): LinhaDoCurso => {
    const melhor = melhorEdicao(salvas, pesosDe(o), +o.bonus_pct, minimosDe(o));
    const sit = melhor ? situacao(melhor.nota, corte?.nota_corte ?? null) : null;
    const estimada = estimativa
      ? estimativaParaCurso(estimativa.est, pesosDe(o), minimosDe(o), +o.bonus_pct, estimativa.redacao, corte?.nota_corte ?? null)
      : null;
    return { o, melhor, corte, sit, estimada };
  }, [salvas, estimativa]);

  const linhas = useMemo(() => {
    const cortePor = new Map(cortes.filter((c) => c.modalidade === modalidade).map((c) => [c.oferta_id, c]));
    const lista = ofertas.map((o) => montarLinha(o, cortePor.get(o.id) ?? null));
    const filtrada = filtroSituacao === "todas" ? lista : lista.filter((l) => casaComASituacao(l.sit?.faixa, filtroSituacao));
    if (ordem === "chance") {
      // Folga sobre o corte: a nota oficial quando há, senão o caso mais provável da estimativa.
      const folga = (l: (typeof lista)[number]) =>
        l.sit?.diferenca ?? (l.estimada && l.corte ? l.estimada.faixa.medio - l.corte.nota_corte : -Infinity);
      filtrada.sort((a, b) => folga(b) - folga(a));
    }
    return filtrada;
  }, [ofertas, cortes, modalidade, ordem, filtroSituacao, montarLinha]);

  /* ─── histórico do corte (carrega ao abrir) ─── */
  const [aberto, setAberto] = useState<string | null>(null);
  const [historico, setHistorico] = useState<Record<string, PontoDoCorte[]>>({});
  const [anuais, setAnuais] = useState<Record<string, PontoAnual[]>>({});
  /** Corte dia a dia (2026) e corte final de cada edição do curso, na modalidade escolhida. Carrega uma vez. */
  const carregarSerie = async (ofertaId: string) => {
    const chave = `${ofertaId}|${modalidade}`;
    if (historico[chave]) return;
    const { data } = await supabase.from("sisu_cortes").select("data, nota_corte").eq("oferta_id", ofertaId).eq("modalidade", modalidade).order("data", { ascending: true }).limit(60);
    setHistorico((h) => ({ ...h, [chave]: (data ?? []).map((r) => ({ data: r.data as string, nota: +r.nota_corte })) }));
    // Corte final de cada edição (tabela opcional: sem ela — migration não aplicada — a tendência só não aparece).
    const anos = await supabase.from("sisu_cortes_anuais").select("ano, nota_corte").eq("oferta_id", ofertaId).eq("modalidade", modalidade).order("ano", { ascending: true }).limit(20);
    if (!anos.error) setAnuais((a) => ({ ...a, [chave]: (anos.data ?? []).map((r) => ({ ano: r.ano as number, nota: +r.nota_corte })) }));
  };
  const abrirHistorico = async (ofertaId: string) => {
    if (aberto === ofertaId) { setAberto(null); return; }
    setAberto(ofertaId);
    await carregarSerie(ofertaId);
  };

  /* ─── comparador de dois cursos ─── */
  // Guarda o curso e os cortes dele no momento da escolha: uma busca nova não pode esvaziar a comparação.
  const [escolhidas, setEscolhidas] = useState<{ o: Oferta; cortes: CorteAtual[] }[]>([]);
  const alternarComparacao = (ofertaId: string) => {
    const ja = escolhidas.some((e) => e.o.id === ofertaId);
    if (ja) { setEscolhidas((l) => l.filter((e) => e.o.id !== ofertaId)); return; }
    const o = ofertas.find((x) => x.id === ofertaId);
    if (!o || escolhidas.length >= 2) return;
    setEscolhidas((l) => [...l, { o, cortes: cortes.filter((c) => c.oferta_id === ofertaId) }]);
    void carregarSerie(ofertaId);
    if (escolhidas.length === 1) setTimeout(() => document.getElementById("comparar")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  };

  const linhasComparadas = useMemo(
    () => escolhidas.map((e) => montarLinha(e.o, e.cortes.find((c) => c.modalidade === modalidade) ?? null)),
    [escolhidas, modalidade, montarLinha],
  );

  /* Todas as universidades (mapa e "onde posso entrar"). A busca traz no máximo LIMITE_DE_RESULTADOS. */
  const [todas, setTodas] = useState<Oferta[]>([]);
  const [cortesTodos, setCortesTodos] = useState<CorteAtual[]>([]);
  useEffect(() => {
    let cancelado = false;
    void (async () => {
      const { data } = await carregarTudo<Oferta>((de, ate) =>
        supabase.from("sisu_ofertas").select(COLUNAS_DA_OFERTA).eq("edicao", EDICAO_ATUAL).order("id").range(de, ate));
      if (!cancelado) setTodas(data);
    })();
    return () => { cancelado = true; };
  }, []);
  useEffect(() => {
    let cancelado = false;
    void (async () => {
      const { data } = await carregarTudo<CorteAtual>((de, ate) =>
        supabase.from("sisu_cortes_atuais").select("oferta_id, modalidade, data, nota_corte, vagas")
          .eq("modalidade", modalidade).order("oferta_id").range(de, ate));
      if (!cancelado) setCortesTodos(data.map((c) => ({ ...c, nota_corte: +c.nota_corte })));
    })();
    return () => { cancelado = true; };
  }, [modalidade]);
  const universidades = useMemo(() => {
    const cortePor = new Map(cortesTodos.map((c) => [c.oferta_id, c]));
    return todas.map((o) => montarLinha(o, cortePor.get(o.id) ?? null));
  }, [todas, cortesTodos, montarLinha]);

  // Sugestões de nome de curso enquanto o aluno digita (sem precisar acertar a grafia).
  const nomesDeCurso = useMemo(() => [...new Set(todas.map((o) => o.curso))], [todas]);
  const sugestoesCurso = useMemo(() => (cursoExato ? [] : sugestoesDeCurso(nomesDeCurso, termo)), [nomesDeCurso, termo, cursoExato]);
  const escolherCurso = useCallback((nome: string) => { setCursoExato(nome); setTermoBruto(nome); }, []);
  const limparCurso = useCallback(() => { setCursoExato(null); setTermoBruto(""); }, []);

  // O mapa acompanha a pesquisa: só as universidades do curso/região/estado escolhidos.
  // Sem pesquisa, mostra todas. A cor de cada cidade vem da nota do aluno (ver `alfinetesDasLinhas`).
  const pesquisaAtiva = !!(cursoExato || palavrasDaBusca(termo).length || uf || regiao || filtroSituacao !== "todas");
  const noMapa = useMemo(() => {
    if (!pesquisaAtiva) return universidades;
    return universidades.filter((l) =>
      (cursoExato ? l.o.curso === cursoExato : casaComABusca(l.o.busca, termo)) &&
      (!uf || l.o.uf === uf) &&
      (!regiao || ufsDaRegiao(regiao).includes(l.o.uf ?? "")) &&
      casaComASituacao(l.sit?.faixa, filtroSituacao),
    );
  }, [universidades, pesquisaAtiva, cursoExato, termo, uf, regiao, filtroSituacao]);

  const temNotas = salvas.length > 0 || estimativa !== null;
  const hoje = hojeEmBrasilia();

  return (
    <MeuSisuView
      anoAberto={anoAberto} setAnoAberto={setAnoAberto} formAtual={formAtual} mudarNota={mudarNota}
      salvas={salvas} salvando={salvando} salvar={salvar} limpar={limpar}
      termo={termo} setTermo={setTermo} uf={uf} setUf={setUf}
      modalidade={modalidade} setModalidade={setModalidade} modalidades={modalidades}
      ordem={ordem} setOrdem={setOrdem} situacao={filtroSituacao} setSituacao={setFiltroSituacao} temNotas={temNotas} semCursos={semCursos}
      buscando={buscando} buscou={buscou} linhas={linhas} noMapa={noMapa} pesquisaAtiva={pesquisaAtiva} totalDeOfertas={ofertas.length}
      regiao={regiao} setRegiao={setRegiao} sugestoesCurso={sugestoesCurso} escolherCurso={escolherCurso} cursoExato={cursoExato} limparCurso={limparCurso}
      aberto={aberto} abrirHistorico={abrirHistorico} historico={historico} anuais={anuais}
      hoje={hoje} hrefInteresses="/dashboard/student/sisu/interesses" coordenadas={coordenadas}
      comparar={{
        ids: escolhidas.map((e) => e.o.id), alternar: alternarComparacao, linhas: linhasComparadas,
        remover: (id) => setEscolhidas((l) => l.filter((e) => e.o.id !== id)), limpar: () => setEscolhidas([]),
      }}
      acertos={{
        ano: anoDosAcertos, modo: modoDeAcertos, setModo: setModoDeAcertos,
        campos: camposDeAcertos, mudarCampo: (chave, v) => setCamposDeAcertos((c) => ({ ...c, [chave]: v })),
        redacao: redacaoEsperada, setRedacao: setRedacaoEsperada, erro: erroDeAcertos,
        salvar: salvarAcertos, limpar: limparAcertos, salvando: salvandoAcertos, salvo: acertosSalvos !== null,
        tabela: tabelaStatus, temNotaOficial, semDados: acertosSalvos !== null && tabela !== null && !temNotaOficial && estimativa === null,
      }}
    />
  );
}
