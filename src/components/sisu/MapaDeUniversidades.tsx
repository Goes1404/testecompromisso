"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import type { FaixaOuDepende } from "./SeloDaFaixa";

/**
 * Mapa das universidades. Só desenho: recebe os alfinetes por props e não busca nada.
 * Cada alfinete é uma cidade; a cor é a melhor faixa entre os cursos daquela cidade.
 * As cores são as mesmas do `SeloDaFaixa`, então o mapa e a lista falam a mesma língua.
 *
 * Tocar num alfinete abre a lista de cursos da cidade (nós DOM, sem HTML montado com texto).
 * O mapa tem a mesma informação que a lista ao lado, então quem usa teclado ou leitor de
 * tela não perde nada.
 */

export interface CursoNoMapa { nome: string; instituicao: string; titulo: string }
export interface AlfinetesDaCidade {
  id: string;
  cidade: string;
  lat: number;
  lon: number;
  faixa: FaixaOuDepende;
  cursos: CursoNoMapa[];
}

const COR_DO_ALFINETE: Record<FaixaOuDepende, string> = {
  folga: "#1d4ed8",
  dentro: "#0284c7",
  depende: "#7c3aed",
  quase: "#c2410c",
  longe: "#1e293b",
  sem_corte: "#64748b",
};

function alfinete(faixa: FaixaOuDepende): L.DivIcon {
  const cor = COR_DO_ALFINETE[faixa];
  return L.divIcon({
    className: "",
    html: `<span style="display:block;width:22px;height:22px;border-radius:9999px;background:${cor};border:3px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,.45)"></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -12],
  });
}

function conteudoDoPopup(a: AlfinetesDaCidade): HTMLElement {
  const raiz = document.createElement("div");
  raiz.style.minWidth = "200px";
  const titulo = document.createElement("p");
  titulo.textContent = a.cidade;
  titulo.style.fontWeight = "900";
  titulo.style.margin = "0 0 6px";
  raiz.appendChild(titulo);
  const lista = document.createElement("ul");
  lista.style.margin = "0";
  lista.style.padding = "0";
  lista.style.listStyle = "none";
  for (const c of a.cursos) {
    const item = document.createElement("li");
    item.style.margin = "0 0 6px";
    const nome = document.createElement("span");
    nome.textContent = c.nome;
    nome.style.display = "block";
    nome.style.fontWeight = "700";
    const uni = document.createElement("span");
    uni.textContent = c.instituicao;
    uni.style.display = "block";
    uni.style.fontSize = "12px";
    uni.style.color = "#334155";
    const sit = document.createElement("span");
    sit.textContent = c.titulo;
    sit.style.display = "block";
    sit.style.fontSize = "12px";
    sit.style.color = "#0f172a";
    item.append(nome, uni, sit);
    lista.appendChild(item);
  }
  raiz.appendChild(lista);
  return raiz;
}

export function MapaDeUniversidades({ alfinetes, altura = 420 }: { alfinetes: AlfinetesDaCidade[]; altura?: number }) {
  const elementoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = elementoRef.current;
    if (!el) return;
    const mapa = L.map(el, { scrollWheelZoom: false, attributionControl: false }).setView([-22.9, -47.5], 7);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18 }).addTo(mapa);
    // Crédito curto, sem o prefixo do Leaflet: no celular a frase longa cortava no canto.
    // Canto inferior esquerdo: no direito, a caixa cortava o fim do texto no celular.
    L.control.attribution({ prefix: false, position: "bottomleft" }).addTo(mapa).addAttribution("© OpenStreetMap");

    // Cidades próximas viram um grupo com o número. Círculo claro com borda escura: não se
    // confunde com nenhum alfinete de faixa, e nada de verde (a biblioteca vem verde por padrão).
    const camada = L.markerClusterGroup({
      maxClusterRadius: 40,
      showCoverageOnHover: false,
      iconCreateFunction: (grupo) => L.divIcon({
        className: "",
        html: `<span style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9999px;background:#f8fafc;color:#0f172a;font:900 14px/1 system-ui,sans-serif;border:3px solid #334155;box-shadow:0 2px 6px rgba(15,23,42,.45)">${grupo.getChildCount()}</span>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      }),
    }).addTo(mapa);
    for (const a of alfinetes) {
      L.marker([a.lat, a.lon], { icon: alfinete(a.faixa), title: a.cidade, alt: `${a.cidade}: ${a.cursos.length} curso(s)` })
        .bindPopup(conteudoDoPopup(a), { maxWidth: 280 })
        .addTo(camada);
    }
    if (alfinetes.length > 0) {
      mapa.fitBounds(L.latLngBounds(alfinetes.map((a) => [a.lat, a.lon] as [number, number])), { padding: [32, 32], maxZoom: 10 });
    }
    return () => { mapa.remove(); };
  }, [alfinetes]);

  return <div ref={elementoRef} style={{ height: altura }} className="w-full overflow-hidden rounded-[2rem] border border-slate-200" role="region" aria-label="Mapa das universidades" />;
}
