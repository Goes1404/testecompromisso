/**
 * Correção em lote: uma pasta com dezenas de fotos de cartões.
 * Regras puras (sem DOM) usadas pela tela de correção por foto.
 * Prova: scripts/test-correcao-gabarito.ts.
 */

const EXTENSOES = /\.(jpe?g|png|webp|heic|heif)$/i;

/** Arquivo que vale a pena mandar para leitura (foto), ignorando lixo de pasta. */
export function ehFotoDeCartao(nome: string, tipo = ""): boolean {
  const base = nome.split(/[\\/]/).pop() ?? nome;
  if (!base || base.startsWith(".") || base.startsWith("._") || /^thumbs\.db$/i.test(base) || /^desktop\.ini$/i.test(base)) return false;
  return tipo.startsWith("image/") || EXTENSOES.test(base);
}

/** HEIC/HEIF (padrão do iPhone) só abre no Safari: avisar em vez de "foto inválida". */
export const ehHeic = (nome: string, tipo = "") => /\.(heic|heif)$/i.test(nome) || /hei[cf]/i.test(tipo);

/** Ordem "natural": IMG_2.jpg antes de IMG_10.jpg (a ordem em que as fotos foram tiradas). */
export function ordenarPorNome<T extends { name: string }>(arquivos: T[]): T[] {
  const col = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
  return [...arquivos].sort((a, b) => col.compare(a.name, b.name));
}

/**
 * Separa o que entra no lote: só fotos, sem repetir arquivo que já está na tela
 * (mesmo nome e tamanho — mandar a mesma pasta duas vezes não duplica cartão).
 */
export function arquivosDoLote<T extends { name: string; type?: string; size?: number }>(
  arquivos: T[], jaNaTela: { arquivo: string; tamanho?: number }[],
): { novos: T[]; ignorados: number; repetidos: number } {
  const vistos = new Set(jaNaTela.map((c) => `${c.arquivo}|${c.tamanho ?? ""}`));
  const fotos = arquivos.filter((f) => ehFotoDeCartao(f.name, f.type));
  const novos: T[] = [];
  let repetidos = 0;
  for (const f of ordenarPorNome(fotos)) {
    const k = `${f.name}|${f.size ?? ""}`;
    if (vistos.has(k)) { repetidos++; continue; }
    vistos.add(k);
    novos.push(f);
  }
  return { novos, ignorados: arquivos.length - fotos.length, repetidos };
}

export type Situacao = "lendo" | "erro" | "duvida" | "pronto";

/** Em que pilha o cartão está. "duvida" = precisa de alguém olhar antes de lançar. */
export function situacaoDoCartao(c: {
  estado: "lendo" | "lido" | "erro";
  inscritoId: string | null;
  confianca: string;
  suspeito?: boolean;
  revisar?: number[];
}, repetido: boolean): Situacao {
  if (c.estado === "lendo") return "lendo";
  if (c.estado === "erro") return "erro";
  if (!c.inscritoId || c.confianca === "parecido" || c.suspeito || (c.revisar?.length ?? 0) > 0 || repetido) return "duvida";
  return "pronto";
}
