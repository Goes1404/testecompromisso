"""Acertos -> faixa de nota, a partir dos microdados públicos do ENEM (INEP).
Uso: python3 -I faixas.py <microdados_AAAA.zip> <AAAA>   (lê o CSV direto do zip, em fluxo)"""
import csv, io, json, sys, collections
try:
    import zipfile_deflate64 as zipfile
except ImportError:
    import zipfile
import numpy as np

csv.field_size_limit(10**7)
caminho, ano = sys.argv[1], sys.argv[2]
AREAS = ("CN", "CH", "LC", "MT")
hits = {a: [] for a in AREAS}
notas = {a: [] for a in AREAS}
descartes = collections.Counter()
tam = collections.Counter()

with zipfile.ZipFile(caminho) as z:
    csvs = [n for n in z.namelist() if n.lower().endswith(".csv")]
    base = lambda n: n.replace("\\", "/").split("/")[-1].lower()
    # O arquivo certo é o dos participantes: RESULTADOS_AAAA.csv (2024+) ou MICRODADOS_ENEM_AAAA.csv (até 2023).
    # Nunca ITENS_PROVA: ele só descreve as questões, e o nome da PASTA também tem "microdados".
    nome = next(n for n in csvs if base(n).startswith("resultados")) if any(base(n).startswith("resultados") for n in csvs) else next(n for n in csvs if base(n).startswith("microdados"))
    print("lendo", nome, flush=True)
    with z.open(nome) as bruto:
        f = io.TextIOWrapper(bruto, encoding="latin-1", newline="")
        leitor = csv.reader(f, delimiter=";")
        cab = next(leitor)
        ix = {c: i for i, c in enumerate(cab)}
        falta = [c for a in AREAS for c in (f"TP_PRESENCA_{a}", f"TX_RESPOSTAS_{a}", f"TX_GABARITO_{a}", f"NU_NOTA_{a}") if c not in ix]
        if falta: print("COLUNAS AUSENTES:", falta); sys.exit(3)
        il = ix.get("TP_LINGUA")
        cols = {a: (ix[f"TP_PRESENCA_{a}"], ix[f"TX_RESPOSTAS_{a}"], ix[f"TX_GABARITO_{a}"], ix[f"NU_NOTA_{a}"]) for a in AREAS}
        conjunto = []
        for n, lin in enumerate(leitor, 1):
            linha_h, linha_s = [], []
            for a in AREAS:
                ip, ir, ig, inota = cols[a]
                if lin[ip] != "1": continue
                r, g, s = lin[ir], lin[ig], lin[inota].replace(",", ".")
                if not r or not g or not s: descartes[a + ":sem dado"] += 1; continue
                try: v = float(s)
                except ValueError: descartes[a + ":nota ruim"] += 1; continue
                if v <= 0: descartes[a + ":nota zero"] += 1; continue
                if a == "LC" and len(r) == 45 and len(g) == 50:
                    # 45 respostas = 5 da língua escolhida + 40 comuns. TP_LINGUA: 0 inglês (itens 1-5), 1 espanhol (6-10)
                    if il is None or lin[il] not in ("0", "1"): descartes["LC:sem língua"] += 1; continue
                    g = (g[0:5] if lin[il] == "0" else g[5:10]) + g[10:]
                if len(r) != len(g): descartes[a + ":tamanho diferente"] += 1; continue
                tam[(a, len(g))] += 1
                h = sum(1 for x, y in zip(r, g) if y == "X" or (x == y and x in "ABCDE"))  # X = item anulado: vale para todos
                hits[a].append(h); notas[a].append(v)
                linha_h.append(h); linha_s.append(v)
            if len(linha_h) == 4: conjunto.append(linha_h + linha_s)
            if n % 500000 == 0: print(f"{n} linhas", flush=True)

np.save(f"conjunto_{ano}.npy", np.array(conjunto, dtype=np.float32))
print("candidatos nas 4 áreas:", len(conjunto), flush=True)
saida = {"ano": int(ano), "areas": {}, "descartes": dict(descartes), "tamanhos": {f"{a}:{t}": c for (a, t), c in tam.items()}}
for a in AREAS:
    h, s = np.array(hits[a]), np.array(notas[a])
    linhas = []
    for k in range(0, 46):
        m = s[h == k]
        if len(m) == 0: linhas.append({"acertos": k, "n": 0}); continue
        p = np.percentile(m, [10, 25, 50, 75, 90])
        linhas.append({"acertos": k, "n": int(len(m)), "media": round(float(m.mean()), 1), "p10": round(float(p[0]), 1), "p25": round(float(p[1]), 1), "p50": round(float(p[2]), 1), "p75": round(float(p[3]), 1), "p90": round(float(p[4]), 1)})
    saida["areas"][a] = {"participantes": int(len(s)), "max_acertos": int(h.max()) if len(h) else None,
                         "corr_acertos_nota": round(float(np.corrcoef(h, s)[0, 1]), 4) if len(h) > 2 else None, "faixas": linhas}
json.dump(saida, open(f"faixas_{ano}.json", "w"), ensure_ascii=False)
print("FIM", ano, {a: (saida["areas"][a]["participantes"], saida["areas"][a]["max_acertos"], saida["areas"][a]["corr_acertos_nota"]) for a in AREAS}, flush=True)
