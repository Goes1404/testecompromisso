import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/lib/AuthProvider";
import { useToast } from "@/hooks/use-toast";
import {
  ANOS_DE_ENEM, AREAS, EDICAO_ATUAL, ROTULO_DA_AREA, melhorEdicao, notaValida, palavrasDaBusca, situacao,
  type Area, type Notas, type NotasDoAno, type PontoAnual, type PontoDoCorte,
} from "@/lib/sisu";
import {
  LIMITE_DE_RESULTADOS, MeuSisuView, formularioVazio, minimosDe, pesosDe, type CorteAtual, type Oferta,
} from "@/components/sisu/MeuSisuView";

/**
 * Meu SISU: o aluno digita as notas do ENEM, acha o curso e vê onde a nota dele
 * cai em relação à nota de corte parcial do dia. Cursos e cortes entram por
 * planilha da secretaria (`/dashboard/admin/sisu`). A conta é estimativa — vale
 * a nota que o SISU mostrar — e o corte parcial muda até o fim da inscrição.
 * O desenho está em `components/sisu/MeuSisuView.tsx` (só props); aqui só busca e grava.
 */

const COLUNAS = "id, codigo, instituicao, sigla, uf, municipio, curso, grau, turno, peso_ling, peso_ch, peso_cn, peso_mat, peso_red, bonus_pct, min_ling, min_ch, min_cn, min_mat, min_red";

export default function MeuSisuPage() {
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

  /* ─── busca ─── */
  const [termo, setTermo] = useState("");
  const [uf, setUf] = useState("");
  const [ofertas, setOfertas] = useState<Oferta[]>([]);
  const [cortes, setCortes] = useState<CorteAtual[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [buscou, setBuscou] = useState(false);
  const [semCursos, setSemCursos] = useState(false);
  const [modalidade, setModalidade] = useState("AC");
  const [ordem, setOrdem] = useState<"nome" | "chance">("nome");
  const pedido = useRef(0);

  useEffect(() => {
    supabase.from("sisu_ofertas").select("id", { count: "exact", head: true }).eq("edicao", EDICAO_ATUAL).then(({ count, error }) => {
      if (!error && count === 0) setSemCursos(true);
    });
  }, []);

  const buscar = useCallback(async (t: string, estado: string) => {
    const palavras = palavrasDaBusca(t);
    if (!palavras.length && !estado) { setOfertas([]); setCortes([]); setBuscou(false); return; }
    const meu = ++pedido.current;
    setBuscando(true);
    // As palavras já saem só com letras e números: nada de `%`, vírgula ou parêntese entra no filtro.
    let q = supabase.from("sisu_ofertas").select(COLUNAS).eq("edicao", EDICAO_ATUAL);
    for (const p of palavras) q = q.ilike("busca", `%${p}%`);
    if (estado) q = q.eq("uf", estado);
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
    const id = setTimeout(() => { void buscar(termo, uf); }, 350);
    return () => clearTimeout(id);
  }, [termo, uf, buscar]);

  const modalidades = useMemo(() => {
    const todas = new Set<string>(["AC", ...cortes.map((c) => c.modalidade)]);
    return [...todas].sort((a, b) => (a === "AC" ? -1 : b === "AC" ? 1 : a.localeCompare(b)));
  }, [cortes]);

  const linhas = useMemo(() => {
    const cortePor = new Map(cortes.filter((c) => c.modalidade === modalidade).map((c) => [c.oferta_id, c]));
    const lista = ofertas.map((o) => {
      const melhor = melhorEdicao(salvas, pesosDe(o), +o.bonus_pct, minimosDe(o));
      const corte = cortePor.get(o.id) ?? null;
      const sit = melhor ? situacao(melhor.nota, corte?.nota_corte ?? null) : null;
      return { o, melhor, corte, sit };
    });
    if (ordem === "chance") {
      lista.sort((a, b) => (b.sit?.diferenca ?? -Infinity) - (a.sit?.diferenca ?? -Infinity));
    }
    return lista;
  }, [ofertas, cortes, modalidade, salvas, ordem]);

  /* ─── histórico do corte (carrega ao abrir) ─── */
  const [aberto, setAberto] = useState<string | null>(null);
  const [historico, setHistorico] = useState<Record<string, PontoDoCorte[]>>({});
  const [anuais, setAnuais] = useState<Record<string, PontoAnual[]>>({});
  const abrirHistorico = async (ofertaId: string) => {
    if (aberto === ofertaId) { setAberto(null); return; }
    setAberto(ofertaId);
    const chave = `${ofertaId}|${modalidade}`;
    if (historico[chave]) return;
    const { data } = await supabase.from("sisu_cortes").select("data, nota_corte").eq("oferta_id", ofertaId).eq("modalidade", modalidade).order("data", { ascending: true }).limit(60);
    setHistorico((h) => ({ ...h, [chave]: (data ?? []).map((r) => ({ data: r.data as string, nota: +r.nota_corte })) }));
    // Corte final de cada edição (tabela opcional: sem ela — migration não aplicada — a tendência só não aparece).
    const anos = await supabase.from("sisu_cortes_anuais").select("ano, nota_corte").eq("oferta_id", ofertaId).eq("modalidade", modalidade).order("ano", { ascending: true }).limit(20);
    if (!anos.error) setAnuais((a) => ({ ...a, [chave]: (anos.data ?? []).map((r) => ({ ano: r.ano as number, nota: +r.nota_corte })) }));
  };

  const temNotas = salvas.length > 0;

  return (
    <MeuSisuView
      anoAberto={anoAberto} setAnoAberto={setAnoAberto} formAtual={formAtual} mudarNota={mudarNota}
      salvas={salvas} salvando={salvando} salvar={salvar} limpar={limpar}
      termo={termo} setTermo={setTermo} uf={uf} setUf={setUf}
      modalidade={modalidade} setModalidade={setModalidade} modalidades={modalidades}
      ordem={ordem} setOrdem={setOrdem} temNotas={temNotas} semCursos={semCursos}
      buscando={buscando} buscou={buscou} linhas={linhas} totalDeOfertas={ofertas.length}
      aberto={aberto} abrirHistorico={abrirHistorico} historico={historico} anuais={anuais}
    />
  );
}
