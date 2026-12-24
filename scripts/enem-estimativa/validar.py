"""Valida a nota estimada por acertos contra candidatos REAIS que a tabela nunca viu.

Uso: python3 validar.py <treino.npy[,treino2.npy]> <teste.npy>
Treina a tabela num ano e testa em outro (como será em 2026: escala de um ano que a tabela não conhece).
Para cada nível de informação (por área, por dia, só o total) e vários conjuntos de pesos de curso, mede:
  - cobertura: % dos candidatos cuja nota ponderada real caiu dentro da faixa de 80% (alvo: 80%)
  - largura média da faixa (pontos)  - viés (média de real − estimado)
e a cobertura por faixa de acertos (a faixa de poucos acertos é a menos confiável).
A conta é a MESMA de src/lib/sisu-estimativa.ts (faixaPonderada), vetorizada.
"""
import sys
import numpy as np
from construir import carregar_por_ano, tabela, PARES

Z80 = 1.2815515655446004
PESOS = {"iguais": (1, 1, 1, 1), "exatas": (1, 1, 3, 3), "humanas": (3, 3, 1, 1), "medicina": (3, 3, 2, 2)}
FAIXAS = [(0, 60), (60, 90), (90, 120), (120, 150), (150, 181)]


def arr_area(t, a):
    m = np.full(46, np.nan); sd = np.full(46, np.nan)
    for k, c in enumerate(t["area"][a]):
        if c is not None: m[k], sd[k] = c
    return m, sd


def prever(t, h, nivel, w, fator=1.0):
    """Média e desvio previstos da nota ponderada (sem redação) para cada candidato."""
    w = np.array(w, dtype=float); soma = w.sum(); h = h.astype(int)
    n = len(h)
    if nivel == "area":
        mu = np.zeros(n); sd = np.zeros((n, 4))
        for i, a in enumerate(["ling", "ch", "cn", "mat"]):
            m, s = arr_area(t, a); mu += w[i] * m[h[:, i]]; sd[:, i] = s[h[:, i]]
        rho = np.array(t["rhoArea"])
        var = np.zeros(n)
        for i in range(4):
            for j in range(4):
                var += w[i] * w[j] * (sd[:, i] ** 2 if i == j else rho[i, j] * sd[:, i] * sd[:, j])
        return mu / soma, np.sqrt(var) / soma * fator
    if nivel == "dia":
        cel = {}
        for nome in ("d1", "d2"):
            A = np.full((91, 5), np.nan)
            for k, c in enumerate(t["dia"][nome]):
                if c is not None: A[k] = c
            cel[nome] = A
        k1 = h[:, 0] + h[:, 1]; k2 = h[:, 2] + h[:, 3]
        c1, c2 = cel["d1"][k1], cel["d2"][k2]
        mu = w[0] * c1[:, 0] + w[1] * c1[:, 1] + w[2] * c2[:, 0] + w[3] * c2[:, 1]
        v = np.stack([c1[:, 2], c1[:, 4], c2[:, 2], c2[:, 4]], 1)  # variâncias por área
        cov = np.zeros((n, 4, 4))
        for i in range(4): cov[:, i, i] = v[:, i]
        cov[:, 0, 1] = cov[:, 1, 0] = c1[:, 3]; cov[:, 2, 3] = cov[:, 3, 2] = c2[:, 3]
        for i in (0, 1):
            for j in (2, 3): cov[:, i, j] = cov[:, j, i] = t["rhoDia"] * np.sqrt(v[:, i] * v[:, j])
        var = np.einsum("i,nij,j->n", w, cov, w)
        return mu / soma, np.sqrt(np.maximum(var, 0)) / soma * fator
    A = np.full((181, 14), np.nan)
    for k, c in enumerate(t["total"]):
        if c is not None: A[k] = c
    c = A[h.sum(axis=1)]
    mu = c[:, :4] @ w
    cov = np.zeros((n, 4, 4))
    for idx, (i, j) in enumerate(PARES): cov[:, i, j] = cov[:, j, i] = c[:, 4 + idx]
    var = np.einsum("i,nij,j->n", w, cov, w)
    return mu / soma, np.sqrt(np.maximum(var, 0)) / soma * fator


def medir(t, h, s, fator=None):
    fator = fator or {}
    total = h.sum(axis=1)
    linhas = []
    for nivel in ("area", "dia", "total"):
        for nome, w in PESOS.items():
            mu, sd = prever(t, h, nivel, w, fator.get(nivel, 1.0))
            real = s @ np.array(w, dtype=float) / sum(w)
            ok = ~np.isnan(mu)
            dentro = np.abs(real - mu) <= Z80 * sd
            linhas.append((nivel, nome, 100 * ok.mean(), 100 * dentro[ok].mean(), (2 * Z80 * sd[ok]).mean(), (real - mu)[ok].mean()))
    return linhas


def por_faixa(t, h, s, nivel, w=(1, 1, 1, 1), fator=1.0):
    mu, sd = prever(t, h, nivel, w, fator)
    real = s @ np.array(w, dtype=float) / sum(w)
    tot = h.sum(axis=1); out = []
    for a, b in FAIXAS:
        m = (tot >= a) & (tot < b) & ~np.isnan(mu)
        if m.sum() < 500: out.append((a, b, int(m.sum()), None, None)); continue
        out.append((a, b, int(m.sum()), 100 * (np.abs(real[m] - mu[m]) <= Z80 * sd[m]).mean(), (2 * Z80 * sd[m]).mean()))
    return out


def relatorio(rotulo, t, h_te, s_te, fator=None):
    print(f"\n=== {rotulo} ===")
    print(f"{'nível':6} {'pesos':9} {'com dado':>9} {'cobertura':>10} {'largura':>8} {'viés':>7}")
    for nivel, nome, cd, cob, larg, vies in medir(t, h_te, s_te, fator):
        print(f"{nivel:6} {nome:9} {cd:8.1f}% {cob:9.1f}% {larg:8.1f} {vies:7.1f}")
    for nivel in ("area", "dia", "total"):
        print(f"  por faixa de acertos totais — {nivel}, pesos iguais:", end=" ")
        partes = []
        for a, b, n, cob, larg in por_faixa(t, h_te, s_te, nivel, fator=(fator or {}).get(nivel, 1.0)):
            partes.append(f"{a}–{b - 1}: " + ("poucos casos" if cob is None else f"{cob:.0f}% (±{larg / 2:.0f})"))
        print(" | ".join(partes))


if __name__ == "__main__":
    # uso: validar.py <ano1.npy,ano2.npy,...>   → "deixa um ano de fora": treina nos outros, testa nele
    arquivos = sys.argv[1].split(",")
    hs, ss = carregar_por_ano(arquivos)
    for i, arq in enumerate(arquivos):
        tr = [k for k in range(len(arquivos)) if k != i]
        t = tabela([hs[k] for k in tr], [ss[k] for k in tr])
        relatorio(f"treino {[arquivos[k].split('_')[-1][:4] for k in tr]} → teste {arq.split('_')[-1][:4]}", t, hs[i], ss[i])
