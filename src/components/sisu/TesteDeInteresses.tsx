"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Compass, Info, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AVISO_DO_TESTE, ESCALA, PERFIS, PONTOS_POR_TIPO, QUESTOES, TIPOS, calcularInteresses, rankingDeProfissoes, respondidas, type Respostas, type Tipo,
} from "@/lib/interesses";

/**
 * Teste de interesses, uma pergunta por vez. O estado (respostas, resultado) fica só na memória desta tela:
 * nada é enviado nem guardado — é aluno menor e não há motivo para a plataforma saber as respostas.
 */
export function TesteDeInteresses({ rotaDaBusca = "/dashboard/student/sisu", renderCursos }: {
  /** Para onde o botão "pesquisar cursos" leva (com `?busca=`). */
  rotaDaBusca?: string;
  /** Cursos de cada profissão do ranking (a página monta, com as notas do aluno). */
  renderCursos?: (curso: string) => ReactNode;
}) {
  const [respostas, setRespostas] = useState<Respostas>({});
  const [atual, setAtual] = useState(0);
  const feitas = respondidas(respostas);
  const resultado = useMemo(() => (feitas === QUESTOES.length ? calcularInteresses(respostas) : null), [feitas, respostas]);
  const pergunta = QUESTOES[Math.min(atual, QUESTOES.length - 1)];

  const responder = (valor: number) => {
    setRespostas((r) => ({ ...r, [pergunta.id]: valor }));
    setAtual((a) => Math.min(a + 1, QUESTOES.length)); // depois da última: o resultado aparece
  };
  const refazer = () => { setRespostas({}); setAtual(0); };

  return (
    <div className="max-w-xl mx-auto px-4 py-6 md:py-10 space-y-6">
      <header className="space-y-2">
        <Link href={rotaDaBusca} className="inline-flex items-center gap-1 text-sm font-bold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> Meu SISU
        </Link>
        <h1 className="text-3xl md:text-4xl font-black italic text-slate-900 flex items-center gap-3">
          <Compass className="h-8 w-8 text-orange-500 shrink-0" /> Teste de profissão
        </h1>
        <p className="text-sm text-slate-600">Não sabe qual profissão combina com você? Responda {QUESTOES.length} frases sobre o que você gosta de fazer. Não existe resposta certa.</p>
      </header>

      {!resultado ? (
        <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-5" aria-live="polite">
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-bold text-slate-500">
              <span>Pergunta {Math.min(atual + 1, QUESTOES.length)} de {QUESTOES.length}</span>
              <span>{feitas} respondidas</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={QUESTOES.length} aria-valuenow={feitas}>
              <div className="h-2 rounded-full bg-orange-500 transition-all" style={{ width: `${(feitas / QUESTOES.length) * 100}%` }} />
            </div>
          </div>
          <h2 className="text-xl font-black italic text-slate-900 leading-snug min-h-[5.5rem]">{pergunta.texto}</h2>
          <div className="space-y-2">
            {ESCALA.map((rotulo, valor) => (
              <button
                key={valor} type="button" onClick={() => responder(valor)} aria-pressed={respostas[pergunta.id] === valor}
                className={`w-full rounded-2xl border px-4 py-3 text-left text-sm font-bold transition-colors ${respostas[pergunta.id] === valor ? "border-orange-500 bg-orange-50 text-orange-900" : "border-slate-200 text-slate-800 hover:bg-slate-50"}`}
              >
                {rotulo}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <Button type="button" variant="outline" onClick={() => setAtual((a) => Math.max(0, a - 1))} disabled={atual === 0}>
              <ArrowLeft className="h-4 w-4 mr-2" /> Voltar
            </Button>
            {respostas[pergunta.id] !== undefined && atual < QUESTOES.length - 1 && (
              <Button type="button" variant="ghost" onClick={() => setAtual((a) => a + 1)}>Pular para a próxima</Button>
            )}
          </div>
          {feitas === QUESTOES.length - 1 && respostas[pergunta.id] === undefined && (
            <p className="text-xs text-slate-500">Falta só esta pergunta.</p>
          )}
        </section>
      ) : (
        <Resultado resultado={resultado} refazer={refazer} rotaDaBusca={rotaDaBusca} renderCursos={renderCursos} />
      )}

      <p className="flex items-start gap-2 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
        <Info className="h-4 w-4 mt-0.5 shrink-0" /> <span>{AVISO_DO_TESTE}</span>
      </p>
    </div>
  );
}

function Resultado({ resultado, refazer, rotaDaBusca, renderCursos }: {
  resultado: NonNullable<ReturnType<typeof calcularInteresses>>; refazer: () => void; rotaDaBusca: string; renderCursos?: (curso: string) => ReactNode;
}) {
  const { pontos, ordem, destaque, semPerfil } = resultado;
  const ranking = rankingDeProfissoes(resultado);
  return (
    <div className="space-y-4">
      <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
        <h2 className="text-xl md:text-2xl font-black italic text-slate-900">O que apareceu nas suas respostas</h2>
        {semPerfil ? (
          <p className="text-sm text-slate-700">
            Suas respostas ficaram parecidas em tudo, então nenhuma área se destacou. Isso é normal: muita gente ainda não sabe do que gosta.
            Converse com a coordenação, visite um curso e tente de novo depois.
          </p>
        ) : (
          <p className="text-sm text-slate-700">
            Os interesses que mais apareceram foram <b>{destaque.map((t) => PERFIS[t].nome).join(" e ")}</b>. Abaixo estão as profissões que mais combinam com eles, com os cursos que você pode pesquisar. É uma sugestão para começar, não uma decisão.
          </p>
        )}
        <ul className="space-y-2" aria-label="Pontuação por tipo de interesse">
          {ordem.map((t) => (
            <li key={t} className="space-y-1">
              <div className="flex justify-between text-xs font-bold text-slate-600">
                <span className={destaque.includes(t) ? "text-slate-900" : ""}>{PERFIS[t].nome}</span>
                <span className="tabular-nums">{pontos[t]} de {PONTOS_POR_TIPO}</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-100">
                <div className={`h-2.5 rounded-full ${destaque.includes(t) ? "bg-orange-500" : "bg-slate-300"}`} style={{ width: `${(pontos[t] / PONTOS_POR_TIPO) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      {ranking.length > 0 && (
        <section className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-4">
          <div className="space-y-1">
            <h2 className="text-xl md:text-2xl font-black italic text-slate-900">Profissões que mais combinam com você</h2>
            <p className="text-sm text-slate-600">
              Em ordem, da que mais combina à que combina menos. Cada uma traz os cursos do SISU 2027 e, se você já salvou suas notas do ENEM, em quais você passa.
              É uma sugestão para conversar, não uma decisão.
            </p>
          </div>
          <ol className="space-y-4" aria-label="Ranking de profissões">
            {ranking.map((s) => (
              <li key={s.profissao.nome} className="rounded-3xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orange-500 font-black text-white" aria-hidden="true">{s.posicao}</span>
                  <div className="min-w-0 space-y-1">
                    <p className="font-black text-slate-900">{s.profissao.nome}</p>
                    <p className="text-sm text-slate-600">{s.profissao.faz}</p>
                    <p className="text-xs font-bold text-slate-500">Ligada a {PERFIS[s.area].nome}</p>
                  </div>
                </div>
                {renderCursos && <div className="border-t border-slate-100 pt-3">{renderCursos(s.profissao.curso)}</div>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {destaque.map((t: Tipo) => (
        <section key={t} className="bg-white shadow-2xl rounded-[2.5rem] p-6 md:p-8 space-y-3">
          <h3 className="text-lg font-black italic text-slate-900">{PERFIS[t].nome}</h3>
          <p className="text-sm text-slate-700">{PERFIS[t].resumo}</p>
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-slate-500">Cursos para pesquisar no Meu SISU</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {PERFIS[t].buscas.map((b) => (
                <Link key={b} href={`${rotaDaBusca}?busca=${encodeURIComponent(b)}`} className="inline-flex items-center gap-1 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100">
                  <Search className="h-3 w-3" /> {b}
                </Link>
              ))}
            </div>
          </div>
        </section>
      ))}

      <p className="rounded-2xl bg-slate-100 p-4 text-sm text-slate-700">
        <b>Próximo passo:</b> leve este resultado para uma conversa com a coordenação (Priscila) ou com o seu orientador. Eles conhecem você e ajudam a transformar uma pista em escolha.
      </p>
      <Button type="button" variant="outline" onClick={refazer} className="w-full sm:w-auto">
        <RotateCcw className="h-4 w-4 mr-2" /> Refazer o teste
      </Button>
    </div>
  );
}

export { TIPOS };
