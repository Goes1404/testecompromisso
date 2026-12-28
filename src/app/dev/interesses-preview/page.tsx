"use client";

/** Prévia do teste de interesses, sem login. Só existe fora de produção. */
import { notFound } from "next/navigation";
import { TesteDeInteresses } from "@/components/sisu/TesteDeInteresses";
import { SeloDaFaixa } from "@/components/sisu/SeloDaFaixa";

export default function InteressesPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="min-h-[100dvh] bg-slate-100">
      <TesteDeInteresses
        rotaDaBusca="/dev/sisu-preview"
        renderCursos={(curso) => (
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-700">Prévia com dados de exemplo para “{curso}”: você passa em 2 de 5 cursos.</p>
            <SeloDaFaixa faixa="folga" titulo="Com folga" />
            <p className="text-xs text-slate-600">Sua nota 712,40 · corte 688,10</p>
          </div>
        )}
      />
    </div>
  );
}
