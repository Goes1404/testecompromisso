"use client";

import { useEffect, useState } from "react";

/**
 * Coordenadas do centro de cada município (IBGE, malha pública), chave `UF|nome normalizado`.
 * Carrega uma vez, em segundo plano: enquanto não chega, a tela não mostra o mapa.
 * Arquivo estático de ~200 KB; sem login e sem dado do aluno.
 */
export function useCoordenadasDosMunicipios(): Record<string, [number, number]> | null {
  const [coordenadas, setCoordenadas] = useState<Record<string, [number, number]> | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch("/sisu/municipios-coords.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => { if (vivo && dados) setCoordenadas(dados); })
      .catch(() => { /* sem mapa é melhor que tela quebrada */ });
    return () => { vivo = false; };
  }, []);
  return coordenadas;
}
