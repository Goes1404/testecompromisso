# Fotos reais de cartões para avaliar a leitura

Coloque aqui fotos de cartões-resposta **tiradas do jeito que a equipe tira no dia**
(celular, na mesa, com a luz da sala) e, ao lado de cada foto, um `.json` com o mesmo
nome dizendo o que está **realmente** marcado no papel (conferido por uma pessoa):

    sala3-aluno07.jpg
    sala3-aluno07.json   →   { "tipo": "aluno", "respostas": "CDDBD-DE*AEABEAABCAECDEACEEAEBDAEDDBADCBDECCABCDDCE" }

- uma letra por questão, em ordem; `-` = em branco; `*` = duas ou mais marcadas;
- para a foto do gabarito oficial use `"tipo": "gabarito"`.

Rodar (precisa da chave da OpenAI, a mesma da Vercel):

    OPENAI_API_KEY=... npx tsx scripts/avaliar-cartoes-reais.ts

Vale ter de 10 a 20 fotos variadas: cartão bem preenchido, marcação fraca, rasura,
duas marcadas, em branco, foto torta, foto com sombra, foto cortando a borda.

**Estas fotos têm nome de aluno menor de idade: esta pasta fica fora do git**
(`.gitignore`). Só este LEIA-ME é versionado. Apague as fotos depois da avaliação.
