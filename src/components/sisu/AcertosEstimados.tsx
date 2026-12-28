import { Calculator, Info, Loader2, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AVISO_DA_ESTIMATIVA, CAMPOS_DO_MODO, ROTULO_DO_MODO, type ModoDeAcertos } from "@/lib/sisu-estimativa";

export interface AcertosEstimadosProps {
  /** Edição do ENEM a que os acertos se referem (a que ainda não tem nota oficial). */
  ano: number;
  modo: ModoDeAcertos; setModo: (m: ModoDeAcertos) => void;
  campos: Record<string, string>; mudarCampo: (chave: string, v: string) => void;
  redacao: string; setRedacao: (v: string) => void;
  /** Mensagem do que está errado no formulário, ou null (a página só manda depois que o aluno digita algo). */
  erro: string | null;
  salvar: () => void; limpar: () => void; salvando: boolean; salvo: boolean;
  /** A tabela de acertos é baixada sob demanda. */
  tabela: "carregando" | "pronta" | "indisponivel";
  /** O aluno já digitou a nota oficial desta edição: a estimativa deixa de valer. */
  temNotaOficial: boolean;
  /** Há acertos salvos, mas a tabela não tem candidatos suficientes com esse número de acertos. */
  semDados: boolean;
  /** Dentro do cartão "Minha nota do ENEM": sem moldura nem título próprios (quem chama já tem). */
  dentroDeCartao?: boolean;
}

const MODOS: ModoDeAcertos[] = ["area", "dia", "total"];
const DICA_DO_MODO: Record<ModoDeAcertos, string> = {
  area: "Mais preciso. Você sabe os acertos de cada área pela correção do gabarito.",
  dia: "Se você só sabe quantos acertou em cada dia de prova.",
  total: "Se você só sabe o total. É a faixa mais larga, porque o mesmo total vem de combinações muito diferentes.",
};

/**
 * "Ainda não tenho a nota": o aluno corrigiu o gabarito e sabe quantas questões acertou.
 * Só desenho: a página lê a tabela, faz a conta e grava. A saída é sempre uma FAIXA.
 */
export function AcertosEstimados(p: AcertosEstimadosProps) {
  const { ano, modo, setModo, campos, mudarCampo, redacao, setRedacao, erro, salvar, limpar, salvando, salvo, tabela, temNotaOficial, semDados, dentroDeCartao } = p;
  const Raiz = dentroDeCartao ? "div" : "section";
  return (
    <Raiz className={dentroDeCartao ? "space-y-4" : "bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4"}>
      {!dentroDeCartao && (
        <>
          <h2 className="text-xl md:text-2xl font-black italic text-slate-900 flex items-center gap-2">
            <Calculator className="h-6 w-6 text-orange-500 shrink-0" /> Ainda não tenho a nota
          </h2>
          <p className="text-sm text-slate-600">
            Corrigiu o gabarito do ENEM {ano} e sabe quantas questões acertou? Digite aqui e veja uma <b>faixa</b> de nota nos cursos, enquanto a nota oficial não sai.
          </p>
        </>
      )}
      {dentroDeCartao && (
        <p className="text-sm text-slate-600">
          Corrigiu o gabarito do ENEM {ano} e sabe quantas questões acertou? Digite aqui e veja uma <b>faixa</b> de nota nos cursos, enquanto a nota oficial não sai.
        </p>
      )}

      {temNotaOficial && (
        <p className="flex items-start gap-2 rounded-2xl bg-blue-50 p-3 text-sm text-blue-950">
          <Info className="h-4 w-4 mt-0.5 shrink-0" /> Você já salvou a nota oficial de {ano}. Ela vale no lugar da estimativa.
        </p>
      )}

      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Como você quer informar os acertos">
        {MODOS.map((m) => (
          <button
            key={m} type="button" role="tab" aria-selected={modo === m} onClick={() => setModo(m)}
            className={`rounded-2xl px-2 py-2 text-sm font-black transition-colors ${modo === m ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
          >
            {ROTULO_DO_MODO[m]}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">{DICA_DO_MODO[modo]}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {CAMPOS_DO_MODO[modo].map((c) => (
          <label key={c.chave} className="block text-sm font-medium text-slate-700">
            {c.rotulo}
            <Input inputMode="numeric" placeholder={`0 a ${c.max}`} value={campos[c.chave] ?? ""} onChange={(e) => mudarCampo(c.chave, e.target.value)} className="mt-1" />
          </label>
        ))}
        <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
          Redação (a nota que você espera)
          <Input inputMode="decimal" placeholder="0 a 1000" value={redacao} onChange={(e) => setRedacao(e.target.value)} className="mt-1" />
          <span className="mt-1 block text-xs font-normal text-slate-500">A redação não sai dos acertos. Use a nota que você espera ou a média dos seus treinos.</span>
        </label>
      </div>

      {erro && <p className="text-sm font-medium text-red-700">{erro}</p>}
      {semDados && !temNotaOficial && (
        <p className="rounded-2xl bg-amber-50 p-3 text-sm font-medium text-amber-900">
          Não há candidatos suficientes com esse número de acertos para estimar uma faixa com segurança. Confira os números ou use a nota oficial quando sair.
        </p>
      )}
      {tabela === "carregando" && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Carregando a tabela de acertos…</p>}
      {tabela === "indisponivel" && <p className="text-sm font-medium text-amber-800">Não consegui carregar a tabela de acertos agora. Tente de novo em instantes.</p>}

      <div className="flex flex-col sm:flex-row gap-2">
        <Button type="button" onClick={salvar} disabled={salvando || tabela !== "pronta"} className="w-full sm:w-auto">
          {salvando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Ver minha faixa
        </Button>
        {salvo && (
          <Button type="button" variant="outline" onClick={limpar} className="w-full sm:w-auto">
            <Trash2 className="h-4 w-4 mr-2" /> Apagar estimativa
          </Button>
        )}
      </div>

      <p className="flex items-start gap-2 rounded-2xl bg-slate-50 p-3 text-xs text-slate-600">
        <Info className="h-4 w-4 mt-0.5 shrink-0" /> <span>{AVISO_DA_ESTIMATIVA}</span>
      </p>
    </Raiz>
  );
}
