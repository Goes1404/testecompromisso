import { notFound } from "next/navigation";

// Sem isto o build gera as páginas como HTML estático com status 200, e o layout nunca roda.
export const dynamic = "force-dynamic";

/**
 * Todas as prévias `/dev/*` (dados de exemplo, sem login) ficam atrás deste layout de servidor.
 * Em produção ele chama `notFound()` antes de renderizar qualquer página, então a resposta é
 * 404 de verdade. Antes, a checagem ficava dentro de cada página cliente e a resposta saía 200.
 */
export default function DevLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}
