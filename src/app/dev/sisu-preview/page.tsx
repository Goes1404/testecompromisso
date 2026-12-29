"use client";

/**
 * Previa do Meu SISU com dados de exemplo, sem login.
 * `/dev/sisu-preview?tela=notas|vazio|sem-cursos|acertos|comparar`
 * (`?hoje=2027-01-20` simula outro dia no calendário de prazos)
 *
 * Só existe fora de produção. Os cursos, pesos e cortes são de verdade (SISU 2026, coletados
 * para a carga de SP); as notas do aluno são inventadas. Serve para ver a tela no celular
 * (360 px) e no computador antes de publicar.
 */
import { notFound, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { sugestoesDeCurso } from "@/lib/sisu";
import { MeuSisuView, formularioVazio, minimosDe, pesosDe, type CorteAtual, type LinhaDoCurso, type Oferta } from "@/components/sisu/MeuSisuView";
import { useCoordenadasDosMunicipios } from "@/components/sisu/useCoordenadasDosMunicipios";
import { estimarNotas, estimativaParaCurso, infoDeAcertosDoForm, type ModoDeAcertos, type TabelaDeAcertos } from "@/lib/sisu-estimativa";
import { AREAS, hojeEmBrasilia, melhorEdicao, notaValida, palavrasDaBusca, situacao, type Area, type NotasDoAno, type Notas, type PontoAnual, type PontoDoCorte } from "@/lib/sisu";

const base = { bonus_pct: 0, min_ling: null, min_ch: null, min_cn: null, min_mat: null, min_red: null };
const OFERTAS: Oferta[] = [
  { ...base, id: "o1", codigo: "ms-3288", instituicao: "Fundação Universidade Federal do ABC", sigla: "UFABC", uf: "SP", municipio: "Santo André", curso: "Interdisciplinar em Ciência e Tecnologia", grau: "Bacharelado", turno: "Noturno", peso_ling: 1, peso_ch: 1, peso_cn: 1.5, peso_mat: 1.5, peso_red: 1.5, min_ling: 450, min_ch: 450, min_cn: 450, min_mat: 450, min_red: 500 },
  { ...base, id: "o2", codigo: "ms-183", instituicao: "Universidade Federal de São Carlos", sigla: "UFSCAR", uf: "SP", municipio: "São Carlos", curso: "Ciência da Computação", grau: "Bacharelado", turno: "Integral", peso_ling: 2, peso_ch: 1, peso_cn: 1, peso_mat: 2, peso_red: 2 },
  { ...base, id: "o3", codigo: "ms-184", instituicao: "Universidade Federal de São Carlos", sigla: "UFSCAR", uf: "SP", municipio: "São Carlos", curso: "Engenharia Civil", grau: "Bacharelado", turno: "Integral", peso_ling: 2, peso_ch: 1, peso_cn: 2, peso_mat: 2, peso_red: 2 },
  { ...base, id: "o4", codigo: "ms-1310", instituicao: "Universidade Federal de São Paulo", sigla: "UNIFESP", uf: "SP", municipio: "São Paulo", curso: "Biomedicina", grau: "Bacharelado", turno: "Integral", peso_ling: 1, peso_ch: 1, peso_cn: 3, peso_mat: 3, peso_red: 2, min_ling: 600, min_ch: 600, min_cn: 600, min_mat: 600, min_red: 600 },
  { ...base, id: "o5", codigo: "ms-2308", instituicao: "Instituto Federal de Educação, Ciência e Tecnologia de São Paulo", sigla: "IFSP", uf: "SP", municipio: "São Paulo", curso: "Física", grau: "Licenciatura", turno: "Noturno", peso_ling: 1, peso_ch: 1, peso_cn: 1, peso_mat: 1, peso_red: 1 },
];

const serie = (id: string, modalidade: string, valores: number[], vagas: number | null): CorteAtual[] =>
  valores.map((v, i) => ({ oferta_id: id, modalidade, data: `2026-01-${String(19 + i).padStart(2, "0")}`, nota_corte: v, vagas }));
const HISTORICO: Record<string, CorteAtual[]> = {
  o1: [...serie("o1", "AC", [706.41, 712.56, 715.15, 717.24, 719.22], 221), ...serie("o1", "ESCOLA PUBLICA - RENDA ATE 1 SM - PPI", [610.1, 612.4, 613.9, 614.2, 615.0], 48)],
  o2: serie("o2", "AC", [798.59, 801.94, 798.75, 800.7, 799.05], 30),
  o3: serie("o3", "AC", [759.44, 764.86, 767.27, 767.96, 768.11], 40),
  o4: serie("o4", "AC", [802.09, 801.28, 802.97, 807.14, 807.14], 15),
  o5: serie("o5", "AC", [657, 671.6, 677.94, 682.16, 686.8], 20),
};
// Corte final de cada edição (modalidade AC), da coleta de SP. O o5 só tem 2026: mostra o caso "sem série".
const ANUAIS: Record<string, PontoAnual[]> = {
  o1: [[2019, 704.97], [2020, 702.05], [2021, 696.02], [2022, 692.95], [2023, 692.46], [2024, 710.77], [2025, 709.9], [2026, 719.22]].map(([ano, nota]) => ({ ano, nota })),
  o2: [[2019, 767.98], [2020, 765.31], [2021, 772.34], [2022, 776.1], [2023, 785.99], [2024, 797.36], [2025, 791.6], [2026, 799.05]].map(([ano, nota]) => ({ ano, nota })),
  o3: [[2019, 748.71], [2020, 728.25], [2021, 726.55], [2022, 724.89], [2023, 724.34], [2024, 733.68], [2025, 758.12], [2026, 768.11]].map(([ano, nota]) => ({ ano, nota })),
  o4: [[2020, 782.4], [2021, 789.4], [2022, 793.87], [2023, 793.51], [2024, 799.58], [2025, 793.37], [2026, 807.14]].map(([ano, nota]) => ({ ano, nota })),
  o5: [{ ano: 2026, nota: 686.8 }],
};
const TODOS = Object.values(HISTORICO).flat();
const ATUAIS: CorteAtual[] = Object.values(HISTORICO).flatMap((l) => Object.values(
  l.reduce<Record<string, CorteAtual>>((m, c) => ({ ...m, [c.modalidade]: c }), {}),
));

const NOTAS_DE_EXEMPLO: NotasDoAno[] = [{ ano: 2025, notas: { ling: 640, ch: 700, cn: 620, mat: 760, red: 880 } }];
const paraForm = (n: Notas) => Object.fromEntries(AREAS.map((a) => [a, String(n[a]).replace(".", ",")])) as Record<Area, string>;

function Previa() {
  const coordenadas = useCoordenadasDosMunicipios();
  const parametros = useSearchParams();
  const tela = parametros.get("tela") ?? "notas";
  const hoje = parametros.get("hoje") ?? hojeEmBrasilia();
  const [anoAberto, setAnoAberto] = useState(2026);
  const [forms, setForms] = useState<Record<number, Record<Area, string>>>(
    tela === "notas" || tela === "comparar" ? { 2025: paraForm(NOTAS_DE_EXEMPLO[0].notas) } : {},
  );
  const [salvas, setSalvas] = useState<NotasDoAno[]>(tela === "notas" || tela === "comparar" ? NOTAS_DE_EXEMPLO : []);
  const [termo, setTermo] = useState(tela === "sem-cursos" ? "" : "");
  const [uf, setUf] = useState("SP");
  const [regiao, setRegiao] = useState("");
  const [modalidade, setModalidade] = useState("AC");
  const [ordem, setOrdem] = useState<"nome" | "chance">("nome");
  const [aberto, setAberto] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>(tela === "comparar" ? ["o2", "o3"] : []);

  // Acertos → faixa. A tabela é a mesma de `public/enem-estimativa.json`; os acertos do aluno são inventados.
  const [modo, setModo] = useState<ModoDeAcertos>("area");
  const [camposDeAcertos, setCamposDeAcertos] = useState<Record<string, string>>(tela === "acertos" ? { ling: "30", ch: "28", cn: "22", mat: "24" } : {});
  const [redacao, setRedacao] = useState(tela === "acertos" ? "800" : "");
  const [aplicado, setAplicado] = useState(tela === "acertos");
  const [tabela, setTabela] = useState<TabelaDeAcertos | null>(null);
  useEffect(() => { fetch("/enem-estimativa.json").then((r) => r.json()).then(setTabela).catch(() => setTabela(null)); }, []);
  const leitura = infoDeAcertosDoForm(modo, camposDeAcertos);
  const redacaoLida = notaValida(redacao);
  const estimativa = useMemo(() => {
    if (!aplicado || !tabela || !("info" in leitura) || redacaoLida === null) return null;
    const est = estimarNotas(leitura.info, tabela);
    return est ? { est, redacao: redacaoLida } : null;
  }, [aplicado, tabela, leitura, redacaoLida]);

  const formAtual = forms[anoAberto] ?? formularioVazio();
  const mudarNota = (a: Area, v: string) => setForms((f) => ({ ...f, [anoAberto]: { ...(f[anoAberto] ?? formularioVazio()), [a]: v } }));
  const salvar = () => {
    const lidas = AREAS.map((a) => [a, notaValida(formAtual[a])] as const);
    if (lidas.some(([, v]) => v === null)) return;
    setSalvas((s) => [...s.filter((e) => e.ano !== anoAberto), { ano: anoAberto, notas: Object.fromEntries(lidas) as Notas }]);
  };
  const limpar = () => {
    setSalvas((s) => s.filter((e) => e.ano !== anoAberto));
    setForms((f) => ({ ...f, [anoAberto]: formularioVazio() }));
  };

  const ofertas = useMemo(() => {
    const palavras = palavrasDaBusca(termo);
    return OFERTAS.filter((o) => (!uf || o.uf === uf) && palavras.every((p) => `${o.curso} ${o.instituicao} ${o.sigla} ${o.municipio}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(p)));
  }, [termo, uf]);

  const modalidades = useMemo(() => ["AC", ...new Set(ATUAIS.map((c) => c.modalidade).filter((m) => m !== "AC"))], []);
  const linhas = useMemo(() => {
    const cortePor = new Map(ATUAIS.filter((c) => c.modalidade === modalidade).map((c) => [c.oferta_id, c]));
    const lista = ofertas.map((o) => {
      const melhor = melhorEdicao(salvas, pesosDe(o), +o.bonus_pct, minimosDe(o));
      const corte = cortePor.get(o.id) ?? null;
      return {
        o, melhor, corte, sit: melhor ? situacao(melhor.nota, corte?.nota_corte ?? null) : null,
        estimada: estimativa ? estimativaParaCurso(estimativa.est, pesosDe(o), minimosDe(o), +o.bonus_pct, estimativa.redacao, corte?.nota_corte ?? null) : null,
      };
    });
    if (ordem === "chance") lista.sort((a, b) => (b.sit?.diferenca ?? -Infinity) - (a.sit?.diferenca ?? -Infinity));
    return lista;
  }, [ofertas, modalidade, salvas, ordem, estimativa]);

  const historico = useMemo(() => {
    const h: Record<string, PontoDoCorte[]> = {};
    for (const c of TODOS) (h[`${c.oferta_id}|${c.modalidade}`] ??= []).push({ data: c.data, nota: c.nota_corte });
    return h;
  }, []);

  const anuais = useMemo(() => Object.fromEntries(Object.entries(ANUAIS).map(([id, l]) => [`${id}|AC`, l])), []);

  return (
    <MeuSisuView
      anoAberto={anoAberto} setAnoAberto={setAnoAberto} formAtual={formAtual} mudarNota={mudarNota}
      salvas={salvas} salvando={false} salvar={salvar} limpar={limpar}
      termo={termo} setTermo={setTermo} uf={uf} setUf={setUf}
      modalidade={modalidade} setModalidade={setModalidade} modalidades={modalidades}
      situacao={"todas"} setSituacao={() => {}} ordem={ordem} setOrdem={setOrdem} temNotas={salvas.length > 0 || estimativa !== null} semCursos={tela === "sem-cursos"}
      buscando={false} buscou linhas={tela === "sem-cursos" ? [] : linhas} noMapa={tela === "sem-cursos" ? [] : linhas} pesquisaAtiva={false} totalDeOfertas={ofertas.length}
      regiao={regiao} setRegiao={setRegiao} sugestoesCurso={sugestoesDeCurso(linhas.map((l) => l.o.curso), termo)} escolherCurso={() => {}} cursoExato={null} limparCurso={() => {}}
      aberto={aberto} abrirHistorico={(id) => setAberto((a) => (a === id ? null : id))} historico={historico} anuais={anuais}
      hoje={hoje} hrefInteresses="/dev/interesses-preview" coordenadas={coordenadas}
      comparar={{
        ids, linhas: linhas.filter((l) => ids.includes(l.o.id)),
        alternar: (id) => setIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : l.length < 2 ? [...l, id] : l)),
        remover: (id) => setIds((l) => l.filter((x) => x !== id)), limpar: () => setIds([]),
      }}
      acertos={{
        ano: 2026, modo, setModo, campos: camposDeAcertos, mudarCampo: (k, v) => setCamposDeAcertos((c) => ({ ...c, [k]: v })),
        redacao, setRedacao, erro: aplicado && "erro" in leitura ? leitura.erro : null,
        salvar: () => setAplicado(true), limpar: () => { setAplicado(false); setCamposDeAcertos({}); setRedacao(""); },
        salvando: false, salvo: aplicado && estimativa !== null, tabela: tabela ? "pronta" : "carregando", temNotaOficial: salvas.some((e) => e.ano === 2026), semDados: aplicado && tabela !== null && "info" in leitura && estimativa === null,
      }}
    />
  );
}

export default function SisuPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="min-h-[100dvh] bg-slate-100">
      <Suspense fallback={null}><Previa /></Suspense>
    </div>
  );
}
