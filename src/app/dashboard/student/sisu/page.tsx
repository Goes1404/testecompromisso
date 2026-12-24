"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, GraduationCap, Info, Loader2, Save, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/lib/AuthProvider";
import { useToast } from "@/hooks/use-toast";
import {
  ANOS_DE_ENEM, AREAS, EDICAO_ATUAL, ROTULO_DA_AREA, melhorEdicao, notaValida, palavrasDaBusca, rotuloDaData,
  rotuloDaModalidade, situacao, variacaoDoCorte, type Area, type Faixa, type Minimos, type Notas, type NotasDoAno,
  type Pesos, type PontoDoCorte,
} from "@/lib/sisu";

/**
 * Meu SISU: o aluno digita as notas do ENEM, acha o curso e vê onde a nota dele
 * cai em relação à nota de corte parcial do dia. Cursos e cortes entram por
 * planilha da secretaria (`/dashboard/admin/sisu`). A conta é estimativa — vale
 * a nota que o SISU mostrar — e o corte parcial muda até o fim da inscrição.
 */

interface Oferta {
  id: string; codigo: string; instituicao: string; sigla: string | null; uf: string | null; municipio: string | null;
  curso: string; grau: string | null; turno: string | null;
  peso_ling: number; peso_ch: number; peso_cn: number; peso_mat: number; peso_red: number; bonus_pct: number;
  min_ling: number | null; min_ch: number | null; min_cn: number | null; min_mat: number | null; min_red: number | null;
}
interface CorteAtual { oferta_id: string; modalidade: string; data: string; nota_corte: number; vagas: number | null }

const COLUNAS = "id, codigo, instituicao, sigla, uf, municipio, curso, grau, turno, peso_ling, peso_ch, peso_cn, peso_mat, peso_red, bonus_pct, min_ling, min_ch, min_cn, min_mat, min_red";
const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
const LIMITE_DE_RESULTADOS = 30;

const fmt = (n: number) => n.toFixed(2).replace(".", ",");
const pesosDe = (o: Oferta): Pesos => ({ ling: +o.peso_ling, ch: +o.peso_ch, cn: +o.peso_cn, mat: +o.peso_mat, red: +o.peso_red });
const minimosDe = (o: Oferta): Minimos => ({
  ling: o.min_ling === null ? null : +o.min_ling, ch: o.min_ch === null ? null : +o.min_ch, cn: o.min_cn === null ? null : +o.min_cn,
  mat: o.min_mat === null ? null : +o.min_mat, red: o.min_red === null ? null : +o.min_red,
});
const formularioVazio = (): Record<Area, string> => ({ ling: "", ch: "", cn: "", mat: "", red: "" });

const COR_DA_FAIXA: Record<Faixa, string> = {
  folga: "bg-emerald-100 text-emerald-800",
  dentro: "bg-lime-100 text-lime-800",
  quase: "bg-amber-100 text-amber-800",
  longe: "bg-red-100 text-red-800",
  sem_corte: "bg-slate-100 text-slate-600",
};
const TITULO_DA_FAIXA: Record<Faixa, string> = {
  folga: "Com folga", dentro: "Dentro, mas apertado", quase: "Quase lá", longe: "Longe do corte", sem_corte: "Sem corte ainda",
};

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
  const abrirHistorico = async (ofertaId: string) => {
    if (aberto === ofertaId) { setAberto(null); return; }
    setAberto(ofertaId);
    const chave = `${ofertaId}|${modalidade}`;
    if (historico[chave]) return;
    const { data } = await supabase.from("sisu_cortes").select("data, nota_corte").eq("oferta_id", ofertaId).eq("modalidade", modalidade).order("data", { ascending: true }).limit(60);
    setHistorico((h) => ({ ...h, [chave]: (data ?? []).map((r) => ({ data: r.data as string, nota: +r.nota_corte })) }));
  };

  const temNotas = salvas.length > 0;

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 md:py-10 space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl md:text-4xl font-black italic text-slate-900 flex items-center gap-3">
          <GraduationCap className="h-8 w-8 text-orange-500 shrink-0" /> Meu SISU {EDICAO_ATUAL}
        </h1>
        <p className="text-sm text-slate-600">Digite suas notas do ENEM, ache o curso e veja onde você está em relação à nota de corte.</p>
      </header>

      <p className="flex items-start gap-2 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
        <Info className="h-4 w-4 mt-0.5 shrink-0" />
        <span>
          A nota de corte parcial muda a cada dia até o fim da inscrição (19 a 23/01) e não garante vaga. A conta aqui é uma
          estimativa: vale a nota que o SISU mostrar.
        </span>
      </p>

      {/* Notas */}
      <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">Minhas notas do ENEM</h2>
        <p className="text-sm text-slate-600">O SISU usa, em cada curso, a melhor entre as edições que você tem. Preencha as que quiser.</p>
        <div className="flex gap-2" role="tablist" aria-label="Edição do ENEM">
          {ANOS_DE_ENEM.map((ano) => {
            const tem = salvas.some((e) => e.ano === ano);
            return (
              <button
                key={ano} type="button" role="tab" aria-selected={anoAberto === ano} onClick={() => setAnoAberto(ano)}
                className={`flex-1 rounded-2xl px-3 py-2 text-sm font-black transition-colors ${anoAberto === ano ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
              >
                {ano}{tem ? " ✓" : ""}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {AREAS.map((a) => (
            <label key={a} className="block text-sm font-medium text-slate-700">
              {ROTULO_DA_AREA[a]}
              <Input inputMode="decimal" placeholder="0 a 1000" value={formAtual[a]} onChange={(e) => mudarNota(a, e.target.value)} className="mt-1" />
            </label>
          ))}
        </div>
        {notaValida(formAtual.red) === 0 && (
          <p className="flex items-start gap-2 text-sm font-medium text-red-700">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> Redação zerada: o SISU não aceita candidato com redação zero.
          </p>
        )}
        <div className="flex flex-col sm:flex-row gap-2">
          <Button type="button" onClick={salvar} disabled={salvando} className="w-full sm:w-auto">
            {salvando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Salvar {anoAberto}
          </Button>
          {salvas.some((e) => e.ano === anoAberto) && (
            <Button type="button" variant="outline" onClick={limpar} className="w-full sm:w-auto">
              <Trash2 className="h-4 w-4 mr-2" /> Apagar {anoAberto}
            </Button>
          )}
        </div>
      </section>

      {/* Busca */}
      <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">Buscar curso</h2>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Curso ou universidade (ex.: medicina usp)" className="pl-9" />
          </div>
          <select value={uf} onChange={(e) => setUf(e.target.value)} aria-label="Estado" className="h-10 rounded-md border border-input bg-background px-3 text-sm">
            <option value="">Todos os estados</option>
            {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 text-sm">
          <label className="flex items-center gap-2 text-slate-700">
            Minha modalidade
            <select value={modalidade} onChange={(e) => setModalidade(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
              {modalidades.map((m) => <option key={m} value={m}>{rotuloDaModalidade(m)}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-slate-700 sm:ml-auto">
            Ordenar por
            <select value={ordem} onChange={(e) => setOrdem(e.target.value as "nome" | "chance")} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
              <option value="nome">Nome do curso</option>
              <option value="chance" disabled={!temNotas}>Minha folga sobre o corte</option>
            </select>
          </label>
        </div>

        {!temNotas && <p className="text-sm text-slate-600">Salve ao menos uma edição do ENEM acima para ver a sua nota em cada curso.</p>}
        {semCursos && <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">Os cursos do SISU ainda não foram cadastrados pela secretaria. Volte em breve.</p>}
        {buscando && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Buscando…</p>}
        {buscou && !buscando && !linhas.length && <p className="text-sm text-slate-600">Nenhum curso encontrado. Tente outra palavra.</p>}

        <ul className="space-y-3">
          {linhas.map(({ o, melhor, corte, sit }) => {
            const chave = `${o.id}|${modalidade}`;
            const hist = historico[chave];
            const variacao = hist ? variacaoDoCorte(hist) : null;
            return (
              <li key={o.id} className="rounded-3xl border border-slate-200 p-4 space-y-3">
                <div>
                  <p className="font-black text-slate-900 leading-snug">{o.curso}</p>
                  <p className="text-sm text-slate-600">
                    {o.sigla ? `${o.sigla} · ` : ""}{o.instituicao}{o.municipio ? ` · ${o.municipio}` : ""}{o.uf ? `/${o.uf}` : ""}
                  </p>
                  {(o.grau || o.turno) && <p className="text-xs text-slate-500">{[o.grau, o.turno].filter(Boolean).join(" · ")}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {AREAS.map((a) => (
                    <span key={a} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{ROTULO_DA_AREA[a].split(" ").pop()} ×{pesosDe(o)[a]}</span>
                  ))}
                  {+o.bonus_pct > 0 && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-orange-800">Bônus {fmt(+o.bonus_pct)}%</span>}
                </div>

                {melhor && sit ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-3 py-1 text-xs font-black ${COR_DA_FAIXA[sit.faixa]}`}>{TITULO_DA_FAIXA[sit.faixa]}</span>
                      <span className="text-sm text-slate-700">Sua nota: <b>{fmt(melhor.nota)}</b> (ENEM {melhor.ano})</span>
                    </div>
                    <p className="text-sm text-slate-700">
                      {corte ? <>Corte {rotuloDaModalidade(modalidade)}: <b>{fmt(corte.nota_corte)}</b> em {rotuloDaData(corte.data)}. {sit.texto}.</> : sit.texto + "."}
                    </p>
                    {melhor.barradoEm.length > 0 && (
                      <p className="flex items-start gap-2 text-sm font-medium text-red-700">
                        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                        {melhor.barradoEm.includes("red") && melhor.barradoEm.length === 1 && (melhor.ano && salvas.find((e) => e.ano === melhor.ano)?.notas.red === 0)
                          ? "Redação zerada: o SISU não aceita."
                          : `Abaixo da nota mínima do curso em ${melhor.barradoEm.map((a) => ROTULO_DA_AREA[a]).join(", ")}.`}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">{temNotas ? "Não deu para calcular com os pesos deste curso." : "Salve suas notas para ver a sua nota neste curso."}</p>
                )}

                {corte && (
                  <button type="button" onClick={() => abrirHistorico(o.id)} className="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900">
                    <ChevronDown className={`h-4 w-4 transition-transform ${aberto === o.id ? "rotate-180" : ""}`} /> Como o corte andou
                  </button>
                )}
                {aberto === o.id && (
                  <div className="rounded-2xl bg-slate-50 p-3 text-sm space-y-1">
                    {!hist ? <p className="text-slate-500">Carregando…</p> : (
                      <>
                        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
                          {hist.map((p) => <li key={p.data}><span className="text-slate-500">{rotuloDaData(p.data)}</span> <b>{fmt(p.nota)}</b></li>)}
                        </ul>
                        {variacao && <p className="text-slate-600">{variacao.delta >= 0 ? "Subiu" : "Caiu"} {fmt(Math.abs(variacao.delta))} pontos desde {rotuloDaData(variacao.desde)}.</p>}
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {ofertas.length === LIMITE_DE_RESULTADOS && <p className="text-xs text-slate-500">Mostrando os primeiros {LIMITE_DE_RESULTADOS}. Refine a busca para ver outros.</p>}
      </section>
    </div>
  );
}
