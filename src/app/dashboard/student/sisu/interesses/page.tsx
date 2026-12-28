"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/lib/AuthProvider";
import { TesteDeInteresses } from "@/components/sisu/TesteDeInteresses";
import { CursosDaSugestao } from "@/components/sisu/CursosDaSugestao";
import { ANOS_DE_ENEM, type NotasDoAno } from "@/lib/sisu";

/**
 * Teste de profissão. As respostas do teste nunca saem da tela (ver `src/lib/interesses.ts`).
 * Aqui só se LÊ as notas do ENEM do aluno, para mostrar em quais cursos ele passa; nada é gravado.
 */
export default function InteressesPage() {
  const { user } = useAuth();
  const [notas, setNotas] = useState<NotasDoAno[] | null>(null);
  const [falhouNotas, setFalhouNotas] = useState(false);

  useEffect(() => {
    if (!user) return;
    let vivo = true;
    supabase.from("sisu_notas_enem").select("ano, ling, ch, cn, mat, red").eq("user_id", user.id).in("ano", [...ANOS_DE_ENEM]).then(({ data, error }) => {
      if (!vivo) return;
      if (error) { setFalhouNotas(true); return; }
      setNotas((data ?? []).map((r) => ({ ano: r.ano, notas: { ling: +r.ling, ch: +r.ch, cn: +r.cn, mat: +r.mat, red: +r.red } })));
    });
    return () => { vivo = false; };
  }, [user]);

  return (
    <TesteDeInteresses
      renderCursos={(curso) => <CursosDaSugestao curso={curso} notas={notas} falhouNotas={falhouNotas} />}
    />
  );
}
