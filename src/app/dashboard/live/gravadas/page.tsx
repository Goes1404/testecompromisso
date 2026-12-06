"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/lib/AuthProvider";
import { carregarTudo } from "@/lib/carregar-tudo";
import { chaveDoCache, gravarCache, lerCache } from "@/lib/cache-da-sessao";
import { ehGravada } from "@/lib/lives";
import { BibliotecaDeGravadas, type Gravada } from "@/components/live/BibliotecaDeGravadas";

const VALIDADE_MS = 10 * 60_000;

/** Todas as aulas gravadas, sem prazo (06/12). A turma de cada aula é decidida pelo banco (RLS). */
export default function AulasGravadasPage() {
  const { user } = useAuth();
  const chave = chaveDoCache(user?.id, "lives_gravadas");
  const [aulas, setAulas] = useState<Gravada[]>(() => lerCache<Gravada[]>(chave, VALIDADE_MS) ?? []);
  const [carregando, setCarregando] = useState(() => lerCache(chave, VALIDADE_MS) === null);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    if (!user) return;
    let vivo = true;
    (async () => {
      const agora = new Date();
      // Paginado: a lista cresce todo sábado e o PostgREST corta em 1.000 linhas.
      const r = await carregarTudo<Gravada & { status: string | null; youtube_id: string | null }>((de, ate) =>
        supabase
          .from("lives")
          .select("id, title, teacher_name, start_time, status, youtube_id")
          .eq("status", "completed")
          .not("youtube_id", "is", null)
          .lte("start_time", agora.toISOString())
          .order("start_time", { ascending: false })
          .order("id")
          .range(de, ate),
      );
      if (!vivo) return;
      if (!r.error) {
        const lista: Gravada[] = r.data.filter((l) => ehGravada(l, agora)).map(({ id, title, teacher_name, start_time }) => ({ id, title, teacher_name, start_time }));
        setAulas(lista);
        gravarCache(chave, lista);
      }
      setCarregando(false);
    })();
    return () => { vivo = false; };
  }, [user, chave]);

  return <BibliotecaDeGravadas aulas={aulas} carregando={carregando} busca={busca} onBusca={setBusca} />;
}
