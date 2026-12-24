"""Valida a faixa de nota estimada E a camada de escala do ano, deixando um ano de fora de cada vez.

Uso: python3 validar_escala.py <pasta com conjunto_AAAA.npy>   (anos 2022 a 2025)
Para cada ano: treina a tabela nos outros três e mede, nos candidatos reais do ano que ficou de fora,
quantos tiveram a nota ponderada dentro da faixa típica (80%) e dentro da faixa com a escala do ano.
É o teste honesto: a escala de 2026 também será de um ano que a tabela nunca viu.
"""
import sys
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from construir import carregar_por_ano, tabela
from validar import prever, PESOS
Z80 = 1.2815515655446004
D = sys.argv[1].rstrip("/") + "/"
anos = (2022, 2023, 2024, 2025)
hs, ss = carregar_por_ano([D + f"conjunto_{a}.npy" for a in anos])
def cob(t, h, s, nivel, w, estendida):
    mu, sd = prever(t, h, nivel, w)
    w = np.array(w, float); y = s @ w / w.sum()
    lo, hi = mu - Z80 * sd, mu + Z80 * sd
    if estendida:
        d = np.array(t["escala"]) @ w / w.sum()
        lo, hi = lo + min(0, d.min()), hi + max(0, d.max())
    return float(np.mean((y >= lo) & (y <= hi))) * 100, float(np.nanmean(hi - lo))
print("LEAVE-ONE-YEAR-OUT (treina em 3, testa no 4º): cobertura da faixa típica → faixa com escala | largura")
for i, a in enumerate(anos):
    tr = [k for k in range(4) if k != i]
    t = tabela([hs[k] for k in tr], [ss[k] for k in tr], False)
    lin = []
    for nivel in ("area", "total"):
        for nome in ("iguais", "exatas", "medicina"):
            c0, w0 = cob(t, hs[i], ss[i], nivel, PESOS[nome], False); c1, w1 = cob(t, hs[i], ss[i], nivel, PESOS[nome], True)
            lin.append(f"{nivel}/{nome}: {c0:.0f}→{c1:.0f}% ({w0:.0f}→{w1:.0f})")
    print(f"  teste {a}: " + " | ".join(lin))
tt = tabela(hs, ss, False)
print("TABELA FINAL (4 anos; dentro da amostra):")
for i, a in enumerate(anos):
    lin = []
    for nivel in ("area", "total"):
        for nome in ("iguais", "exatas", "medicina"):
            c0, w0 = cob(tt, hs[i], ss[i], nivel, PESOS[nome], False); c1, w1 = cob(tt, hs[i], ss[i], nivel, PESOS[nome], True)
            lin.append(f"{nivel}/{nome}: {c0:.0f}→{c1:.0f}% ({w0:.0f}→{w1:.0f})")
    print(f"  {a}: " + " | ".join(lin))
