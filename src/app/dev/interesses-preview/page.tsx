"use client";

/** Prévia do teste de interesses, sem login. Só existe fora de produção. */
import { notFound } from "next/navigation";
import { TesteDeInteresses } from "@/components/sisu/TesteDeInteresses";

export default function InteressesPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="min-h-[100dvh] bg-slate-100">
      <TesteDeInteresses rotaDaBusca="/dev/sisu-preview" />
    </div>
  );
}
