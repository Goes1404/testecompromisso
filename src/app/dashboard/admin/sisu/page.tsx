"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, GraduationCap, Loader2, Upload } from "lucide-react";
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
 * SISU: a secretaria cola a planilha dos cursos (uma vez) e a das notas de corte
 * (todo dia da inscrição). O SISU não tem API e bloqueia leitura automática,
 * então a importação é manual — mas a tela confere a planilha antes de gravar,
 * com as mesmas funções que o servidor usa.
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
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">{titulo}</h2>
        <p className="text-sm text-slate-600 mt-1">{descricao}</p>
      </div>
      {extra}
      <div className="flex flex-col sm:flex-row gap-2">
        <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => baixarModelo(nomeDoModelo, modelo)}>
          <Download className="h-4 w-4 mr-2" /> Baixar modelo
        </Button>
        <label className="inline-flex items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium cursor-pointer hover:bg-accent w-full sm:w-auto">
          <Upload className="h-4 w-4" /> Abrir arquivo CSV
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={(e) => { void lerArquivo(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      <Textarea
        value={texto}
        onChange={(e) => { setTexto(e.target.value); setResposta(null); }}
        placeholder="Cole aqui a planilha (com a linha de títulos). Pode copiar direto do Excel."
        className="min-h-[160px] font-mono text-xs"
        spellCheck={false}
      />

      {conferido && (
        <div className="rounded-2xl bg-slate-50 p-4 space-y-2 text-sm">
          {conferido.faltando.length > 0 ? (
            <p className="flex items-start gap-2 text-red-700 font-medium">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> Faltam colunas: {conferido.faltando.join(", ")}.
            </p>
          ) : (
            <>
              <p className="flex items-center gap-2 font-bold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> {conferido.validas} linhas prontas para gravar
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
        className="w-full sm:w-auto"
        disabled={enviando || !conferido || conferido.faltando.length > 0 || conferido.validas === 0}
        onClick={gravar}
      >
        {enviando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileSpreadsheet className="h-4 w-4 mr-2" />}
        {rotuloDoBotao}
      </Button>

      {resposta?.ok && (
        <div className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 space-y-1">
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
      {resposta && !resposta.ok && <p className="text-sm font-medium text-red-700">{resposta.error}</p>}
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

/**
 * Vários arquivos de uma vez: o tipo de cada um sai do cabeçalho, a conferência é a mesma
 * dos cartões abaixo e o envio é um arquivo por vez, na ordem certa (cursos → cortes do dia →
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
  const [enviando, setEnviando] = useState(false);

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
  const aEnviar = itens.filter(podeEnviar);
  const mudar = (id: string, parte: Partial<ItemDoLote>) => setItens((atual) => atual.map((i) => (i.id === id ? { ...i, ...parte } : i)));

  const enviarTodos = async () => {
    setEnviando(true);
    let gravadas = 0;
    let falhas = 0;
    for (const item of aEnviar) {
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
    setEnviando(false);
    if (falhas === 0) toast({ title: `${gravadas.toLocaleString("pt-BR")} linhas gravadas`, description: `${aEnviar.length} arquivo(s) enviados.` });
    else toast({ title: `${falhas} arquivo(s) não gravaram`, description: "Veja o motivo em cada arquivo e tente de novo.", variant: "destructive" });
  };

  return (
    <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
      <div>
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">Enviar vários arquivos de uma vez</h2>
        <p className="text-sm text-slate-600 mt-1">
          Escolha todos os CSVs juntos. A tela reconhece o que é cada um pelo cabeçalho e envia na ordem certa: cursos,
          depois as notas de corte do dia, depois os cortes dos anos anteriores. Quem já foi gravado não é enviado de novo.
          {" "}Linhas sem coluna de data usam a data do cartão 2 ({rotuloDaData(data)}).
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <label className="inline-flex items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium cursor-pointer hover:bg-accent w-full sm:w-auto">
          <Upload className="h-4 w-4" /> Escolher arquivos CSV
          <input
            type="file" multiple accept=".csv,.txt,text/csv,text/plain" className="sr-only" disabled={enviando}
            onChange={(e) => { const l = e.target.files; void adicionar(l).then(() => { e.target.value = ""; }); }}
          />
        </label>
        {itens.length > 0 && (
          <Button type="button" variant="ghost" className="w-full sm:w-auto" disabled={enviando} onClick={() => setItens([])}>Limpar lista</Button>
        )}
      </div>

      {itens.length > 0 && (
        <ul className="space-y-2">
          {itens.map((i) => (
            <li key={i.id} className="rounded-2xl bg-slate-50 p-4 text-sm space-y-1">
              <p className="font-bold text-slate-900 break-all">{i.nome}</p>
              {!i.tipo && (
                <p className="flex items-start gap-2 text-red-700 font-medium">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> Não reconheci esta planilha: o cabeçalho precisa ter as colunas do modelo.
                </p>
              )}
              {i.tipo && i.previa && (
                <>
                  <p className="text-slate-600">{ROTULO_DO_TIPO[i.tipo]}</p>
                  {i.previa.faltando.length > 0 ? (
                    <p className="flex items-start gap-2 text-red-700 font-medium">
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> Faltam colunas: {i.previa.faltando.join(", ")}.
                    </p>
                  ) : (
                    <p className="flex items-center gap-2 font-bold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> {i.previa.validas.toLocaleString("pt-BR")} linhas prontas
                      {i.previa.erros.length > 0 && <span className="font-medium text-amber-800">· {i.previa.erros.length} serão ignoradas</span>}
                    </p>
                  )}
                  {i.previa.erros.length > 0 && (
                    <ul className="list-disc pl-5 text-amber-800">
                      {i.previa.erros.slice(0, 3).map((e) => <li key={`${e.linha}-${e.motivo}`}>Linha {e.linha}: {e.motivo}</li>)}
                    </ul>
                  )}
                </>
              )}
              {i.estado === "enviando" && <p className="flex items-center gap-2 font-medium text-slate-700"><Loader2 className="h-4 w-4 animate-spin" /> Enviando…</p>}
              {i.estado === "gravado" && <p className="font-bold text-emerald-700">Gravado: {(i.resposta?.gravadas ?? 0).toLocaleString("pt-BR")} linhas.</p>}
              {i.estado === "falhou" && <p className="font-medium text-red-700">Não gravou: {i.resposta?.error ?? "tente de novo."}</p>}
            </li>
          ))}
        </ul>
      )}

      <Button type="button" className="w-full sm:w-auto" disabled={enviando || aEnviar.length === 0} onClick={enviarTodos}>
        {enviando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileSpreadsheet className="h-4 w-4 mr-2" />}
        {aEnviar.length > 0 ? `Gravar ${aEnviar.length} arquivo${aEnviar.length > 1 ? "s" : ""}` : "Gravar arquivos"}
      </Button>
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
    <div className="max-w-3xl mx-auto px-4 py-6 md:py-10 space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl md:text-4xl font-black italic text-slate-900 flex items-center gap-3">
          <GraduationCap className="h-8 w-8 text-orange-500 shrink-0" /> SISU {EDICAO_ATUAL}
        </h1>
        <p className="text-sm text-slate-600">
          O SISU não tem API, então as notas de corte entram por planilha. Cadastre os cursos uma vez e cole as notas
          de corte todo dia da inscrição (19 a 23/01).
        </p>
      </header>

      {semMigration && (
        <p className="rounded-2xl bg-amber-50 p-4 text-sm font-medium text-amber-900">
          Falta aplicar a atualização do banco do SISU. Avise o suporte antes de importar.
        </p>
      )}

      {status && (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white shadow-xl rounded-[2rem] p-5">
            <p className="text-xs font-black uppercase tracking-widest text-slate-500">Cursos cadastrados</p>
            <p className="text-3xl font-black italic text-slate-900 mt-1">{status.ofertas.toLocaleString("pt-BR")}</p>
          </div>
          <div className="bg-white shadow-xl rounded-[2rem] p-5">
            <p className="text-xs font-black uppercase tracking-widest text-slate-500">Último corte</p>
            <p className="text-3xl font-black italic text-slate-900 mt-1">{status.ultimaData ? rotuloDaData(status.ultimaData) : "—"}</p>
            {status.ultimaData && <p className="text-xs text-slate-500">{status.cortesNaUltimaData.toLocaleString("pt-BR")} notas</p>}
          </div>
        </div>
      )}

      <EnvioEmLote data={data} previaPorTipo={previaPorTipo} enviar={enviarPorTipo} />

      <CartaoDeImportacao
        titulo="1. Cursos e pesos"
        descricao="Uma vez só (e de novo se algum peso mudar). Quem já existe é atualizado pelo código do curso."
        nomeDoModelo="sisu-cursos-modelo.csv"
        modelo={MODELO_DE_OFERTAS}
        previa={previaDeCursos}
        enviar={(texto) => enviar({ acao: "ofertas", texto })}
        rotuloDoBotao="Gravar cursos"
      />

      <CartaoDeImportacao
        titulo="2. Notas de corte do dia"
        descricao="Todo dia da inscrição. A mesma data gravada de novo corrige o dia; datas diferentes formam o histórico que o aluno vê."
        nomeDoModelo="sisu-cortes-modelo.csv"
        modelo={MODELO_DE_CORTES}
        extra={
          <label className="block text-sm font-medium text-slate-700">
            Data destas notas
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="mt-1 max-w-[12rem]" />
          </label>
        }
        previa={previaDeCortes}
        enviar={(texto) => enviar({ acao: "cortes", texto, data })}
        rotuloDoBotao="Gravar notas de corte"
      />

      <CartaoDeImportacao
        titulo="3. Cortes dos anos anteriores"
        descricao="O corte final de cada edição (2019 em diante), para o aluno ver se o corte do curso sobe ou cai. Uma vez só; depois dos cursos. Cada modalidade é comparada só com ela mesma. Planilhas com mais de 6.000 linhas precisam ser enviadas em partes."
        nomeDoModelo="sisu-cortes-anuais-modelo.csv"
        modelo={MODELO_DE_CORTES_ANUAIS}
        previa={previaDeAnuais}
        enviar={(texto) => enviar({ acao: "cortes_anuais", texto })}
        rotuloDoBotao="Gravar cortes dos anos anteriores"
      />
    </div>
  );
}
