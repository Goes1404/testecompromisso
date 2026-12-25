"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Download, FileSpreadsheet, GraduationCap, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/AuthProvider";
import { useToast } from "@/hooks/use-toast";
import {
  EDICAO_ATUAL, MODELO_DE_CORTES, MODELO_DE_CORTES_ANUAIS, MODELO_DE_OFERTAS, ORDEM_DE_ENVIO, hojeEmBrasilia, lerCortes, lerCortesAnuais, lerOfertas,
  rotuloDaData, tipoDaPlanilha,
  type ErroDeLinha, type TipoDePlanilha,
} from "@/lib/sisu";

/**
 * SISU: a secretaria escolhe as planilhas (cursos, notas do dia, cortes anuais) e a tela
 * confere cada uma com as mesmas funções que o servidor usa antes de gravar.
 * O SISU não tem API, então a entrada é sempre manual.
 */

type Status = { edicao: number; ofertas: number; ultimaData: string | null; cortesNaUltimaData: number };
type Previa = { validas: number; erros: ErroDeLinha[]; faltando: string[] };
type Resposta = { ok?: boolean; gravadas?: number; erros?: { total: number; primeiros: ErroDeLinha[] }; error?: string };

function baixarModelo(nome: string, conteudo: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

function CartaoDeImportacao({
  titulo, descricao, nomeDoModelo, modelo, extra, previa, enviar, rotuloDoBotao,
}: {
  titulo: string;
  descricao: string;
  nomeDoModelo: string;
  modelo: string;
  extra?: React.ReactNode;
  previa: (texto: string) => Previa;
  enviar: (texto: string) => Promise<Resposta>;
  rotuloDoBotao: string;
}) {
  const { toast } = useToast();
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resposta, setResposta] = useState<Resposta | null>(null);
  const conferido = useMemo(() => (texto.trim() ? previa(texto) : null), [texto, previa]);

  const lerArquivo = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    if (arquivo.size > 4_000_000) { toast({ title: "Arquivo grande demais", description: "Divida a planilha em partes.", variant: "destructive" }); return; }
    setTexto(await arquivo.text());
    setResposta(null);
  };

  const gravar = async () => {
    setEnviando(true);
    setResposta(null);
    try {
      const r = await enviar(texto);
      setResposta(r);
      if (r.ok) toast({ title: `${r.gravadas ?? 0} linhas gravadas` });
      else toast({ title: "Não gravou", description: r.error, variant: "destructive" });
    } catch {
      toast({ title: "Sem conexão", description: "Confira a internet e tente de novo.", variant: "destructive" });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
      <div>
        <h2 className="text-xl font-black italic text-slate-900">{titulo}</h2>
        <p className="text-sm text-slate-600 mt-1">{descricao}</p>
      </div>
      {extra}
      <div className="flex flex-col sm:flex-row gap-2">
        <Button type="button" variant="outline" className="h-11 w-full sm:w-auto" onClick={() => baixarModelo(nomeDoModelo, modelo)}>
          <Download className="h-4 w-4 mr-2" aria-hidden /> Baixar modelo
        </Button>
        <label className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-input bg-background px-4 text-sm font-medium cursor-pointer hover:bg-accent focus-within:ring-2 focus-within:ring-orange-400 w-full sm:w-auto">
          <Upload className="h-4 w-4" aria-hidden /> Abrir arquivo CSV
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={(e) => { void lerArquivo(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      <Textarea
        value={texto}
        onChange={(e) => { setTexto(e.target.value); setResposta(null); }}
        placeholder="Cole aqui a planilha (com a linha de títulos). Pode copiar direto do Excel."
        aria-label={`Conteúdo da planilha: ${titulo}`}
        className="min-h-[160px] font-mono text-xs"
        spellCheck={false}
      />

      {conferido && (
        <div className="rounded-2xl bg-slate-50 p-4 space-y-2 text-sm" aria-live="polite">
          {conferido.faltando.length > 0 ? (
            <p className="flex items-start gap-2 text-red-700 font-medium">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden /> Faltam colunas: {conferido.faltando.join(", ")}.
            </p>
          ) : (
            <>
              <p className="flex items-center gap-2 font-bold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" aria-hidden /> {conferido.validas} linhas prontas para gravar
              </p>
              {conferido.erros.length > 0 && (
                <div className="text-amber-800">
                  <p className="font-bold">{conferido.erros.length} linhas serão ignoradas:</p>
                  <ul className="mt-1 list-disc pl-5 space-y-0.5">
                    {conferido.erros.slice(0, 8).map((e) => <li key={`${e.linha}-${e.motivo}`}>Linha {e.linha}: {e.motivo}</li>)}
                  </ul>
                  {conferido.erros.length > 8 && <p className="mt-1">…e mais {conferido.erros.length - 8}.</p>}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <Button
        type="button"
        className="h-11 w-full sm:w-auto"
        disabled={enviando || !conferido || conferido.faltando.length > 0 || conferido.validas === 0}
        onClick={gravar}
      >
        {enviando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden /> : <FileSpreadsheet className="h-4 w-4 mr-2" aria-hidden />}
        {rotuloDoBotao}
      </Button>

      {resposta?.ok && (
        <div className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 space-y-1" aria-live="polite">
          <p className="font-bold">Pronto: {resposta.gravadas} linhas gravadas.</p>
          {resposta.erros && resposta.erros.total > 0 && (
            <>
              <p>{resposta.erros.total} linhas ficaram de fora:</p>
              <ul className="list-disc pl-5">
                {resposta.erros.primeiros.slice(0, 10).map((e) => <li key={`${e.linha}-${e.motivo}`}>Linha {e.linha}: {e.motivo}</li>)}
              </ul>
            </>
          )}
        </div>
      )}
      {resposta && !resposta.ok && <p className="text-sm font-medium text-red-700" role="alert">{resposta.error}</p>}
    </section>
  );
}

const ROTULO_DO_TIPO: Record<TipoDePlanilha, string> = {
  ofertas: "Cursos e pesos",
  cortes: "Notas de corte do dia",
  cortes_anuais: "Cortes dos anos anteriores",
};

type ItemDoLote = {
  id: string;
  nome: string;
  texto: string;
  tipo: TipoDePlanilha | null;
  previa: Previa | null;
  estado: "pronto" | "enviando" | "gravado" | "falhou";
  resposta?: Resposta;
};

type Tom = "ok" | "erro" | "atencao" | "neutro";
const COR_DO_TOM: Record<Tom, string> = {
  ok: "text-emerald-700",
  erro: "text-red-700",
  atencao: "text-amber-800",
  neutro: "text-slate-600",
};

/** Uma palavra por arquivo: o que a secretaria precisa decidir a seguir. */
function situacaoDoItem(i: ItemDoLote): { rotulo: string; tom: Tom } {
  if (i.estado === "enviando") return { rotulo: "Enviando", tom: "neutro" };
  if (i.estado === "gravado") return { rotulo: "Gravado", tom: "ok" };
  if (i.estado === "falhou") return { rotulo: "Não gravou", tom: "erro" };
  if (!i.tipo) return { rotulo: "Não reconhecido", tom: "erro" };
  if (!i.previa) return { rotulo: "Lendo", tom: "neutro" };
  if (i.previa.faltando.length > 0) return { rotulo: "Faltam colunas", tom: "erro" };
  if (i.previa.validas === 0) return { rotulo: "Sem linhas válidas", tom: "erro" };
  if (i.previa.erros.length > 0) return { rotulo: "Pronto, com linhas ignoradas", tom: "atencao" };
  return { rotulo: "Pronto", tom: "ok" };
}

/**
 * Vários arquivos de uma vez: o tipo de cada um sai do cabeçalho, a conferência é a mesma
 * dos cartões e o envio é um arquivo por vez, na ordem certa (cursos → cortes do dia →
 * cortes anuais), porque os cortes se ligam aos cursos pelo código.
 */
function EnvioEmLote({
  data, previaPorTipo, enviar,
}: {
  data: string;
  previaPorTipo: Record<TipoDePlanilha, (texto: string) => Previa>;
  enviar: (tipo: TipoDePlanilha, texto: string) => Promise<Resposta>;
}) {
  const { toast } = useToast();
  const [itens, setItens] = useState<ItemDoLote[]>([]);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);
  const enviando = progresso !== null;

  const adicionar = async (lista: FileList | null) => {
    if (!lista?.length) return;
    const novos: ItemDoLote[] = [];
    for (const arq of Array.from(lista)) {
      if (arq.size > 4_000_000) { toast({ title: `${arq.name}: grande demais`, description: "Divida a planilha em partes.", variant: "destructive" }); continue; }
      const texto = await arq.text();
      const tipo = tipoDaPlanilha(texto);
      novos.push({
        id: `${arq.name}-${arq.size}-${arq.lastModified}`, nome: arq.name, texto, tipo,
        previa: tipo ? previaPorTipo[tipo](texto) : null, estado: "pronto",
      });
    }
    setItens((atual) => {
      const ids = new Set(atual.map((i) => i.id));
      return [...atual, ...novos.filter((n) => !ids.has(n.id))]
        .sort((a, b) => (a.tipo ? ORDEM_DE_ENVIO[a.tipo] : 9) - (b.tipo ? ORDEM_DE_ENVIO[b.tipo] : 9) || a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
    });
  };

  const podeEnviar = (i: ItemDoLote) =>
    i.estado !== "gravado" && !!i.tipo && !!i.previa && i.previa.faltando.length === 0 && i.previa.validas > 0;
  const prontos = itens.filter(podeEnviar);
  const comProblema = itens.filter((i) => i.estado !== "gravado" && !podeEnviar(i));
  const linhasProntas = prontos.reduce((soma, i) => soma + (i.previa?.validas ?? 0), 0);
  const mudar = (id: string, parte: Partial<ItemDoLote>) => setItens((atual) => atual.map((i) => (i.id === id ? { ...i, ...parte } : i)));

  const enviarTodos = async () => {
    const fila = prontos;
    let falhas = 0;
    let gravadas = 0;
    setProgresso({ feitos: 0, total: fila.length });
    for (const [n, item] of fila.entries()) {
      setProgresso({ feitos: n, total: fila.length });
      mudar(item.id, { estado: "enviando", resposta: undefined });
      try {
        const r = await enviar(item.tipo as TipoDePlanilha, item.texto);
        if (r.ok) { gravadas += r.gravadas ?? 0; mudar(item.id, { estado: "gravado", resposta: r }); }
        else { falhas++; mudar(item.id, { estado: "falhou", resposta: r }); }
      } catch {
        falhas++;
        mudar(item.id, { estado: "falhou", resposta: { ok: false, error: "Sem conexão. Confira a internet e tente de novo." } });
      }
    }
    setProgresso(null);
    if (falhas === 0) toast({ title: `${gravadas.toLocaleString("pt-BR")} linhas gravadas`, description: `${fila.length} arquivo(s) enviados.` });
    else toast({ title: `${falhas} arquivo(s) não gravaram`, description: "Veja o motivo em cada arquivo e tente de novo.", variant: "destructive" });
  };

  const motivoDoBotao = itens.length === 0
    ? "Escolha os arquivos para liberar o envio."
    : prontos.length === 0
      ? "Nenhum arquivo está pronto. Veja o motivo em cada um."
      : null;

  return (
    <section aria-labelledby="titulo-do-lote" className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-5">
      <div className="space-y-1">
        <h2 id="titulo-do-lote" className="text-xl md:text-2xl font-black italic text-slate-900">Enviar os arquivos de uma vez</h2>
        <p className="text-sm text-slate-600">
          Escolha todos os CSVs. A tela reconhece cada um pelo cabeçalho e envia nesta ordem: cursos, notas do dia e
          cortes dos anos anteriores. Quem já foi gravado não é enviado de novo. Linhas sem data usam {rotuloDaData(data)}.
        </p>
      </div>

      {itens.length === 0 ? (
        <label className="flex min-h-[9rem] cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-slate-300 px-6 py-8 text-center transition-colors hover:border-orange-400 hover:bg-orange-50/50 focus-within:ring-2 focus-within:ring-orange-400">
          <Upload className="h-6 w-6 text-orange-500" aria-hidden />
          <span className="font-bold text-slate-900">Toque para escolher os CSVs</span>
          <span className="text-sm text-slate-500">Pode marcar todos de uma vez</span>
          <input type="file" multiple accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={(e) => { const l = e.target.files; void adicionar(l).then(() => { e.target.value = ""; }); }} />
        </label>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 p-4" aria-live="polite">
            <p className="text-sm text-slate-700">
              <span className="font-bold text-slate-900">{itens.length} arquivo{itens.length > 1 ? "s" : ""}</span>
              {" · "}{linhasProntas.toLocaleString("pt-BR")} linhas prontas
              {comProblema.length > 0 && <span className="font-medium text-red-700"> · {comProblema.length} com problema</span>}
            </p>
            <div className="flex gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-accent focus-within:ring-2 focus-within:ring-orange-400">
                <Upload className="h-4 w-4" aria-hidden /> Adicionar
                <input type="file" multiple accept=".csv,.txt,text/csv,text/plain" className="sr-only" disabled={enviando} onChange={(e) => { const l = e.target.files; void adicionar(l).then(() => { e.target.value = ""; }); }} />
              </label>
              <Button type="button" variant="ghost" size="sm" className="h-9" disabled={enviando} onClick={() => setItens([])}>Limpar</Button>
            </div>
          </div>

          <ol className="divide-y divide-slate-100">
            {itens.map((i) => {
              const s = situacaoDoItem(i);
              return (
                <li key={i.id} className="space-y-1 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-all font-bold text-slate-900">{i.nome}</p>
                    <p className={`shrink-0 text-xs font-bold ${COR_DO_TOM[s.tom]}`}>{s.rotulo}</p>
                  </div>
                  {i.tipo && (
                    <p className="text-sm text-slate-500">
                      {ORDEM_DE_ENVIO[i.tipo] + 1}º envio · {ROTULO_DO_TIPO[i.tipo]}
                    </p>
                  )}
                  {!i.tipo && (
                    <p className="text-sm text-red-700">O cabeçalho precisa ter as colunas do modelo.</p>
                  )}
                  {i.tipo && i.previa?.faltando.length ? (
                    <p className="text-sm text-red-700">Faltam colunas: {i.previa.faltando.join(", ")}.</p>
                  ) : null}
                  {i.tipo && i.previa && i.previa.faltando.length === 0 && i.previa.erros.length > 0 && (
                    <ul className="list-disc pl-5 text-sm text-amber-800">
                      <li>{i.previa.erros.length} linha{i.previa.erros.length > 1 ? "s" : ""} serão ignoradas, por exemplo: linha {i.previa.erros[0].linha}, {i.previa.erros[0].motivo}</li>
                    </ul>
                  )}
                  {i.estado === "gravado" && (
                    <p className="text-sm font-medium text-emerald-700">{(i.resposta?.gravadas ?? 0).toLocaleString("pt-BR")} linhas gravadas.</p>
                  )}
                  {i.estado === "falhou" && (
                    <p className="text-sm font-medium text-red-700" role="alert">{i.resposta?.error ?? "Tente de novo."}</p>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}

      <div className="space-y-2">
        <Button type="button" className="h-11 w-full sm:w-auto" disabled={enviando || prontos.length === 0} onClick={enviarTodos}>
          {enviando
            ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden />
            : <FileSpreadsheet className="h-4 w-4 mr-2" aria-hidden />}
          {enviando && progresso
            ? `Gravando ${progresso.feitos + 1} de ${progresso.total}…`
            : prontos.length > 0
              ? `Gravar ${prontos.length} arquivo${prontos.length > 1 ? "s" : ""} em ordem`
              : "Gravar arquivos"}
        </Button>
        {motivoDoBotao && <p className="text-sm text-slate-500">{motivoDoBotao}</p>}
      </div>
    </section>
  );
}

export default function SisuAdminPage() {
  const { userRole } = useAuth();
  const { toast } = useToast();
  const podeUsar = userRole === "admin" || userRole === "staff";
  const [status, setStatus] = useState<Status | null>(null);
  const [semMigration, setSemMigration] = useState(false);
  const [data, setData] = useState(hojeEmBrasilia());

  const carregarStatus = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/sisu", { cache: "no-store" });
      const j = await r.json();
      if (r.ok) { setStatus(j); setSemMigration(false); }
      else if (j.semMigration) setSemMigration(true);
      else toast({ title: "Não consegui ler o estado do SISU", description: j.error, variant: "destructive" });
    } catch {
      toast({ title: "Sem conexão", variant: "destructive" });
    }
  }, [toast]);

  useEffect(() => { if (podeUsar) void carregarStatus(); }, [podeUsar, carregarStatus]);

  const enviar = useCallback(async (corpo: Record<string, unknown>): Promise<Resposta> => {
    const r = await fetch("/api/admin/sisu", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j: Resposta = await r.json().catch(() => ({ error: "Resposta inesperada do servidor." }));
    if (r.ok) void carregarStatus();
    return r.ok ? j : { ok: false, error: j.error ?? "Não deu certo." };
  }, [carregarStatus]);

  const previaDeCursos = useCallback((t: string): Previa => {
    const l = lerOfertas(t);
    return { validas: l.ofertas.length, erros: l.erros, faltando: l.faltando };
  }, []);
  const previaDeAnuais = useCallback((t: string): Previa => {
    const l = lerCortesAnuais(t);
    return { validas: l.cortes.length, erros: l.erros, faltando: l.faltando };
  }, []);
  const previaDeCortes = useCallback((t: string): Previa => {
    const l = lerCortes(t, data);
    return { validas: l.cortes.length, erros: l.erros, faltando: l.faltando };
  }, [data]);

  const previaPorTipo = useMemo(
    () => ({ ofertas: previaDeCursos, cortes: previaDeCortes, cortes_anuais: previaDeAnuais }),
    [previaDeCursos, previaDeCortes, previaDeAnuais],
  );
  const enviarPorTipo = useCallback(
    (tipo: TipoDePlanilha, texto: string) => enviar(tipo === "cortes" ? { acao: tipo, texto, data } : { acao: tipo, texto }),
    [enviar, data],
  );

  if (!podeUsar) {
    return <div className="p-8 text-center text-slate-600">Esta página é só para a secretaria e a coordenação.</div>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:py-10">
      <header className="space-y-2">
        <h1 className="flex items-center gap-3 text-3xl font-black italic text-slate-900 md:text-4xl">
          <GraduationCap className="h-8 w-8 shrink-0 text-orange-500" aria-hidden /> SISU {EDICAO_ATUAL}
        </h1>
        <p className="text-sm text-slate-600">
          O SISU não tem API, então as notas de corte entram por planilha. Os cursos entram uma vez; as notas do dia,
          de 19 a 23/01.
        </p>
      </header>

      {semMigration && (
        <p className="rounded-2xl bg-amber-50 p-4 text-sm font-medium text-amber-900" role="alert">
          Falta aplicar a atualização do banco do SISU. Avise o suporte antes de importar.
        </p>
      )}

      {status && (
        <dl className="grid grid-cols-2 gap-4 rounded-[2.5rem] bg-white p-6 shadow-2xl">
          <div className="space-y-1">
            <dt className="text-sm text-slate-500">Cursos cadastrados</dt>
            <dd className="text-2xl font-black italic text-slate-900 md:text-3xl">{status.ofertas.toLocaleString("pt-BR")}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-sm text-slate-500">Último corte</dt>
            <dd className="text-2xl font-black italic text-slate-900 md:text-3xl">{status.ultimaData ? rotuloDaData(status.ultimaData) : "—"}</dd>
            {status.ultimaData && (
              <p className="text-xs text-slate-500">{status.cortesNaUltimaData.toLocaleString("pt-BR")} notas nesse dia</p>
            )}
          </div>
        </dl>
      )}

      <EnvioEmLote data={data} previaPorTipo={previaPorTipo} enviar={enviarPorTipo} />

      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-2 py-3 text-sm font-bold text-slate-700 hover:bg-white focus-visible:ring-2 focus-visible:ring-orange-400 [&::-webkit-details-marker]:hidden">
          Enviar um tipo por vez (uso avançado)
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="mt-4 space-y-6">
          <CartaoDeImportacao
            titulo="Cursos e pesos"
            descricao="Uma vez só (e de novo se algum peso mudar). Quem já existe é atualizado pelo código do curso."
            nomeDoModelo="sisu-cursos-modelo.csv"
            modelo={MODELO_DE_OFERTAS}
            previa={previaDeCursos}
            enviar={(texto) => enviar({ acao: "ofertas", texto })}
            rotuloDoBotao="Gravar cursos"
          />

          <CartaoDeImportacao
            titulo="Notas de corte do dia"
            descricao="Todo dia da inscrição. A mesma data gravada de novo corrige o dia; datas diferentes formam o histórico que o aluno vê."
            nomeDoModelo="sisu-cortes-modelo.csv"
            modelo={MODELO_DE_CORTES}
            extra={
              <label className="block text-sm font-medium text-slate-700">
                Data destas notas
                <Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="mt-1 h-11 max-w-[12rem]" />
              </label>
            }
            previa={previaDeCortes}
            enviar={(texto) => enviar({ acao: "cortes", texto, data })}
            rotuloDoBotao="Gravar notas de corte"
          />

          <CartaoDeImportacao
            titulo="Cortes dos anos anteriores"
            descricao="O corte final de cada edição (2019 em diante), para o aluno ver se o corte do curso sobe ou cai. Uma vez só; depois dos cursos. Cada modalidade é comparada só com ela mesma. Planilhas com mais de 6.000 linhas precisam ser enviadas em partes."
            nomeDoModelo="sisu-cortes-anuais-modelo.csv"
            modelo={MODELO_DE_CORTES_ANUAIS}
            previa={previaDeAnuais}
            enviar={(texto) => enviar({ acao: "cortes_anuais", texto })}
            rotuloDoBotao="Gravar cortes dos anos anteriores"
          />
        </div>
      </details>
    </div>
  );
}
