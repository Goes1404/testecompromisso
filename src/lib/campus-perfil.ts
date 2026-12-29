/**
 * "Mais detalhes" do campus: regras puras, sem React nem banco. Usado pelo mapa, pelo painel e pelo
 * `scripts/test-campus-perfil.ts`.
 *
 * O texto do campus é gerado com IA a partir de fontes coletadas antes, e só vai para o aluno depois
 * da revisão da equipe (`status` = revisado ou confirmado pela instituição). Rascunho e gerado ficam
 * para a equipe: a tabela `campus_perfis` já não entrega esses para o aluno (RLS).
 */

export type StatusDoPerfil = "rascunho" | "gerado" | "revisado" | "confirmado_pela_instituicao";

export interface ParagrafoDoPerfil { texto: string; fontes: string[] }
export interface SecaoDoPerfil { titulo: string; paragrafos: ParagrafoDoPerfil[] }
export interface FonteDoPerfil { id: string; titulo: string; url: string; consultada_em: string }

export interface PerfilDoCampus {
  campus_chave: string;
  instituicao: string;
  sigla: string | null;
  uf: string;
  municipio: string;
  ibge: { populacao?: number; ano?: number; fonte?: string } & Record<string, unknown>;
  secoes: SecaoDoPerfil[];
  fontes: FonteDoPerfil[];
  status: StatusDoPerfil;
}

/** Campus como o mapa o entrega ao painel: a chave é a mesma usada na tabela. */
export interface CampusNoMapa {
  chave: string;
  instituicao: string;
  sigla: string | null;
  municipio: string;
  uf: string;
}

/** Mesma normalização de `chaveDoMunicipio` (minúsculas, sem acento, só letras e números separados por espaço). */
function normalizar(texto: string): string {
  return texto.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Chave do campus: instituição + município + UF. Nulo quando falta algum dos três. */
export function campusChave(
  instituicao: string | null | undefined,
  municipio: string | null | undefined,
  uf: string | null | undefined,
): string | null {
  if (!instituicao || !municipio || !uf) return null;
  const i = normalizar(instituicao);
  const m = normalizar(municipio);
  const u = uf.trim().toUpperCase();
  if (!i || !m || u.length !== 2) return null;
  return `${i}|${m}|${u}`;
}

/** Só o revisado ou o confirmado pela instituição sai para o aluno. */
export function podeMostrarAoAluno(perfil: Pick<PerfilDoCampus, "status">): boolean {
  return perfil.status === "revisado" || perfil.status === "confirmado_pela_instituicao";
}

export function rotuloDoStatus(status: StatusDoPerfil): string {
  switch (status) {
    case "confirmado_pela_instituicao": return "Confirmado pela instituição";
    case "revisado": return "Revisado pela equipe";
    case "gerado": return "Gerado com fontes";
    case "rascunho": return "Em preparação";
  }
}

/** Feedback do aluno: entre 10 e 600 caracteres, sem espaços de sobra (mesma regra do banco). */
export function mensagemDeFeedbackValida(texto: string): { ok: true; texto: string } | { ok: false; motivo: string } {
  const limpo = texto.trim();
  if (limpo.length < 10) return { ok: false, motivo: "Escreva pelo menos 10 caracteres." };
  if (limpo.length > 600) return { ok: false, motivo: "Use no máximo 600 caracteres." };
  return { ok: true, texto: limpo };
}
