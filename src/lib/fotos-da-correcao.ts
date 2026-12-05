/**
 * Fotos dos cartões que ficaram "para analisar" (dúvida ou erro), guardadas SÓ neste
 * aparelho (IndexedDB do navegador) para a equipe conferir no fim do lote, mesmo depois
 * de recarregar ou fechar a aba. Nunca vão para o servidor.
 *
 * LGPD: são fotos de cartões de menores. Por isso: só as pendentes, apagadas assim que o
 * cartão deixa de ser pendência (foi resolvido ou tirado da lista), no "Limpar" e no
 * logout (`AuthProvider`). Toda função engole falha: sem IndexedDB (aba anônima, cota
 * cheia) a tela continua funcionando como antes, só sem a persistência das fotos.
 */
const BANCO = "correcao_fotos";
const LOJA = "fotos";

function abrir(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      if (typeof indexedDB === "undefined") return ok(null);
      const r = indexedDB.open(BANCO, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(LOJA); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch { ok(null); }
  });
}

async function operar<T>(modo: IDBTransactionMode, fazer: (l: IDBObjectStore) => IDBRequest<T> | null): Promise<T | null> {
  const db = await abrir();
  if (!db) return null;
  try {
    return await new Promise<T | null>((ok) => {
      const t = db.transaction(LOJA, modo);
      const req = fazer(t.objectStore(LOJA));
      t.oncomplete = () => ok(req ? (req.result as T) : null);
      t.onerror = () => ok(null);
      t.onabort = () => ok(null);
    });
  } catch { return null; } finally { db.close(); }
}

export const salvarFotoDaCorrecao = (id: string, foto: Blob) => operar("readwrite", (l) => l.put(foto, id)).then((r) => r !== null);
export const lerFotoDaCorrecao = (id: string) => operar<Blob | undefined>("readonly", (l) => l.get(id) as IDBRequest<Blob | undefined>).then((r) => r ?? null);
export const apagarFotoDaCorrecao = (id: string) => operar("readwrite", (l) => l.delete(id)).then(() => undefined);
export const apagarFotosDaCorrecao = () => operar("readwrite", (l) => l.clear()).then(() => undefined);
