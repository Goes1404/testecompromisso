"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Camera, CheckCircle2, Download, Loader2, RotateCcw, Trash2, AlertTriangle, XCircle, ChevronDown, Search, PenLine, Save, FolderOpen, ImageIcon } from "lucide-react";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/lib/AuthProvider";
import { useToast } from "@/hooks/use-toast";
import { carregarTudo, normalizarBusca } from "@/lib/carregar-tudo";
import { salvarFotoDaCorrecao, lerFotoDaCorrecao, apagarFotoDaCorrecao, apagarFotosDaCorrecao } from "@/lib/fotos-da-correcao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ANO_MATRICULA, hojeNaEscola } from "@/lib/matricula";
import {
  Marca, LETRAS, Inscrito, Achado, corrigir, acharAluno, linhaDoResultado, Correcao, respostasDe, leituraSuspeita,
} from "@/lib/correcao-gabarito";
import { LancarNotas, Lancado, Pronto } from "@/components/matricula/LancarNotas";
import { rankingDeNotas } from "@/lib/simulado-resultado";
import { arquivosDoLote, ehHeic, situacaoDoCartao, type Situacao } from "@/lib/lote-de-cartoes";

/**
 * Correção do Simulado Pré-Etec por foto (admin/staff).
 * 1) foto do gabarito certo → a IA lê e a equipe confere;
 * 2) fotos dos cartões → a IA lê nome, nº e marcações; a tela corrige e acha
 *    o aluno entre os inscritos; 3) "Lançar notas" grava no banco e o aluno
 *    já vê no link `/resultado` e, se tem conta, na plataforma (23/11).
 *    O Excel continua saindo.
 * Em lote (04/12): "Enviar pasta de cartões" (ou arrastar a pasta) manda dezenas de fotos;
 * a tela lê 4 de cada vez e separa em pilhas (Com dúvida / Prontos / Com erro —
 * `situacaoDoCartao()` em `lib/lote-de-cartoes.ts`). A foto fica na memória da aba
 * para conferir ao lado das respostas e para tentar de novo.
 * As fotos não são guardadas. O trabalho fica na aba (sessionStorage com a
 * chave `dash_cache_…`, que o signOut apaga) para um recarregar não perder tudo.
 */
type Estado = "lendo" | "lido" | "erro";
interface Cartao {
  id: string;
  arquivo: string;
  /** Tamanho do arquivo: com o nome, evita ler duas vezes a mesma foto ao mandar a pasta de novo. */
  tamanho?: number;
  estado: Estado;
  erro?: string;
  suspeito?: boolean;
  nomeLido: string | null;
  inscricaoLida: string | null;
  /** Sala do simulado escrita no cartão (ajuda a achar o aluno). */
  salaLida?: number | null;
  respostas: Marca[];
  inscritoId: string | null;
  confianca: Achado["confianca"];
  alternativas: string[];
  /** Questões (1..N) que a equipe precisa conferir antes de lançar (leitura duvidosa, dupla, branco). */
  revisar?: number[];
  motivos?: Record<number, string>;
  /** A IA não leu o nome (ex.: sem crédito): a equipe escolhe o aluno olhando a foto. */
  avisoNome?: string;
}
const CHAVE_CACHE = "dash_cache_correcao_simulado";
// Fotos lidas ao mesmo tempo. Cada leitura leva ~5–10 s no servidor; com 4 de cada vez,
// uma pasta de 90 cartões fica pronta em ~3 min.
const PARALELO = 4;

/** Lê todos os arquivos de uma pasta arrastada (e das subpastas). */
async function arquivosArrastados(dt: DataTransfer): Promise<File[]> {
  type Entrada = { isFile: boolean; isDirectory: boolean; file?: (ok: (f: File) => void, erro: (e: unknown) => void) => void;
    createReader?: () => { readEntries: (ok: (es: Entrada[]) => void, erro: (e: unknown) => void) => void } };
  const entradas = Array.from(dt.items ?? [])
    .map((it) => (it as DataTransferItem & { webkitGetAsEntry?: () => Entrada | null }).webkitGetAsEntry?.() ?? null)
    .filter(Boolean) as Entrada[];
  if (!entradas.length) return Array.from(dt.files ?? []);
  const saida: File[] = [];
  const visitar = async (e: Entrada): Promise<void> => {
    if (e.isFile && e.file) {
      saida.push(await new Promise<File>((ok, erro) => e.file!(ok, erro)));
    } else if (e.isDirectory && e.createReader) {
      const leitor = e.createReader();
      // readEntries devolve em pedaços (≈100 por vez): ler até vir vazio.
      for (;;) {
        const lote = await new Promise<Entrada[]>((ok, erro) => leitor.readEntries(ok, erro));
        if (!lote.length) break;
        for (const x of lote) await visitar(x);
      }
    }
  };
  for (const e of entradas) await visitar(e);
  return saida;
}

const MSG_FOTO_NAO_ABRE = "Não deu para abrir esta foto (o celular soltou o arquivo ou a memória acabou). Tire da lista e envie de novo.";

/**
 * Foto → cópia reduzida (JPEG ≤ 2600 px) em memória. Usa `createImageBitmap`, que lê o
 * arquivo direto (o `<img>` por URL falhava em celular com a memória cheia: "Foto inválida").
 * O resto do lote trabalha com esta cópia e não depende mais do arquivo do seletor.
 */
async function copiaReduzida(arquivo: File): Promise<Blob> {
  let bmp: ImageBitmap | null = null;
  let url: string | null = null;
  try {
    let fonte: CanvasImageSource;
    let w = 0, h = 0;
    if (typeof createImageBitmap === "function") {
      try { bmp = await createImageBitmap(arquivo); fonte = bmp; w = bmp.width; h = bmp.height; } catch { bmp = null; }
    }
    if (!bmp) {
      url = URL.createObjectURL(arquivo);
      const img = await new Promise<HTMLImageElement>((ok, falha) => {
        const i = new Image(); i.onload = () => ok(i); i.onerror = () => falha(new Error(MSG_FOTO_NAO_ABRE)); i.src = url!;
      });
      fonte = img; w = img.width; h = img.height;
    }
    const k = Math.min(1, 2600 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext("2d")!.drawImage(fonte!, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.9));
    if (!blob) throw new Error(MSG_FOTO_NAO_ABRE);
    c.width = c.height = 0;
    return blob;
  } finally {
    bmp?.close();
    if (url) URL.revokeObjectURL(url);
  }
}

function mensagemDeFalha(f: File | undefined, e: unknown): string {
  const msg = (e as Error)?.message || MSG_FOTO_NAO_ABRE;
  return f && ehHeic(f.name, f.type) && msg === MSG_FOTO_NAO_ABRE
    ? "Foto em HEIC (iPhone) não abre neste navegador. Mande em JPG: no iPhone, Ajustes › Câmera › Formatos › Mais Compatível."
    : msg;
}

const dataUrlDe = (b: Blob) => new Promise<string>((ok, falha) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => falha(new Error(MSG_FOTO_NAO_ABRE));
  r.readAsDataURL(b);
});

async function reduzir(arquivo: File): Promise<string> {
  return dataUrlDe(await copiaReduzida(arquivo));
}

async function ler(image: string, tipo: "gabarito" | "aluno", total?: number) {
  // Num lote grande, um tropeço passageiro (rede, servidor ocupado, limite da IA)
  // não pode virar "erro": tenta mais duas vezes, esperando um pouco mais a cada vez.
  let r: Response | null = null;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    if (tentativa) await new Promise((ok) => setTimeout(ok, 2000 * tentativa));
    try {
      r = await fetch("/api/admin/simulado/ler-cartao", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, tipo, total }),
      });
    } catch {
      r = null;
      continue;
    }
    if (r.status !== 429 && r.status < 500) break;
    // Sem crédito não passa em 6 segundos: não adianta esperar e tentar de novo.
    if ((await r.clone().json().catch(() => ({})))?.tipo === "sem_credito") break;
  }
  if (!r) throw new Error("Sem conexão. Tente de novo.");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Não deu para ler esta foto.");
  return j as {
    nome: string | null; inscricao: string | null; respostas: Marca[]; legivel: boolean; observacao: string | null;
    revisar?: number[]; motivos?: Record<number, string>; refazer?: boolean; avisoNome?: string | null; sala?: number | null;
  };
}

export default function CorrecaoPorFotoPage() {
  const { user, userRole } = useAuth();
  const { toast } = useToast();
  const podeGerir = userRole === "admin" || userRole === "staff";

  const [inscritos, setInscritos] = useState<Inscrito[] | null>(null);
  const [chave, setChave] = useState<Marca[] | null>(null);
  const [lendoChave, setLendoChave] = useState(false);
  // Questões do gabarito lido por foto que a equipe ainda não conferiu. Um
  // gabarito errado estraga a nota de todo mundo: enquanto houver pendência,
  // os cartões não podem ser enviados.
  const [revisarChave, setRevisarChave] = useState<number[]>([]);
  const [motivosChave, setMotivosChave] = useState<Record<number, string>>({});
  const [cartoes, setCartoes] = useState<Cartao[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  // Foto em tela cheia (para ler o nome escrito à mão sem abrir as respostas).
  const [fotoGrande, setFotoGrande] = useState<string | null>(null);
  const [fotoAmpliada, setFotoAmpliada] = useState(false);
  // A lista de inscritos pode chegar DEPOIS de a fila começar (ou de uma releitura
  // com a função antiga em memória): a leitura sempre consulta a versão atual.
  const inscritosRef = useRef<Inscrito[] | null>(null);
  inscritosRef.current = inscritos;
  const fila = useRef<{ id: string }[]>([]);
  const ativos = useRef(0);
  // Cópia reduzida de cada foto (só na memória da aba) para o "Ver foto".
  const copias = useRef(new Map<string, Blob>());
  // As fotos ficam só na memória desta aba (nunca no sessionStorage nem no servidor):
  // servem para tentar de novo e para a equipe olhar a foto na hora de conferir.
  const arquivos = useRef(new Map<string, File>());
  const [previas, setPrevias] = useState<Record<string, string>>({});
  const [pilha, setPilha] = useState<"todos" | Situacao>("todos");
  const [arrastando, setArrastando] = useState(false);
  const loteTotal = useRef(0);
  const [lancados, setLancados] = useState<Lancado[]>([]);
  const [faltaMigration, setFaltaMigration] = useState(false);
  const [abaCartoes, setAbaCartoes] = useState<"foto" | "pesquisar">("foto");
  const [buscaAluno, setBuscaAluno] = useState("");
  const [salaFiltro, setSalaFiltro] = useState<string>("todas");
  const [alunoManual, setAlunoManual] = useState<Inscrito | null>(null);
  const [respostasManuais, setRespostasManuais] = useState<Marca[]>([]);
  const [filtroCard, setFiltroCard] = useState<Record<string, string>>({});
  const chaveRef = useRef<Marca[] | null>(null);
  chaveRef.current = chave;

  // O que já foi lançado e o gabarito guardado. Quem abre a tela em outro
  // computador não precisa fotografar o gabarito de novo — e todo mundo que
  // corrige usa o mesmo.
  const carregarLancados = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/simulado/resultados", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return;
      setFaltaMigration(!!j.faltaMigration);
      setLancados(Array.isArray(j.resultados) ? j.resultados : []);
      if (Array.isArray(j.gabarito) && j.gabarito.length && !chaveRef.current) {
        setChave(j.gabarito);
        toast({ title: `Gabarito guardado carregado (${j.gabarito.length} questões)`, description: "É o mesmo do último lançamento." });
      }
    } catch { /* sem rede: a tela segue só com o que está na aba */ }
  }, [toast]);
  useEffect(() => {
    if (user && podeGerir) carregarLancados();
  }, [user, podeGerir, carregarLancados]);

  // Restaura o trabalho. Fica em localStorage (sobrevive a fechar a aba e ao Chrome do
  // celular descartar a aba em segundo plano; o logout apaga: chave `dash_cache_*`).
  useEffect(() => {
    try {
      const s = localStorage.getItem(CHAVE_CACHE) ?? sessionStorage.getItem(CHAVE_CACHE);
      if (s) {
        const d = JSON.parse(s);
        if (Array.isArray(d.chave)) setChave(d.chave);
        if (Array.isArray(d.revisarChave)) setRevisarChave(d.revisarChave);
        if (d.motivosChave && typeof d.motivosChave === "object") setMotivosChave(d.motivosChave);
        if (Array.isArray(d.cartoes)) {
          const lista: Cartao[] = d.cartoes.map((c: Cartao) => (c.estado === "lendo" ? { ...c, estado: "erro", erro: "Leitura interrompida. Toque em \"Tentar de novo\"." } : c));
          setCartoes(lista);
          const pendentes = lista.filter((c) => c.estado === "erro" || situacaoDoCartao(c, false) === "duvida").length;
          if (pendentes) toast({ title: "Retomei o seu trabalho", description: `${pendentes} cartão(ões) esperando análise, salvos neste aparelho.` });
          // Fotos dos pendentes, guardadas só neste aparelho.
          void Promise.all(lista.map(async (c) => {
            const b = await lerFotoDaCorrecao(c.id);
            if (b) { copias.current.set(c.id, b); salvas.current.add(c.id); }
          })).then(() => setCartoes((cs) => [...cs]));
        }
      }
    } catch { /* sem cache */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try { localStorage.setItem(CHAVE_CACHE, JSON.stringify({ chave, cartoes, revisarChave, motivosChave })); } catch { /* cheio */ }
  }, [chave, cartoes, revisarChave, motivosChave]);

  // Foto de quem está para analisar fica guardada neste aparelho; quem deixou de ser
  // pendência (resolvido, pronto) ou saiu da lista perde a foto na hora.
  const salvas = useRef(new Set<string>());
  useEffect(() => {
    const vivos = new Set(cartoes.map((c) => c.id));
    for (const id of [...salvas.current]) {
      if (!vivos.has(id)) { salvas.current.delete(id); void apagarFotoDaCorrecao(id); }
    }
    for (const c of cartoes) {
      const pendente = c.estado === "erro" || (c.estado === "lido" && situacaoDoCartao(c, false) === "duvida");
      const copia = copias.current.get(c.id);
      if (pendente && copia && !salvas.current.has(c.id)) {
        salvas.current.add(c.id);
        void salvarFotoDaCorrecao(c.id, copia).then((ok) => { if (!ok) salvas.current.delete(c.id); });
      } else if (!pendente && c.estado === "lido" && salvas.current.has(c.id)) {
        salvas.current.delete(c.id);
        void apagarFotoDaCorrecao(c.id);
      }
    }
  }, [cartoes]);

  useEffect(() => {
    if (!user || !podeGerir) return;
    carregarTudo<Inscrito>((de, ate) =>
      supabase.from("matriculas").select("id, numero, protocolo, nome, sala").eq("ano", ANO_MATRICULA)
        .neq("status", "cancelada").order("numero").order("id").range(de, ate),
    ).then((r) => {
      if (r.error) toast({ title: "Não deu para carregar os inscritos", variant: "destructive" });
      setInscritos(r.data);
    });
  }, [user, podeGerir, toast]);

  const porId = useMemo(() => new Map((inscritos ?? []).map((i) => [i.id, i])), [inscritos]);

  // Cartão lido antes de a lista de inscritos chegar ficou "sem aluno": refaz a
  // busca pelo nome/número que já foi lido, sem chamar a IA de novo.
  useEffect(() => {
    if (!inscritos?.length) return;
    setCartoes((cs) => {
      if (!cs.some((c) => c.estado === "lido" && !c.inscritoId && (c.nomeLido || c.inscricaoLida))) return cs;
      return cs.map((c) => {
        if (c.estado !== "lido" || c.inscritoId || !(c.nomeLido || c.inscricaoLida)) return c;
        const a = acharAluno({ nome: c.nomeLido, inscricao: c.inscricaoLida, sala: c.salaLida }, inscritos);
        return a.inscrito ? { ...c, inscritoId: a.inscrito.id, confianca: a.confianca, alternativas: a.alternativas.map((x) => x.id) } : c;
      });
    });
  }, [inscritos]);

  const enviarGabarito = async (f: File | undefined) => {
    if (!f) return;
    setLendoChave(true);
    try {
      const r = await ler(await reduzir(f), "gabarito");
      setChave(r.respostas);
      setRevisarChave(r.revisar ?? []);
      setMotivosChave(r.motivos ?? {});
      toast({
        title: `Gabarito lido: ${r.respostas.length} questões`,
        description: r.revisar?.length
          ? `${r.revisar.length} questão(ões) destacadas para conferir antes de enviar os cartões.`
          : "Confira as letras abaixo antes de enviar os cartões.",
      });
    } catch (e) {
      toast({ title: "Não deu para ler o gabarito", description: (e as Error).message, variant: "destructive" });
    } finally {
      setLendoChave(false);
    }
  };

  const atualizar = (id: string, x: Partial<Cartao>) => setCartoes((cs) => cs.map((c) => (c.id === id ? { ...c, ...x } : c)));

  const proximo = useCallback(() => {
    while (ativos.current < PARALELO && fila.current.length) {
      const item = fila.current.shift()!;
      ativos.current++;
      (async () => {
        try {
          const copia = copias.current.get(item.id);
          if (!copia) throw new Error(MSG_FOTO_NAO_ABRE);
          const r = await ler(await dataUrlDe(copia), "aluno", chave?.length);
          const achado = acharAluno({ nome: r.nome, inscricao: r.inscricao, sala: r.sala }, inscritosRef.current ?? []);
          const avisoSuspeita = leituraSuspeita(r.respostas);
          atualizar(item.id, {
            estado: "lido", nomeLido: r.nome, inscricaoLida: r.inscricao, salaLida: r.sala ?? null, respostas: r.respostas,
            inscritoId: achado.inscrito?.id ?? null, confianca: achado.confianca, alternativas: achado.alternativas.map((a) => a.id),
            revisar: r.revisar ?? [], motivos: r.motivos ?? {}, avisoNome: r.avisoNome ?? undefined,
            // Leituras que discordam demais = a foto inteira é suspeita (linhas trocadas).
            suspeito: !!avisoSuspeita || !!r.refazer,
            erro: avisoSuspeita ?? (r.refazer ? r.observacao ?? "Foto difícil de ler: tire outra ou lance à mão." : undefined),
          });
        } catch (e) {
          atualizar(item.id, {
            estado: "erro",
            erro: mensagemDeFalha(arquivos.current.get(item.id), e),
          });
        } finally {
          ativos.current--;
          proximo();
        }
      })();
    }
  }, [chave, inscritos]);

  // Abre as fotos UMA de cada vez (decodificar várias de uma vez estoura a memória do
  // celular) e já as enfileira para a IA; o resto do lote só usa a cópia em memória.
  const prepararCopias = async (itens: { id: string; file: File | null }[]) => {
    for (const it of itens) {
      try {
        if (!copias.current.has(it.id)) {
          if (!it.file) throw new Error(MSG_FOTO_NAO_ABRE);
          copias.current.set(it.id, await copiaReduzida(it.file));
        }
        fila.current.push({ id: it.id });
        proximo();
      } catch (e) {
        atualizar(it.id, { estado: "erro", erro: mensagemDeFalha(it.file ?? undefined, e) });
      }
    }
  };

  const enviarCartoes = (files: FileList | File[] | null) => {
    if (!files?.length || !chave) return;
    const { novos: lista, ignorados, repetidos } = arquivosDoLote(Array.from(files), cartoes);
    if (!lista.length) {
      toast({ title: "Nenhuma foto nova", description: repetidos ? `${repetidos} já estavam na lista.` : "A pasta não tem fotos (JPG, PNG ou WEBP)." });
      return;
    }
    const agora = Date.now();
    const novos: Cartao[] = lista.map((f, i) => ({
      id: `${agora}-${i}-${f.name}`, arquivo: f.name, tamanho: f.size, estado: "lendo", nomeLido: null, inscricaoLida: null,
      respostas: [], inscritoId: null, confianca: "nenhum", alternativas: [],
    }));
    // Primeiro na lista o que entrou por último; dentro do lote, na ordem das fotos.
    setCartoes((cs) => [...novos, ...cs]);
    novos.forEach((c, i) => { arquivos.current.set(c.id, lista[i]); });
    loteTotal.current += novos.length;
    void prepararCopias(novos.map((c, i) => ({ id: c.id, file: lista[i] })));
    setPilha("todos");
    if (lista.length > 1 || ignorados || repetidos) {
      toast({
        title: `Corrigindo ${lista.length} cartão(ões)`,
        description: [ignorados ? `${ignorados} arquivo(s) que não são foto ficaram de fora.` : "", repetidos ? `${repetidos} já estavam na lista.` : "",
          "Pode deixar a tela aberta: o que tiver dúvida fica separado em \"Com dúvida\"."].filter(Boolean).join(" "),
      });
    }
  };

  const tentarDeNovo = () => {
    const comFoto = cartoes.filter((c) => c.estado === "erro" && (copias.current.has(c.id) || arquivos.current.has(c.id)));
    if (!comFoto.length) return;
    setCartoes((cs) => cs.map((c) => (comFoto.some((x) => x.id === c.id) ? { ...c, estado: "lendo", erro: undefined } : c)));
    loteTotal.current += comFoto.length;
    // Com a cópia em memória (ou guardada no aparelho) não precisa abrir o arquivo de novo.
    void prepararCopias(comFoto.map((c) => ({ id: c.id, file: arquivos.current.get(c.id) ?? null })));
  };

  const tirarCartao = (id: string) => {
    setCartoes((cs) => cs.filter((x) => x.id !== id));
    arquivos.current.delete(id); copias.current.delete(id); salvas.current.delete(id); void apagarFotoDaCorrecao(id);
    setPrevias((p) => { if (p[id]) URL.revokeObjectURL(p[id]); const { [id]: _, ...resto } = p; void _; return resto; });
  };

  const limparTudo = () => {
    setCartoes([]); fila.current = []; arquivos.current.clear(); copias.current.clear(); salvas.current.clear(); void apagarFotosDaCorrecao(); loteTotal.current = 0;
    setPrevias((p) => { Object.values(p).forEach((u) => URL.revokeObjectURL(u)); return {}; });
  };

  // Foto do cartão para conferir: só existe enquanto a aba guarda o arquivo.
  const abrirFoto = (id: string) => {
    const f = copias.current.get(id) ?? arquivos.current.get(id);
    if (!f || previas[id]) return;
    setPrevias((p) => ({ ...p, [id]: URL.createObjectURL(f) }));
  };
  useEffect(() => { if (aberto) abrirFoto(aberto); }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (fotoGrande) abrirFoto(fotoGrande); }, [fotoGrande]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fotoGrande) return;
    const fechar = (e: KeyboardEvent) => { if (e.key === "Escape") setFotoGrande(null); };
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [fotoGrande]);
  const previasRef = useRef(previas);
  previasRef.current = previas;
  useEffect(() => () => { Object.values(previasRef.current).forEach((u) => URL.revokeObjectURL(u)); }, []);

  const linhas = useMemo(() => cartoes.map((c) => ({
    c,
    inscrito: c.inscritoId ? porId.get(c.inscritoId) ?? null : null,
    correcao: chave && c.estado === "lido" ? corrigir(chave, c.respostas) : null,
  })), [cartoes, porId, chave]);

  const repetidos = useMemo(() => {
    const n = new Map<string, number>();
    for (const l of linhas) if (l.inscrito) n.set(l.inscrito.id, (n.get(l.inscrito.id) ?? 0) + 1);
    return n;
  }, [linhas]);

  const situacaoDe = useCallback((l: (typeof linhas)[number]) =>
    situacaoDoCartao(l.c, !!l.inscrito && (repetidos.get(l.inscrito.id) ?? 0) > 1), [repetidos]);
  const resumo = useMemo(() => {
    const n = { lendo: 0, erro: 0, duvida: 0, pronto: 0 };
    for (const l of linhas) n[situacaoDe(l)]++;
    return { total: linhas.length, lendo: n.lendo, erro: n.erro, conferir: n.duvida, pronto: n.pronto };
  }, [linhas, situacaoDe]);
  const linhasVisiveis = useMemo(() => (pilha === "todos" ? linhas : linhas.filter((l) => situacaoDe(l) === pilha)), [linhas, pilha, situacaoDe]);

  // Fim do lote: diz o resultado e abre direto a pilha "Com dúvida", se houver.
  const lendoAntes = useRef(0);
  useEffect(() => {
    if (lendoAntes.current > 0 && resumo.lendo === 0 && loteTotal.current > 0) {
      toast({
        title: `${loteTotal.current} cartão(ões) lidos`,
        description: `${resumo.pronto} prontos para lançar · ${resumo.conferir} com dúvida${resumo.erro ? ` · ${resumo.erro} com erro` : ""}.`,
      });
      if (resumo.conferir) setPilha("duvida");
      loteTotal.current = 0;
    }
    lendoAntes.current = resumo.lendo;
  }, [resumo, toast]);

  // Fechar a aba no meio do lote perde as leituras em andamento.
  useEffect(() => {
    if (!resumo.lendo) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [resumo.lendo]);

  // Prontos para lançar: lidos, com aluno escolhido, nome conferido, sem repetição, sem leitura
  // suspeita e SEM questão pendente de conferência — uma letra duvidosa não vira nota calada.
  const prontos = useMemo<Pronto[]>(() => linhas
    .filter((l) => l.c.estado === "lido" && l.inscrito && l.correcao && l.c.confianca !== "parecido" && !l.c.suspeito
      && !(l.c.revisar?.length) && (repetidos.get(l.inscrito.id) ?? 0) === 1)
    .map((l) => ({
      matricula_id: l.inscrito!.id, nome: l.inscrito!.nome, numero: l.inscrito!.protocolo.split("-").pop()!,
      respostas: l.c.respostas, acertos: l.correcao!.acertos, total: l.correcao!.total,
    })), [linhas, repetidos]);
  const lancadoDe = useMemo(() => new Map(lancados.map((l) => [l.matricula_id, l])), [lancados]);
  const cartaoPorInscrito = useMemo(() => {
    const m = new Map<string, Cartao>();
    for (const c of cartoes) if (c.inscritoId) m.set(c.inscritoId, c);
    return m;
  }, [cartoes]);

  const inscritosOrdenados = useMemo(
    () => [...(inscritos ?? [])].sort((a, b) =>
      (a.sala ?? 9999) - (b.sala ?? 9999) || a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })),
    [inscritos],
  );

  const salasDisponiveis = useMemo(
    () => [...new Set((inscritos ?? []).map((i) => i.sala).filter((s): s is number => s !== null))].sort((a, b) => a - b),
    [inscritos],
  );

  const temSemSala = useMemo(() => (inscritos ?? []).some((i) => i.sala === null), [inscritos]);

  const inscritosFiltrados = useMemo(() => {
    const termos = normalizarBusca(buscaAluno).trim().split(/\s+/).filter(Boolean);
    const filtrados = inscritosOrdenados.filter((i) => {
      if (salaFiltro === "sem_sala" && i.sala !== null) return false;
      if (salaFiltro !== "todas" && salaFiltro !== "sem_sala" && i.sala !== Number(salaFiltro)) return false;
      if (!termos.length) return true;
      const alvo = normalizarBusca(`${i.nome} ${i.protocolo} ${i.numero} ${i.sala ? `sala ${i.sala}` : ""}`);
      return termos.every((t) => alvo.includes(t));
    });
    return filtrados.slice(0, salaFiltro !== "todas" || termos.length ? 100 : 60);
  }, [inscritosOrdenados, buscaAluno, salaFiltro]);

  const selecionarAlunoManual = (aluno: Inscrito) => {
    const total = chave?.length || 50;
    const naFila = cartaoPorInscrito.get(aluno.id);
    const jaLancado = lancadoDe.get(aluno.id);
    const base = naFila?.respostas?.length
      ? respostasDe(naFila.respostas, total)
      : jaLancado?.respostas?.length
        ? respostasDe(jaLancado.respostas, total)
        : Array<Marca>(total).fill(null);
    setAlunoManual(aluno);
    setRespostasManuais(base);
  };

  const correcaoManual = useMemo(
    () => (chave && alunoManual ? corrigir(chave, respostasDe(respostasManuais, chave.length)) : null),
    [chave, alunoManual, respostasManuais],
  );

  const salvarCartaoManual = () => {
    if (!chave || !alunoManual) return;
    const respostas = respostasDe(respostasManuais, chave.length);
    const nota = corrigir(chave, respostas);
    setCartoes((cs) => {
      const existente = cs.find((c) => c.inscritoId === alunoManual.id);
      if (existente) {
        return cs.map((c) => (c.id === existente.id ? {
          ...c, estado: "lido", erro: undefined, suspeito: false, respostas, confianca: "nome", revisar: [], motivos: {},
          arquivo: c.arquivo === "Lançamento manual" ? c.arquivo : `${c.arquivo} (editado)`,
        } : c));
      }
      return [{
        id: `manual-${alunoManual.id}-${Date.now()}`,
        arquivo: "Lançamento manual",
        estado: "lido",
        nomeLido: alunoManual.nome,
        inscricaoLida: alunoManual.protocolo.split("-").pop() ?? String(alunoManual.numero),
        respostas,
        inscritoId: alunoManual.id,
        confianca: "nome",
        alternativas: [],
      }, ...cs];
    });
    toast({
      title: `Gabarito salvo — ${alunoManual.nome}`,
      description: `${nota.acertos}/${nota.total} acertos. Confira e lance em "3. Lançar notas".`,
    });
    setAlunoManual(null);
    setRespostasManuais([]);
    setBuscaAluno("");
  };

  // Lista do que ficou para analisar (para conferir no fim, mesmo longe da tela).
  const baixarPendencias = async () => {
    const XLSX = await import("xlsx");
    const pend = linhas.filter((l) => ["duvida", "erro"].includes(situacaoDe(l)));
    const motivo = (l: (typeof linhas)[number]) => {
      const { c, inscrito } = l;
      if (c.estado === "erro") return c.erro ?? "Erro na leitura";
      return [
        !inscrito ? "Aluno não identificado" : "",
        c.confianca === "parecido" ? "Nome parecido: conferir" : "",
        inscrito && (repetidos.get(inscrito.id) ?? 0) > 1 ? "Aluno em mais de um cartão" : "",
        c.suspeito ? "Foto suspeita" : "",
        c.revisar?.length ? `Questões para conferir: ${c.revisar.join(", ")}` : "",
        c.avisoNome ?? "",
      ].filter(Boolean).join(" · ");
    };
    const ws = XLSX.utils.json_to_sheet(pend.map((l) => ({
      Arquivo: l.c.arquivo,
      Situação: situacaoDe(l) === "erro" ? "Erro" : "Com dúvida",
      "Nome lido no cartão": l.c.nomeLido ?? "",
      "Sala lida": l.c.salaLida ?? "",
      "Aluno escolhido": l.inscrito?.nome ?? "",
      Motivo: motivo(l),
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Para analisar");
    XLSX.writeFile(wb, `simulado-etec-para-analisar-${hojeNaEscola()}.xlsx`);
  };

  // Ranking das notas já lançadas (as que estão no ar): geral e por sala da prova.
  const baixarRanking = async () => {
    if (!lancados.length) { toast({ title: "Nenhuma nota lançada ainda", description: "Lance as notas para gerar o ranking." }); return; }
    const XLSX = await import("xlsx");
    const ranking = rankingDeNotas(lancados.map((l) => ({
      id: l.matricula_id, nome: porId.get(l.matricula_id)?.nome ?? "Inscrição removida",
      sala: porId.get(l.matricula_id)?.sala ?? null, acertos: l.acertos, total: l.total,
    })));
    const linha = (r: (typeof ranking)[number], posicao: number | null) => ({
      "Posição": posicao ?? "",
      "Nº de inscrição": porId.get(r.id)?.protocolo.split("-").pop() ?? "",
      Nome: r.nome,
      "Sala da prova": r.sala ?? "",
      Acertos: r.acertos,
      Questões: r.total,
      "%": r.percentual,
      "Na plataforma": lancados.find((l) => l.matricula_id === r.id)?.perfil_id ? "Sim" : "Só no link",
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ranking.map((r) => linha(r, r.posicao))), "Ranking geral");
    const salas = [...new Set(ranking.map((r) => r.sala).filter((x): x is number => x !== null))].sort((a, b) => a - b);
    const porSala = salas.flatMap((sala) => ranking.filter((r) => r.sala === sala).map((r) => linha(r, r.posicaoNaSala)));
    if (porSala.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(porSala), "Por sala");
    XLSX.writeFile(wb, `simulado-etec-ranking-${hojeNaEscola()}.xlsx`);
  };

  const baixarExcel = async () => {
    const XLSX = await import("xlsx");
    const ordenadas = linhas.filter((l) => l.correcao).sort((a, b) => b.correcao!.acertos - a.correcao!.acertos);
    const ws = XLSX.utils.json_to_sheet(ordenadas.map((l) => linhaDoResultado({ nomeLido: l.c.nomeLido, inscrito: l.inscrito, correcao: l.correcao, respostas: l.c.respostas })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Resultados");
    if (chave) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([Object.fromEntries(chave.map((m, i) => [`Q${i + 1}`, m ?? "anulada"]))]), "Gabarito");
    XLSX.writeFile(wb, `simulado-etec-resultados-${hojeNaEscola()}.xlsx`);
  };

  if (!podeGerir) return <p className="p-8 text-center font-bold text-slate-500">Esta tela é da coordenação e da secretaria.</p>;

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-24 px-1 sm:px-0 overflow-x-hidden">
      <header>
        <Link href="/dashboard/secretary/matriculas" className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-orange-600">
          <ArrowLeft className="h-3.5 w-3.5" /> Simulado Etec
        </Link>
        <h1 className="text-2xl sm:text-3xl font-black italic tracking-tighter text-slate-900 dark:text-white mt-1">Correção de gabarito</h1>
        <p className="text-sm text-slate-500">Confira o gabarito certo e lance os cartões por foto ou pesquisando o aluno pelo nome.</p>
      </header>

      {/* 1. Gabarito */}
      <section className="rounded-3xl sm:rounded-[2rem] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-black">1. Gabarito certo {chave && <span className="text-sm font-bold text-slate-500">({chave.length} questões)</span>}</h2>
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            {!chave && (
              <Button variant="outline" onClick={() => setChave(Array<Marca>(50).fill(null))} className="h-11 w-full sm:w-auto rounded-xl font-black text-sm">
                <PenLine className="h-4 w-4 mr-2" /> Preencher à mão (50 questões)
              </Button>
            )}
            <label className="inline-flex items-center justify-center gap-2 h-11 w-full sm:w-auto px-4 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-black cursor-pointer">
              {lendoChave ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
              {chave ? "Trocar foto do gabarito" : "Enviar foto do gabarito"}
              <input type="file" accept="image/*" className="hidden" disabled={lendoChave}
                onChange={(e) => { enviarGabarito(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
        </div>
        {chave && (
          <>
            <p className="text-xs text-slate-500">Confira cada letra com o gabarito impresso. Toque para corrigir. &quot;Anulada&quot; conta certo para todos.</p>
            {revisarChave.length > 0 && (
              <AvisoDeConferencia
                questoes={revisarChave}
                texto="do gabarito estão destacadas: confira cada uma com o gabarito impresso. Os cartões só podem ser enviados depois."
                motivos={motivosChave}
                onLiberar={() => { setRevisarChave([]); setMotivosChave({}); }}
                rotuloLiberar="Conferi o gabarito"
              />
            )}
            <GradeDeRespostas valores={chave} revisar={revisarChave} motivos={motivosChave}
              onChange={(i, m) => {
                setChave((k) => k && k.map((x, j) => (j === i ? m : x)));
                setRevisarChave((r) => r.filter((q) => q !== i + 1));
              }}
              onConferir={(i) => setRevisarChave((r) => r.filter((q) => q !== i + 1))} opcaoVazia="Anulada" />
          </>
        )}
      </section>

      {/* 2. Cartões */}
      <section className={`rounded-3xl sm:rounded-[2rem] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm ${chave ? "" : "opacity-50"}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-black">2. Cartões dos alunos</h2>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full sm:w-auto">
            <Button variant="outline" onClick={baixarExcel} disabled={!linhas.some((l) => l.correcao)} className="h-11 rounded-xl font-black text-xs sm:text-sm">
              <Download className="h-4 w-4 mr-1.5 shrink-0" /> Baixar Excel
            </Button>
            <Button variant="outline" onClick={() => { if (confirm("Apagar todas as leituras desta tela?")) limparTudo(); }}
              disabled={!cartoes.length} className="h-11 rounded-xl font-black text-xs sm:text-sm text-red-600">
              <Trash2 className="h-4 w-4 mr-1.5 shrink-0" /> Limpar
            </Button>
          </div>
        </div>

        {/* Abas: Por foto | Pesquisar aluno */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => setAbaCartoes("foto")}
            className={`min-h-10 py-2 px-3 rounded-xl text-xs font-black inline-flex items-center justify-center gap-2 transition-all ${abaCartoes === "foto" ? "bg-white dark:bg-slate-900 text-orange-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
          >
            <Camera className="h-4 w-4 shrink-0" /> Corrigir por foto
          </button>
          <button
            type="button"
            onClick={() => setAbaCartoes("pesquisar")}
            className={`min-h-10 py-2 px-3 rounded-xl text-xs font-black inline-flex items-center justify-center gap-2 transition-all ${abaCartoes === "pesquisar" ? "bg-white dark:bg-slate-900 text-orange-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
          >
            <Search className="h-4 w-4 shrink-0" /> Pesquisar aluno e lançar gabarito
          </button>
        </div>

        {!chave && <p className="text-sm text-slate-500">Defina primeiro o gabarito certo (por foto ou à mão).</p>}

        {abaCartoes === "pesquisar" && chave && (
          <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 sm:p-4">
            {!alunoManual ? (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input
                      value={buscaAluno}
                      onChange={(e) => setBuscaAluno(e.target.value)}
                      placeholder="Pesquisar nome ou nº de inscrição..."
                      className="pl-10 h-11 w-full rounded-xl bg-white dark:bg-slate-900 font-medium"
                    />
                  </div>
                  <select
                    value={salaFiltro}
                    onChange={(e) => setSalaFiltro(e.target.value)}
                    aria-label="Filtrar por sala"
                    className="h-11 w-full sm:w-44 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-bold"
                  >
                    <option value="todas">Todas as salas</option>
                    {salasDisponiveis.map((s) => (
                      <option key={s} value={String(s)}>Sala {s}</option>
                    ))}
                    {temSemSala && <option value="sem_sala">Sem sala</option>}
                  </select>
                </div>
                {!inscritos ? (
                  <p className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando alunos inscritos...</p>
                ) : (
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    {inscritosFiltrados.map((aluno) => {
                      const naFila = cartaoPorInscrito.get(aluno.id);
                      const jaLancado = lancadoDe.get(aluno.id);
                      const notaFila = naFila ? corrigir(chave, naFila.respostas) : null;
                      return (
                        <button
                          key={aluno.id}
                          type="button"
                          onClick={() => selecionarAlunoManual(aluno)}
                          className="w-full px-3 sm:px-4 py-3 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 hover:bg-orange-50 dark:hover:bg-orange-500/10 transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-black text-slate-900 dark:text-white break-words">{aluno.nome}</p>
                            <p className="text-xs text-slate-500">
                              nº {aluno.protocolo.split("-").pop()}{aluno.sala ? ` · Sala ${aluno.sala}` : ""}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold shrink-0">
                            {notaFila && (
                              <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800">
                                Na fila: {notaFila.acertos}/{notaFila.total}
                              </span>
                            )}
                            {jaLancado && (
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800">
                                Lançada: {jaLancado.acertos}/{jaLancado.total}
                              </span>
                            )}
                            <span className="text-orange-600 font-black">Lançar →</span>
                          </div>
                        </button>
                      );
                    })}
                    {inscritosFiltrados.length === 0 && (
                      <p className="p-4 text-sm text-slate-500 text-center">Nenhum inscrito encontrado para &ldquo;{buscaAluno}&rdquo;.</p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start sm:items-center justify-between gap-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 sm:p-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">Aluno selecionado</p>
                    <p className="text-base font-black text-slate-900 dark:text-white break-words">{alunoManual.nome}</p>
                    <p className="text-xs text-slate-500">
                      nº {alunoManual.protocolo.split("-").pop()}{alunoManual.sala ? ` · Sala ${alunoManual.sala}` : ""}
                    </p>
                  </div>
                  {correcaoManual && (
                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">Acertos</p>
                      <p className="text-2xl font-black tabular-nums text-orange-600">
                        {correcaoManual.acertos}<span className="text-sm text-slate-400">/{correcaoManual.total}</span>
                      </p>
                    </div>
                  )}
                </div>

                <GradeManualRapida
                  chave={chave}
                  valores={respostasManuais}
                  onChange={(i, m) => setRespostasManuais((prev) => prev.map((x, j) => (j === i ? m : x)))}
                />

                <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-1">
                  <Button variant="outline" type="button" onClick={() => setRespostasManuais(Array<Marca>(chave.length).fill(null))} className="h-10 w-full sm:w-auto rounded-xl text-xs font-black">
                    Limpar respostas
                  </Button>
                  <div className="flex flex-col-reverse sm:flex-row gap-2 w-full sm:w-auto">
                    <Button variant="outline" type="button" onClick={() => { setAlunoManual(null); setRespostasManuais([]); }} className="h-10 w-full sm:w-auto rounded-xl text-xs font-black">
                      Trocar aluno
                    </Button>
                    <Button type="button" onClick={salvarCartaoManual} className="h-11 sm:h-10 w-full sm:w-auto rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-black px-5">
                      <Save className="h-4 w-4 mr-2" /> Salvar gabarito do aluno
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {abaCartoes === "foto" && (() => {
          const pode = !!chave && !!inscritos && !revisarChave.length;
          const botao = (ativo: boolean) => `inline-flex items-center justify-center gap-2 h-11 w-full sm:w-auto shrink-0 px-4 rounded-xl text-sm font-black ${ativo ? "cursor-pointer" : "bg-slate-300 text-white cursor-not-allowed"}`;
          return (
            <div
              onDragOver={(e) => { if (!pode) return; e.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={async (e) => { e.preventDefault(); setArrastando(false); if (pode) enviarCartoes(await arquivosArrastados(e.dataTransfer)); }}
              className={`rounded-2xl border-2 border-dashed p-3 sm:p-4 space-y-3 transition-colors ${arrastando ? "border-orange-500 bg-orange-50 dark:bg-orange-500/10" : "border-slate-200 dark:border-slate-700"}`}
            >
              <div className="text-xs text-slate-500 space-y-1">
                <p><b className="text-slate-700 dark:text-slate-200">Mande a pasta inteira</b> (ou arraste a pasta para cá): a plataforma corrige todos os cartões sozinha, 4 de cada vez. Questão que o aluno deixou em branco fica em branco. O que tiver dúvida (duas marcadas, lápis fraco, aluno não achado) fica separado em &ldquo;Com dúvida&rdquo;, com a foto do lado para conferir.</p>
                <p className="font-bold text-slate-600 dark:text-slate-300">Para a foto: folha inteira no quadro, as duas tabelas aparecendo de ponta a ponta, sem dedo nem sombra forte por cima. Torta ou de lado tudo bem.</p>
              </div>
              {revisarChave.length > 0 && <p className="text-xs font-bold text-amber-700">Confira as questões destacadas do gabarito primeiro.</p>}
              <div className="flex flex-col sm:flex-row gap-2">
                <label className={`${botao(pode)} ${pode ? "bg-orange-500 hover:bg-orange-600 text-white" : ""}`}>
                  <FolderOpen className="h-4 w-4" /> Enviar pasta de cartões
                  <input type="file" multiple className="hidden" disabled={!pode}
                    {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                    onChange={(e) => { enviarCartoes(e.target.files); e.target.value = ""; }} />
                </label>
                <label className={`${botao(pode)} ${pode ? "border border-orange-300 text-orange-700 hover:bg-orange-50" : ""}`}>
                  <Camera className="h-4 w-4" /> Escolher fotos
                  <input type="file" accept="image/*" multiple className="hidden" disabled={!pode}
                    onChange={(e) => { enviarCartoes(e.target.files); e.target.value = ""; }} />
                </label>
              </div>
            </div>
          );
        })()}

        {resumo.total > 0 && (
          <div className="space-y-2">
            {resumo.lendo > 0 && (
              <div>
                <div className="flex justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" /> Corrigindo… faltam {resumo.lendo}</span>
                  <span className="tabular-nums">{resumo.total - resumo.lendo}/{resumo.total}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-orange-500 transition-all" style={{ width: `${Math.round(((resumo.total - resumo.lendo) / resumo.total) * 100)}%` }} />
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {([
                ["todos", `Todos (${resumo.total})`, "slate"],
                ["duvida", `Com dúvida (${resumo.conferir})`, "amber"],
                ["pronto", `Prontos (${resumo.pronto})`, "emerald"],
                ["erro", `Com erro (${resumo.erro})`, "red"],
                ...(resumo.lendo ? [["lendo", `Lendo (${resumo.lendo})`, "slate"]] : []),
              ] as [typeof pilha, string, string][]).map(([k, rotulo, cor]) => (
                <button key={k} type="button" onClick={() => setPilha(k)}
                  className={`h-9 px-3 rounded-full text-xs font-black border transition-colors ${pilha === k
                    ? cor === "amber" ? "bg-amber-500 border-amber-500 text-white" : cor === "emerald" ? "bg-emerald-600 border-emerald-600 text-white" : cor === "red" ? "bg-red-500 border-red-500 text-white" : "bg-slate-800 border-slate-800 text-white"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"}`}>
                  {rotulo}
                </button>
              ))}
              {resumo.conferir + resumo.erro > 0 && (
                <button type="button" onClick={baixarPendencias}
                  className="h-9 px-3 rounded-full text-xs font-black border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                  <Download className="h-3.5 w-3.5" /> Baixar lista para analisar ({resumo.conferir + resumo.erro})
                </button>
              )}
              {resumo.erro > 0 && cartoes.some((c) => c.estado === "erro" && (copias.current.has(c.id) || arquivos.current.has(c.id))) && (
                <button type="button" onClick={tentarDeNovo} className="h-9 px-3 rounded-full text-xs font-black border border-red-300 text-red-700 inline-flex items-center gap-1">
                  <RotateCcw className="h-3.5 w-3.5" /> Tentar de novo os com erro
                </button>
              )}
            </div>
            {pilha === "duvida" && resumo.conferir > 0 && (
              <p className="text-xs text-slate-500">Abra cada cartão em <b>Respostas</b>: a foto aparece ao lado e as questões duvidosas ficam destacadas. Confirmou, ele vai para &ldquo;Prontos&rdquo;.</p>
            )}
            {pilha !== "todos" && !linhasVisiveis.length && <p className="text-sm text-slate-500 py-2">Nada aqui.</p>}
          </div>
        )}

        {cartoes.some((c) => c.avisoNome) && (
          <p className="mb-3 rounded-xl border border-red-200 bg-red-50 text-red-700 p-3 text-xs font-bold">
            A leitura dos nomes está fora do ar: {cartoes.find((c) => c.avisoNome)?.avisoNome} Use <span className="underline">Ver foto</span> para ler o nome e escolha o aluno na lista.
          </p>
        )}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {linhasVisiveis.map(({ c, inscrito, correcao }) => {
            const repetido = inscrito && (repetidos.get(inscrito.id) ?? 0) > 1;
            const termoCard = normalizarBusca(filtroCard[c.id]).trim();
            const baseOpcoes = [...c.alternativas.map((id) => porId.get(id)).filter(Boolean) as Inscrito[],
              ...inscritosOrdenados.filter((i) => !c.alternativas.includes(i.id))];
            const opcoes = termoCard
              ? baseOpcoes.filter((i) => normalizarBusca(`${i.nome} ${i.protocolo} ${i.sala ?? ""}`).includes(termoCard))
              : baseOpcoes;
            return (
              <li key={c.id} className="py-3 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <span className="w-6 shrink-0 pt-0.5 sm:pt-0">
                      {c.estado === "lendo" ? <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
                        : c.estado === "erro" ? <XCircle className="h-5 w-5 text-red-500" />
                        : !inscrito || c.confianca === "parecido" || c.suspeito || repetido || (c.revisar?.length ?? 0) > 0 ? <AlertTriangle className="h-5 w-5 text-amber-500" />
                        : <CheckCircle2 className="h-5 w-5 text-emerald-500" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-slate-500 truncate">{c.arquivo}{c.nomeLido ? ` · lido: “${c.nomeLido}”` : ""}{c.inscricaoLida ? ` · nº ${c.inscricaoLida}` : ""}</p>
                      {c.estado === "lido" ? (
                        <div className="mt-1 space-y-1 w-full sm:max-w-md min-w-0">
                          {(!inscrito || c.confianca === "parecido") && (
                            <Input
                              value={filtroCard[c.id] ?? ""}
                              onChange={(e) => setFiltroCard((prev) => ({ ...prev, [c.id]: e.target.value }))}
                              placeholder="Filtrar lista por nome ou nº..."
                              className="h-8 text-xs rounded-lg w-full"
                            />
                          )}
                          <select
                            value={c.inscritoId ?? ""} onChange={(e) => atualizar(c.id, { inscritoId: e.target.value || null, confianca: e.target.value ? "nome" : "nenhum" })}
                            className="w-full max-w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-sm font-bold"
                            aria-label="Aluno deste cartão"
                          >
                            <option value="">— Não achei: escolher o aluno —</option>
                            {opcoes.map((i) => <option key={i.id} value={i.id}>{i.nome} · nº {i.protocolo.split("-").pop()}{i.sala ? ` · sala ${i.sala}` : ""}</option>)}
                          </select>
                        </div>
                      ) : c.estado === "erro" ? <p className="text-sm font-bold text-red-600">{c.erro}</p> : <p className="text-sm text-slate-500">Lendo a foto…</p>}
                      {c.estado === "lido" && (c.confianca === "parecido" || repetido || c.erro || c.suspeito || (c.avisoNome && !c.inscritoId)) && (
                        <p className={`text-xs font-bold mt-1 break-words ${c.suspeito ? "text-red-600" : "text-amber-700"}`}>
                          {repetido ? "Este aluno aparece em mais de um cartão. " : ""}{c.confianca === "parecido" ? "Nome parecido: confira. " : ""}{c.avisoNome && !c.inscritoId ? `${c.avisoNome} ` : ""}{c.erro ?? ""}
                          {c.confianca === "parecido" && inscrito && (
                            <button type="button" onClick={() => atualizar(c.id, { confianca: "nome" })} className="ml-1 underline underline-offset-2 text-emerald-700">
                              É este aluno mesmo
                            </button>
                          )}
                          {c.suspeito && (
                            <button type="button" onClick={() => atualizar(c.id, { suspeito: false, erro: undefined })} className="ml-1.5 underline underline-offset-2 text-emerald-700">
                              Já conferi, liberar
                            </button>
                          )}
                        </p>
                      )}
                      {c.estado === "lido" && !c.suspeito && (c.revisar?.length ?? 0) > 0 && (
                        <div className="mt-1.5">
                          <AvisoDeConferencia
                            questoes={c.revisar!}
                            texto="para conferir na foto (destacadas em Respostas). O cartão só entra no lançamento depois."
                            onAbrir={() => setAberto(c.id)}
                            motivos={c.motivos}
                            onLiberar={() => atualizar(c.id, { revisar: [], motivos: {} })}
                            rotuloLiberar="Conferi todas"
                          />
                        </div>
                      )}
                      {inscrito && correcao && lancadoDe.has(inscrito.id) && (
                        <p className="text-xs font-bold text-emerald-700 mt-0.5">
                          {lancadoDe.get(inscrito.id)!.acertos === correcao.acertos
                            ? "Nota já lançada."
                            : `Lançada com ${lancadoDe.get(inscrito.id)!.acertos}/${lancadoDe.get(inscrito.id)!.total}: lance de novo para atualizar.`}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-2 pl-9 sm:pl-0 shrink-0">
                    {correcao && <span className="text-xl font-black tabular-nums">{correcao.acertos}<span className="text-sm text-slate-400">/{correcao.total}</span></span>}
                    {(c.estado === "lido" || c.estado === "erro") && (copias.current.has(c.id) || arquivos.current.has(c.id)) && (
                      <button type="button" onClick={() => { setFotoAmpliada(false); setFotoGrande(c.id); }}
                        className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1">
                        <ImageIcon className="h-3.5 w-3.5" /> Ver foto
                      </button>
                    )}
                    {c.estado === "lido" && (
                      <button type="button" onClick={() => setAberto(aberto === c.id ? null : c.id)} className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1">
                        Respostas <ChevronDown className={`h-3.5 w-3.5 transition-transform ${aberto === c.id ? "rotate-180" : ""}`} />
                      </button>
                    )}
                    {c.estado === "erro" && (
                      <button type="button" onClick={() => tirarCartao(c.id)} className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-bold inline-flex items-center gap-1">
                        <Trash2 className="h-3.5 w-3.5" /> Tirar da lista
                      </button>
                    )}
                  </div>
                </div>
                {aberto === c.id && chave && correcao && (
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start">
                    {previas[c.id] ? (
                      <a href={previas[c.id]} target="_blank" rel="noreferrer" title="Abrir a foto em tamanho real"
                        className="block rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 lg:sticky lg:top-20">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={previas[c.id]} alt={`Foto do cartão ${c.arquivo}`} className="w-full max-h-[70dvh] object-contain" />
                      </a>
                    ) : (
                      <p className="text-xs text-slate-500 inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-200 p-3">
                        <ImageIcon className="h-4 w-4 shrink-0" /> A foto não fica guardada depois de recarregar a página. Confira no arquivo {c.arquivo}.
                      </p>
                    )}
                    <GradeDeRespostas valores={c.respostas} correcao={correcao} revisar={c.revisar} motivos={c.motivos}
                      onChange={(i, m) => atualizar(c.id, {
                        respostas: c.respostas.map((x, j) => (j === i ? m : x)),
                        revisar: (c.revisar ?? []).filter((q) => q !== i + 1),
                      })}
                      onConferir={(i) => atualizar(c.id, { revisar: (c.revisar ?? []).filter((q) => q !== i + 1) })} opcaoVazia="Branco" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {fotoGrande && (() => {
        const c = cartoes.find((x) => x.id === fotoGrande);
        const url = previas[fotoGrande];
        return (
          <div className="fixed inset-0 z-[100] bg-black/85 flex flex-col" role="dialog" aria-label="Foto do cartão" onClick={() => setFotoGrande(null)}>
            <div className="flex items-center justify-between gap-3 p-3 text-white" onClick={(e) => e.stopPropagation()}>
              <p className="text-sm font-bold break-words min-w-0">
                {c?.nomeLido ? <>Nome lido: <span className="text-orange-300">{c.nomeLido}</span></> : "Nome não lido pela IA"}
                <span className="block text-xs font-normal text-white/60 truncate">{c?.arquivo}</span>
              </p>
              <button type="button" onClick={() => setFotoGrande(null)} className="h-9 px-4 rounded-lg bg-white/15 text-sm font-bold shrink-0">Fechar</button>
            </div>
            <div className="flex-1 overflow-auto p-2" onClick={(e) => e.stopPropagation()}>
              {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={`Foto do cartão ${c?.arquivo ?? ""}`} onClick={() => setFotoAmpliada((v) => !v)}
                  className={fotoAmpliada ? "max-w-none w-[220%] sm:w-[160%] cursor-zoom-out" : "mx-auto max-h-full max-w-full object-contain cursor-zoom-in"} />
              ) : (
                <p className="text-sm text-white/80 p-4">A foto não está mais nesta aba (recarregar a página apaga as fotos). Confira no arquivo {c?.arquivo}.</p>
              )}
            </div>
            <p className="text-center text-[11px] text-white/60 pb-2">Toque na foto para ampliar ou reduzir</p>
          </div>
        );
      })()}

      <LancarNotas
        chave={chave} prontos={prontos} lancados={lancados} faltaMigration={faltaMigration}
        foraDoLancamento={linhas.filter((l) => l.c.estado !== "lendo").length - prontos.length}
        nomeDe={(id) => porId.get(id)?.nome ?? "Inscrição removida"}
        onMudou={carregarLancados}
        onBaixarRanking={baixarRanking}
      />
    </div>
  );
}

function GradeManualRapida({ chave, valores, onChange }: {
  chave: Marca[]; valores: Marca[]; onChange: (i: number, m: Marca) => void;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
      {chave.map((gab, i) => {
        const atual = valores[i] ?? null;
        const anuladaNoGab = gab === null || gab === "*";
        const certa = atual !== null && !anuladaNoGab && atual === gab;
        const errada = atual !== null && !anuladaNoGab && atual !== gab;
        const fundo = certa
          ? "border-emerald-300 bg-emerald-50 dark:bg-emerald-500/10"
          : errada
            ? "border-red-300 bg-red-50 dark:bg-red-500/10"
            : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900";
        return (
          <div key={i} className={`rounded-xl border p-2.5 sm:p-2 space-y-1.5 ${fundo}`}>
            <div className="flex items-center justify-between text-[11px] sm:text-[10px] font-black text-slate-500">
              <span>Q{i + 1}</span>
              <span className="text-slate-400">{anuladaNoGab ? "Anul." : `Gab: ${gab}`}</span>
            </div>
            <div className="flex gap-1">
              {LETRAS.map((letra) => (
                <button
                  key={letra}
                  type="button"
                  onClick={() => onChange(i, atual === letra ? null : letra)}
                  className={`flex-1 min-w-0 h-9 sm:h-7 rounded-lg sm:rounded-md text-xs sm:text-[11px] font-black transition-all ${atual === letra
                    ? certa
                      ? "bg-emerald-600 text-white shadow-sm"
                      : errada
                        ? "bg-red-500 text-white shadow-sm"
                        : "bg-orange-500 text-white shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"}`}
                >
                  {letra}
                </button>
              ))}
              <button
                type="button"
                title="Duas ou mais marcadas (anulada)"
                onClick={() => onChange(i, atual === "*" ? null : "*")}
                className={`px-2 sm:px-1.5 h-9 sm:h-7 rounded-lg sm:rounded-md text-[11px] sm:text-[10px] font-black transition-all shrink-0 ${atual === "*"
                  ? "bg-amber-500 text-white shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-400 hover:bg-slate-200"}`}
              >
                2+
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Faixa de "questões para conferir" (cartão ou gabarito). */
function AvisoDeConferencia({ questoes, texto, onAbrir, onLiberar, rotuloLiberar, motivos }: {
  questoes: number[]; texto: string; onAbrir?: () => void; onLiberar: () => void; rotuloLiberar: string;
  motivos?: Record<number, string>;
}) {
  const lista = questoes.slice(0, 15).join(", ") + (questoes.length > 15 ? "…" : "");
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 break-words">
      {questoes.length === 1 ? "A questão" : `${questoes.length} questões`} <span className="tabular-nums">({lista})</span> {texto}
      <span className="inline-flex flex-wrap gap-x-3 gap-y-1 ml-1">
        {onAbrir && <button type="button" onClick={onAbrir} className="underline underline-offset-2">Ver as questões</button>}
        <button type="button" onClick={() => { if (confirm("Você conferiu na foto cada questão destacada?")) onLiberar(); }}
          className="underline underline-offset-2 text-emerald-700 dark:text-emerald-400">{rotuloLiberar}</button>
      </span>
      {motivos && (
        <ul className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 font-semibold text-amber-900/80 dark:text-amber-100/80">
          {questoes.slice(0, 10).map((q) => <li key={q}>Q{q}: {motivos[q] ?? "conferir"}</li>)}
          {questoes.length > 10 && <li>e mais {questoes.length - 10}…</li>}
        </ul>
      )}
    </div>
  );
}

function GradeDeRespostas({ valores, onChange, correcao, opcaoVazia, revisar, motivos, onConferir }: {
  valores: Marca[]; onChange: (i: number, m: Marca) => void; correcao?: Correcao; opcaoVazia: string;
  revisar?: number[]; motivos?: Record<number, string>;
  /** Questão conferida sem mudar a letra (tira o destaque). */
  onConferir?: (i: number) => void;
}) {
  const pendente = new Set(revisar ?? []);
  const cor = (i: number) => {
    const r = correcao?.porQuestao[i];
    return r === "certa" ? "border-emerald-300 bg-emerald-50 dark:bg-emerald-500/10" : r === "errada" ? "border-red-300 bg-red-50 dark:bg-red-500/10"
      : r ? "border-amber-300 bg-amber-50 dark:bg-amber-500/10" : "border-slate-200 dark:border-slate-700";
  };
  return (
    <div className="grid grid-cols-4 min-[400px]:grid-cols-5 sm:grid-cols-10 gap-1.5">
      {valores.map((m, i) => (
        <label key={i} title={pendente.has(i + 1) ? motivos?.[i + 1] ?? "Conferir" : undefined}
          className={`rounded-lg border px-1.5 py-1 text-center ${pendente.has(i + 1) ? "border-amber-500 ring-2 ring-amber-400 bg-amber-50 dark:bg-amber-500/15" : cor(i)}`}>
          <span className={`block text-[10px] font-bold ${pendente.has(i + 1) ? "text-amber-700" : "text-slate-500"}`}>{i + 1}{pendente.has(i + 1) ? " ?" : ""}</span>
          <select value={m ?? ""} onChange={(e) => onChange(i, (e.target.value || null) as Marca)}
            className="w-full bg-transparent text-sm font-black text-center" aria-label={`Questão ${i + 1}`}>
            <option value="">{opcaoVazia === "Anulada" ? "Anul." : "—"}</option>
            {LETRAS.map((l) => <option key={l} value={l}>{l}</option>)}
            <option value="*">2+</option>
          </select>
          {pendente.has(i + 1) && onConferir && (
            <button type="button" onClick={(e) => { e.preventDefault(); onConferir(i); }}
              className="mt-0.5 w-full rounded bg-amber-500 text-white text-[10px] font-black leading-5">Ok</button>
          )}
        </label>
      ))}
    </div>
  );
}
