# Nota estimada por acertos: de onde vem e quanto vale (24/12/2026)

**Dados:** microdados públicos do INEP, ENEM 2022, 2023, 2024 e 2025, candidatos que fizeram as 4 provas
(11.224.316). Para cada nº de acertos (por área, por dia ou total) a tabela guarda média e covariância das
notas das 4 áreas, calculadas **dentro de cada ano** e juntadas. Célula com menos de 30 candidatos fica vazia.
Gerar de novo: `extrair.py` (um por ano) → `construir.py` → `public/enem-estimativa.json`.

## O que a tela mostra, em duas camadas
1. **Faixa típica**: 80% dos candidatos reais com os mesmos acertos, num ano de escala média.
2. **Faixa com a escala do ano**: a mesma faixa deslocada pelo pior e pelo melhor ano de escala já vistos
   (`escala`, por área). A TRI não é igual de um ano para o outro; para o mesmo nº de acertos a nota média por
   área já variou (2022–2025): Linguagens −8 a +8, Humanas −21 a +19, **Natureza −22 a +35**, **Matemática −19 a +26**.
   "Com folga" só sai se passar também no pior ano de escala; "longe" só se ficar longe também no melhor.

## Teste honesto (treina em 3 anos, testa no que ficou de fora) — `validar_escala.py`
Cobertura = % dos candidatos do ano de teste cuja nota ponderada real caiu dentro da faixa. Alvo da faixa típica: 80%.

| ano de teste | faixa típica (por área, pesos iguais) | com a escala do ano | largura típica → com escala |
|---|---|---|---|
| 2023 | 82% | 90% | 45 → 68 pts |
| 2024 | 89% | 97% | 47 → 71 pts |
| 2025 | 82% | 89% | 44 → 64 pts |
| **2022** | **57%** | **64%** | 47 → 51 pts |

Com pesos de exatas (Natureza e Matemática 3×): 2023 82→95%, 2024 87→99%, **2025 65→73%**, **2022 61→74%**.
Só pelo total de acertos (a informação mais pobre): 2023 82→90%, 2024 85→93%, 2025 86→92%, 2022 51→59%.

**Leitura:** em 3 dos 4 anos a faixa típica fica perto do nominal (80–89%) e a com escala cobre ~90–99%.
**2022 foi um ano fora do padrão** (Natureza e Matemática ~30 pontos acima dos outros três) e a tabela treinada
nos demais anos não o alcança; 2025 também escapa para quem pesa muito Natureza/Matemática (cursos de exatas).
Nenhuma tabela prevê a escala de 2026. Por isso a estimativa é sempre apresentada como faixa, com o aviso, e
é **substituída pela nota oficial** assim que o aluno a digita.

## Limites conhecidos
- Largura: a faixa típica tem 40–50 pontos (60–70 em cursos de exatas); a com escala, 60–110. Cortes ficam
  muitas vezes dentro dela: o resultado mais comum é "depende", e isso é o que os dados permitem dizer.
- Pouquíssimos acertos (célula com <30 candidatos): a tela diz que não há dados suficientes.
- Redação não sai de acertos: é a nota que o aluno espera.
- O grupo é o de quem fez as 4 provas; treineiros e outros casos atípicos não foram filtrados à parte.
