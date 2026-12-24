import { NextResponse } from "next/server";
import { exigirAdmin } from "@/lib/server-auth";
import { supabaseServico } from "@/lib/matricula-servidor";
import { EDICAO_ATUAL, ehDataISO, hojeEmBrasilia, lerCortes, lerCortesAnuais, lerOfertas, type ErroDeLinha } from "@/lib/sisu";

/**
 * SISU: importação feita pela secretaria (só admin/staff).
 *
 * GET  → o que já está guardado (para a tela mostrar "último corte: 20/01").
 * POST { acao: "ofertas", texto }         → cursos e pesos (cria ou atualiza pelo código).
 * POST { acao: "cortes", texto, data? }   → notas de corte do dia (`data` padrão = hoje em Brasília).
 * POST { acao: "cortes_anuais", texto }   → corte FINAL de cada edição, para a tendência de anos.
 *
 * A planilha pode trazer as colunas opcionais `fonte` e `coletado_em` (e `pesos_de_edicao` nos cursos):
 * quando trazem, são gravadas junto; quando não, nada disso é enviado ao banco (a importação antiga segue valendo).
 *
 * O servidor refaz a leitura da planilha com as mesmas funções da prévia da tela
 * (`lerOfertas`/`lerCortes`): nada que o navegador já "tratou" é gravado como veio.
 * Linha com problema é recusada com o motivo e as boas seguem — numa planilha de
 * milhares de linhas, uma vírgula fora do lugar não pode derrubar o dia inteiro.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TAMANHO_MAXIMO = 4_000_000; // caracteres
const LOTE = 500;
const ERROS_NA_RESPOSTA = 60;

const semTabela = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205");
const FALTA_MIGRATION = "Falta aplicar a atualização do banco do SISU. Avise o suporte.";

type Servico = NonNullable<ReturnType<typeof supabaseServico>>;
/** código do SISU → id da oferta desta edição (em lotes: `.in()` com milhares de códigos estoura o limite de URL). */
async function idsDasOfertas(supa: Servico, codigos: string[]): Promise<{ idDe: Map<string, string>; erro?: { status: number; mensagem: string } }> {
  const idDe = new Map<string, string>();
  for (let i = 0; i < codigos.length; i += 150) {
    const { data: achados, error } = await supa.from("sisu_ofertas").select("id, codigo")
      .eq("edicao", EDICAO_ATUAL).in("codigo", codigos.slice(i, i + 150));
    if (semTabela(error)) return { idDe, erro: { status: 503, mensagem: FALTA_MIGRATION } };
    if (error) return { idDe, erro: { status: 500, mensagem: "Não consegui conferir os cursos." } };
    for (const o of achados ?? []) idDe.set(o.codigo, o.id);
  }
  return { idDe };
}

const resumirErros = (erros: ErroDeLinha[]) => ({ total: erros.length, primeiros: erros.slice(0, ERROS_NA_RESPOSTA) });

export async function GET() {
  const gate = await exigirAdmin();
  if (gate.negado) return gate.negado;
  const supa = supabaseServico();
  if (!supa) return NextResponse.json({ error: "Servidor sem acesso ao banco." }, { status: 500 });

  const ofertas = await supa.from("sisu_ofertas").select("id", { count: "exact", head: true }).eq("edicao", EDICAO_ATUAL);
  if (semTabela(ofertas.error)) return NextResponse.json({ error: FALTA_MIGRATION, semMigration: true }, { status: 503 });
  if (ofertas.error) return NextResponse.json({ error: "Não consegui ler os cursos." }, { status: 500 });

  const ultimo = await supa.from("sisu_cortes_atuais").select("data").order("data", { ascending: false }).limit(1);
  const ultimaData: string | null = ultimo.data?.[0]?.data ?? null;
  let cortesNaUltimaData = 0;
  if (ultimaData) {
    const r = await supa.from("sisu_cortes").select("oferta_id", { count: "exact", head: true }).eq("data", ultimaData);
    cortesNaUltimaData = r.count ?? 0;
  }
  return NextResponse.json({ edicao: EDICAO_ATUAL, ofertas: ofertas.count ?? 0, ultimaData, cortesNaUltimaData });
}

export async function POST(req: Request) {
  const gate = await exigirAdmin();
  if (gate.negado) return gate.negado;
  const supa = supabaseServico();
  if (!supa) return NextResponse.json({ error: "Servidor sem acesso ao banco." }, { status: 500 });

  let corpo: { acao?: unknown; texto?: unknown; data?: unknown };
  try { corpo = await req.json(); } catch { return NextResponse.json({ error: "Pedido inválido." }, { status: 400 }); }
  const texto = typeof corpo.texto === "string" ? corpo.texto : "";
  if (!texto.trim()) return NextResponse.json({ error: "Cole a planilha antes de enviar." }, { status: 400 });
  if (texto.length > TAMANHO_MAXIMO) return NextResponse.json({ error: "A planilha é grande demais. Divida em partes." }, { status: 413 });

  if (corpo.acao === "ofertas") {
    const lido = lerOfertas(texto);
    if (lido.faltando.length) return NextResponse.json({ error: `Faltam colunas: ${lido.faltando.join(", ")}.` }, { status: 400 });
    const agora = new Date().toISOString();
    let gravadas = 0;
    for (let i = 0; i < lido.ofertas.length; i += LOTE) {
      const linhas = lido.ofertas.slice(i, i + LOTE).map((o) => ({
        edicao: EDICAO_ATUAL, codigo: o.codigo, instituicao: o.instituicao, sigla: o.sigla, uf: o.uf, municipio: o.municipio,
        curso: o.curso, grau: o.grau, turno: o.turno,
        peso_ling: o.pesos.ling, peso_ch: o.pesos.ch, peso_cn: o.pesos.cn, peso_mat: o.pesos.mat, peso_red: o.pesos.red,
        bonus_pct: o.bonus_pct,
        min_ling: o.minimos.ling, min_ch: o.minimos.ch, min_cn: o.minimos.cn, min_mat: o.minimos.mat, min_red: o.minimos.red,
        busca: o.busca, atualizado_em: agora,
        ...(lido.procedencia ? { fonte: o.fonte, coletado_em: o.coletado_em, pesos_de_edicao: o.pesos_de_edicao } : {}),
      }));
      const { error } = await supa.from("sisu_ofertas").upsert(linhas, { onConflict: "edicao,codigo" });
      if (semTabela(error)) return NextResponse.json({ error: FALTA_MIGRATION }, { status: 503 });
      if (error) return NextResponse.json({ error: "Não deu para gravar os cursos.", gravadas }, { status: 500 });
      gravadas += linhas.length;
    }
    return NextResponse.json({ ok: true, gravadas, erros: resumirErros(lido.erros) });
  }

  if (corpo.acao === "cortes") {
    const hoje = hojeEmBrasilia();
    const data = corpo.data === undefined || corpo.data === "" ? hoje : corpo.data;
    if (!ehDataISO(data)) return NextResponse.json({ error: "Data inválida." }, { status: 400 });
    const lido = lerCortes(texto, data, hoje);
    if (lido.faltando.length) return NextResponse.json({ error: `Faltam colunas: ${lido.faltando.join(", ")}.` }, { status: 400 });

    const { idDe, erro: erroIds } = await idsDasOfertas(supa, [...new Set(lido.cortes.map((c) => c.codigo))]);
    if (erroIds) return NextResponse.json({ error: erroIds.mensagem }, { status: erroIds.status });

    const erros = [...lido.erros];
    const linhas = [];
    for (const c of lido.cortes) {
      const id = idDe.get(c.codigo);
      if (!id) { erros.push({ linha: c.linha, motivo: `O curso ${c.codigo} não está cadastrado. Importe os cursos primeiro.` }); continue; }
      linhas.push({
        oferta_id: id, modalidade: c.modalidade, data: c.data, nota_corte: c.nota_corte, vagas: c.vagas, lancado_por: gate.user.id,
        ...(lido.procedencia ? { fonte: c.fonte, coletado_em: c.coletado_em } : {}),
      });
    }
    let gravadas = 0;
    for (let i = 0; i < linhas.length; i += LOTE) {
      const lote = linhas.slice(i, i + LOTE);
      const { error } = await supa.from("sisu_cortes").upsert(lote, { onConflict: "oferta_id,modalidade,data" });
      if (semTabela(error)) return NextResponse.json({ error: FALTA_MIGRATION }, { status: 503 });
      if (error) return NextResponse.json({ error: "Não deu para gravar as notas de corte.", gravadas }, { status: 500 });
      gravadas += lote.length;
    }
    return NextResponse.json({ ok: true, gravadas, data, erros: resumirErros(erros) });
  }

  if (corpo.acao === "cortes_anuais") {
    const lido = lerCortesAnuais(texto, hojeEmBrasilia());
    if (lido.faltando.length) return NextResponse.json({ error: `Faltam colunas: ${lido.faltando.join(", ")}.` }, { status: 400 });
    const { idDe, erro: erroIds } = await idsDasOfertas(supa, [...new Set(lido.cortes.map((c) => c.codigo))]);
    if (erroIds) return NextResponse.json({ error: erroIds.mensagem }, { status: erroIds.status });

    const erros = [...lido.erros];
    const linhas = [];
    for (const c of lido.cortes) {
      const id = idDe.get(c.codigo);
      if (!id) { erros.push({ linha: c.linha, motivo: `O curso ${c.codigo} não está cadastrado. Importe os cursos primeiro.` }); continue; }
      linhas.push({
        oferta_id: id, ano: c.ano, modalidade: c.modalidade, nota_corte: c.nota_corte, vagas: c.vagas,
        ...(lido.procedencia ? { fonte: c.fonte, coletado_em: c.coletado_em } : {}),
      });
    }
    let gravadas = 0;
    for (let i = 0; i < linhas.length; i += LOTE) {
      const lote = linhas.slice(i, i + LOTE);
      const { error } = await supa.from("sisu_cortes_anuais").upsert(lote, { onConflict: "oferta_id,modalidade,ano" });
      if (semTabela(error)) return NextResponse.json({ error: FALTA_MIGRATION }, { status: 503 });
      if (error) return NextResponse.json({ error: "Não deu para gravar os cortes dos anos anteriores.", gravadas }, { status: 500 });
      gravadas += lote.length;
    }
    return NextResponse.json({ ok: true, gravadas, erros: resumirErros(erros) });
  }

  return NextResponse.json({ error: "Ação desconhecida." }, { status: 400 });
}
