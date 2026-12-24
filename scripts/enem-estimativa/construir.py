"""Monta a tabela de nota estimada por acertos a partir dos candidatos extraídos (extrair.py).

Uso: python3 construir.py <saida.json> <conjunto_AAAA.npy> [<conjunto_BBBB.npy> ...]

Cada .npy tem uma linha por candidato que fez as 4 provas: [acertos CN, CH, LC, MT, nota CN, CH, LC, MT].
A tabela guarda, para cada quantidade de acertos, a MÉDIA e a COVARIÂNCIA das notas (nunca um número
inventado): célula com menos de MIN_N candidatos fica vazia (null) e a tela diz "sem dados suficientes".
Ordem das áreas na saída = a do app: ling (LC), ch (CH), cn (CN), mat (MT).
"""
import json, sys
import numpy as np

MIN_N = 30
PISO_DA_ESCALA = 15  # só candidatos com 15+ acertos na área entram no deslocamento do ano
# colunas do .npy -> ordem do app (ling, ch, cn, mat)
ORDEM = [2, 1, 0, 3]
NOMES = ["ling", "ch", "cn", "mat"]
PARES = [(0, 0), (0, 1), (0, 2), (0, 3), (1, 1), (1, 2), (1, 3), (2, 2), (2, 3), (3, 3)]


def carregar_por_ano(caminhos):
    """Uma entrada por arquivo (= por ano): listas de acertos (n×4) e notas (n×4), na ordem do app."""
    hs, ss = [], []
    for c in caminhos:
        d = np.load(c).astype(np.float64)
        hs.append(d[:, ORDEM]); ss.append(d[:, [4 + i for i in ORDEM]])
    return hs, ss


def carregar(caminhos):
    hs, ss = carregar_por_ano(caminhos)
    return np.concatenate(hs), np.concatenate(ss)


def celulas(chave, X, kmax):
    """Por valor de `chave`: n, médias das colunas de X e matriz de covariância (amostral)."""
    n = np.bincount(chave, minlength=kmax + 1).astype(np.float64)
    nn = np.maximum(n, 1)
    m = X.shape[1]
    med = np.stack([np.bincount(chave, weights=X[:, j], minlength=kmax + 1) / nn for j in range(m)], 1)
    cov = np.zeros((kmax + 1, m, m))
    for i in range(m):
        for j in range(i, m):
            ex = np.bincount(chave, weights=X[:, i] * X[:, j], minlength=kmax + 1) / nn
            c = (ex - med[:, i] * med[:, j]) * n / np.maximum(n - 1, 1)
            cov[:, i, j] = cov[:, j, i] = c
    return n, med, cov


JANELA = 3  # suaviza a variância entre anos em ±3 valores de acertos


def entre_anos(meds, ns):
    """Variância ENTRE ANOS da média de cada célula (K+1 × m): é o quanto a escala da TRI andou de um ano
    para outro. Soma-se à variação dentro do ano: a faixa que ignora isso cobre bem menos que 80%.
    Célula sem dado em algum ano fica sem estimativa própria e herda a mediana (a faixa não encolhe por falta de dado)."""
    if len(meds) < 2:
        return np.zeros_like(meds[0])
    M = np.stack(meds)  # anos × K+1 × m
    N = np.stack(ns)    # anos × K+1
    M = np.where((N >= MIN_N)[:, :, None], M, np.nan)
    validos = (~np.isnan(M)).sum(axis=0)
    media = np.nanmean(M, axis=0)
    var = np.nansum((M - media) ** 2, axis=0) / np.maximum(validos - 1, 1)
    var[validos < 2] = np.nan
    suave = np.full_like(var, np.nan)
    K = var.shape[0]
    for k in range(K):
        a, b = max(0, k - JANELA), min(K, k + JANELA + 1)
        suave[k] = np.nanmean(var[a:b], axis=0) if not np.all(np.isnan(var[a:b])) else np.nan
    for j in range(var.shape[1]):
        col = suave[:, j]
        if np.isnan(col).any():
            col[np.isnan(col)] = np.nanmedian(var[:, j]) if not np.all(np.isnan(var[:, j])) else 0.0
    return suave


def r2(x):
    return round(float(x), 2)


def tabela(hs, ss, com_entre_anos=False):
    """hs, ss: listas (uma por ano) de acertos e notas (n×4, ordem do app). Devolve o dicionário da tabela.
    Média e covariância vêm de todos os anos juntos; o desvio de cada célula inclui a variância ENTRE anos."""
    hs = [h.astype(np.int64) for h in hs]
    h = np.concatenate(hs); s = np.concatenate(ss)

    area = {}
    resid = np.zeros_like(s)
    desloc = np.zeros((len(hs), 4))
    for i, a in enumerate(NOMES):
        n, med, cov = celulas(h[:, i], s[:, [i]], 45)
        por_ano = [celulas(hy[:, i], sy[:, [i]], 45) for hy, sy in zip(hs, ss)]
        tau2 = entre_anos([p[1] for p in por_ano], [p[0] for p in por_ano])[:, 0] * (1 if com_entre_anos else 0)
        area[a] = [[r2(med[k, 0]), r2(np.sqrt(max(cov[k, 0, 0], 0) + tau2[k]))] if n[k] >= MIN_N else None for k in range(46)]
        # resíduo dentro do ano: o deslocamento de escala de cada ano vai para `escala`, não para a correlação
        resid[:, i] = np.concatenate([sy[:, i] - p[1][hy[:, i], 0] for hy, sy, p in zip(hs, ss, por_ano)])
        for y, (hy, sy) in enumerate(zip(hs, ss)):
            m = hy[:, i] >= PISO_DA_ESCALA
            desloc[y][i] = float(np.mean(sy[m, i] - med[hy[m, i], 0]))
    rho_area = np.corrcoef(resid, rowvar=False)

    # dia 1 = ling + ch (0–90); dia 2 = cn + mat (0–90)
    dia = {}
    resid_dia = np.zeros_like(s)
    for nome, cols in (("d1", [0, 1]), ("d2", [2, 3])):
        chave = h[:, cols[0]] + h[:, cols[1]]
        n, med, cov = celulas(chave, s[:, cols], 90)
        por_ano = [celulas(hy[:, cols[0]] + hy[:, cols[1]], sy[:, cols], 90) for hy, sy in zip(hs, ss)]
        tau2 = entre_anos([p[1] for p in por_ano], [p[0] for p in por_ano]) * (1 if com_entre_anos else 0)
        dia[nome] = [[r2(med[k, 0]), r2(med[k, 1]), r2(cov[k, 0, 0] + tau2[k, 0]), r2(cov[k, 0, 1]), r2(cov[k, 1, 1] + tau2[k, 1])] if n[k] >= MIN_N else None for k in range(91)]
        resid_dia[:, cols] = np.concatenate([sy[:, cols] - p[1][hy[:, cols[0]] + hy[:, cols[1]]][:, :] for hy, sy, p in zip(hs, ss, por_ano)])
    cruzadas = [np.corrcoef(resid_dia[:, i], resid_dia[:, j])[0, 1] for i in (0, 1) for j in (2, 3)]

    total = h.sum(axis=1)
    n, med, cov = celulas(total, s, 180)
    por_ano = [celulas(hy.sum(axis=1), sy, 180) for hy, sy in zip(hs, ss)]
    tau2 = entre_anos([p[1] for p in por_ano], [p[0] for p in por_ano]) * (1 if com_entre_anos else 0)
    tot = []
    for k in range(181):
        if n[k] < MIN_N:
            tot.append(None)
        else:
            c = cov[k].copy()
            for i in range(4): c[i, i] += tau2[k, i]
            tot.append([r2(x) for x in med[k]] + [r2(c[i, j]) for i, j in PARES])
    return {
        "area": area, "dia": dia, "total": tot,
        "rhoArea": [[round(float(x), 4) for x in linha] for linha in rho_area],
        "rhoDia": round(float(np.mean(cruzadas)), 4),
        # deslocamento médio da nota de cada ano (linha) em cada área (ling, ch, cn, mat) em relação à média dos anos,
        # entre candidatos com 15+ acertos na área. É o tamanho do "ano de escala diferente" já visto.
        "escala": [[round(float(x), 1) for x in linha] for linha in desloc],
        "_rhoDiaCruzadas": [round(float(x), 4) for x in cruzadas],
    }


if __name__ == "__main__":
    saida, arquivos = sys.argv[1], sorted(sys.argv[2:], key=lambda a: int(a.split("_")[-1].split(".")[0]))
    hs, ss = carregar_por_ano(arquivos)
    h = np.concatenate(hs)
    t = tabela(hs, ss)
    t["versao"] = 2
    t["anos"] = sorted(int(a.split("_")[-1].split(".")[0]) for a in arquivos)
    t["candidatos"] = int(len(h))
    json.dump(t, open(saida, "w"), separators=(",", ":"), ensure_ascii=False)
    vazias = {k: sum(1 for c in (t["area"][k] if k in t["area"] else []) if c is None) for k in NOMES}
    print("candidatos:", len(h), "| células vazias por área:", vazias,
          "| dia1:", sum(c is None for c in t["dia"]["d1"]), "dia2:", sum(c is None for c in t["dia"]["d2"]),
          "| total:", sum(c is None for c in t["total"]), "de 181")
    print("rhoDia (pares cruzados):", t["_rhoDiaCruzadas"], "→ usado:", t["rhoDia"])
    print("escala por ano (ling, ch, cn, mat):", t["escala"])
    print("rhoArea:", np.round(np.array(t["rhoArea"]), 3).tolist())
