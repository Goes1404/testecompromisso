-- SISU 2027: cursos com pesos, nota de corte parcial do dia e as notas do ENEM
-- de cada aluno (pedido da coordenação, 24/12).
--
-- O SISU não oferece API e o servidor dele recusa leitura automática; então a
-- secretaria cola a planilha dos cursos uma vez e a das notas de corte todo dia
-- da inscrição (19 a 23/01/2027). A rota é `/api/admin/sisu`, só admin/staff.
--
--   1. `sisu_ofertas`  — um curso numa instituição, com os pesos das cinco áreas,
--      o bônus (%) e as notas mínimas, quando o curso tem. Dado público.
--   2. `sisu_cortes`   — a nota de corte de cada modalidade em cada dia. Guarda
--      todos os dias (não só o último) para mostrar quanto o corte andou.
--   3. `sisu_notas_enem` — as notas que o aluno digita (até uma linha por ano de
--      ENEM). Só o próprio aluno lê e escreve: é dado escolar dele.
--   4. `sisu_acertos_enem` — o que o aluno digita ANTES da nota oficial: os acertos
--      (por área, por dia ou só o total) e a redação esperada. Guarda só o que ele
--      digitou; a faixa de nota estimada é refeita na tela, para uma estimativa nunca
--      ficar parecendo oficial. Só o dono lê e escreve.
--   5. Fonte de cada número: `fonte`, `coletado_em` (e, nos cursos, `pesos_de_edicao`:
--      de que edição vieram os pesos — pesos de 2026 numa oferta de 2027 são provisórios).
--   6. `sisu_coletor` — o interruptor do coletor diário da inscrição (19 a 23/01/2027):
--      nasce DESLIGADO, e só o servidor mexe nele.
--   7. `sisu_cortes_anuais` — o corte FINAL de cada edição (2019 em diante) por curso e
--      modalidade, para a tendência "o corte sobe ou cai?". Leitura para qualquer logado.
--
-- Ofertas e cortes: leitura para qualquer logado, escrita só pelo servidor
-- (service_role ignora RLS). Quem não está logado não lê nada.

CREATE TABLE IF NOT EXISTS public.sisu_ofertas (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  edicao        INT  NOT NULL,
  -- Código do curso no SISU: é com ele que a planilha de notas de corte aponta.
  codigo        TEXT NOT NULL,
  instituicao   TEXT NOT NULL,
  sigla         TEXT,
  uf            CHAR(2),
  municipio     TEXT,
  curso         TEXT NOT NULL,
  grau          TEXT,
  turno         TEXT,
  peso_ling     NUMERIC(4,2) NOT NULL CHECK (peso_ling BETWEEN 0 AND 10),
  peso_ch       NUMERIC(4,2) NOT NULL CHECK (peso_ch   BETWEEN 0 AND 10),
  peso_cn       NUMERIC(4,2) NOT NULL CHECK (peso_cn   BETWEEN 0 AND 10),
  peso_mat      NUMERIC(4,2) NOT NULL CHECK (peso_mat  BETWEEN 0 AND 10),
  peso_red      NUMERIC(4,2) NOT NULL CHECK (peso_red  BETWEEN 0 AND 10),
  bonus_pct     NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (bonus_pct BETWEEN 0 AND 100),
  min_ling      NUMERIC(6,2) CHECK (min_ling BETWEEN 0 AND 1000),
  min_ch        NUMERIC(6,2) CHECK (min_ch   BETWEEN 0 AND 1000),
  min_cn        NUMERIC(6,2) CHECK (min_cn   BETWEEN 0 AND 1000),
  min_mat       NUMERIC(6,2) CHECK (min_mat  BETWEEN 0 AND 1000),
  min_red       NUMERIC(6,2) CHECK (min_red  BETWEEN 0 AND 1000),
  -- Texto da busca (minúsculo, sem acento), montado pelo servidor na importação.
  busca         TEXT NOT NULL DEFAULT '',
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sisu_ofertas_pesos_nao_zerados
    CHECK (peso_ling + peso_ch + peso_cn + peso_mat + peso_red > 0),
  CONSTRAINT uq_sisu_ofertas_edicao_codigo UNIQUE (edicao, codigo)
);
-- Sem índice na busca de propósito: são poucas dezenas de milhares de linhas e o
-- `ilike '%palavra%'` varre isso em milissegundos. Índice de trigrama exigiria
-- extensão a mais no banco para ganho nenhum.
CREATE INDEX IF NOT EXISTS idx_sisu_ofertas_uf ON public.sisu_ofertas(edicao, uf);

CREATE TABLE IF NOT EXISTS public.sisu_cortes (
  oferta_id   UUID NOT NULL REFERENCES public.sisu_ofertas(id) ON DELETE CASCADE,
  -- "AC" = ampla concorrência; as demais são os códigos que o SISU usa nas cotas.
  modalidade  TEXT NOT NULL,
  data        DATE NOT NULL,
  nota_corte  NUMERIC(6,2) NOT NULL CHECK (nota_corte > 0 AND nota_corte <= 1000),
  vagas       INT CHECK (vagas IS NULL OR vagas >= 0),
  lancado_em  TIMESTAMPTZ NOT NULL DEFAULT now(),
  lancado_por UUID,
  PRIMARY KEY (oferta_id, modalidade, data)
);
CREATE INDEX IF NOT EXISTS idx_sisu_cortes_data ON public.sisu_cortes(data);

CREATE TABLE IF NOT EXISTS public.sisu_notas_enem (
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ano        INT  NOT NULL CHECK (ano BETWEEN 2009 AND 2100),
  ling       NUMERIC(6,2) NOT NULL CHECK (ling BETWEEN 0 AND 1000),
  ch         NUMERIC(6,2) NOT NULL CHECK (ch   BETWEEN 0 AND 1000),
  cn         NUMERIC(6,2) NOT NULL CHECK (cn   BETWEEN 0 AND 1000),
  mat        NUMERIC(6,2) NOT NULL CHECK (mat  BETWEEN 0 AND 1000),
  red        NUMERIC(6,2) NOT NULL CHECK (red  BETWEEN 0 AND 1000),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ano)
);

ALTER TABLE public.sisu_ofertas    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sisu_cortes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sisu_notas_enem ENABLE ROW LEVEL SECURITY;

-- Cursos e cortes: qualquer logado lê; ninguém escreve pelo cliente.
DROP POLICY IF EXISTS sisu_ofertas_ler ON public.sisu_ofertas;
CREATE POLICY sisu_ofertas_ler ON public.sisu_ofertas FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS sisu_cortes_ler ON public.sisu_cortes;
CREATE POLICY sisu_cortes_ler ON public.sisu_cortes FOR SELECT TO authenticated USING (true);

-- Notas do ENEM: só o dono.
DROP POLICY IF EXISTS sisu_notas_dono_ler ON public.sisu_notas_enem;
CREATE POLICY sisu_notas_dono_ler ON public.sisu_notas_enem FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS sisu_notas_dono_inserir ON public.sisu_notas_enem;
CREATE POLICY sisu_notas_dono_inserir ON public.sisu_notas_enem FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS sisu_notas_dono_alterar ON public.sisu_notas_enem;
CREATE POLICY sisu_notas_dono_alterar ON public.sisu_notas_enem FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS sisu_notas_dono_apagar ON public.sisu_notas_enem;
CREATE POLICY sisu_notas_dono_apagar ON public.sisu_notas_enem FOR DELETE TO authenticated USING (auth.uid() = user_id);

REVOKE ALL ON public.sisu_ofertas, public.sisu_cortes, public.sisu_notas_enem FROM anon;
GRANT SELECT ON public.sisu_ofertas, public.sisu_cortes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sisu_notas_enem TO authenticated;

-- ── Fonte de cada número ─────────────────────────────────────────────────────
-- Separado do CREATE TABLE de propósito: assim esta migration também vale onde a
-- primeira versão (sem estas colunas) já tiver sido aplicada. Tudo opcional: a
-- importação antiga continua funcionando sem preencher nada.
ALTER TABLE public.sisu_ofertas ADD COLUMN IF NOT EXISTS fonte TEXT;
ALTER TABLE public.sisu_ofertas ADD COLUMN IF NOT EXISTS coletado_em DATE;
ALTER TABLE public.sisu_ofertas ADD COLUMN IF NOT EXISTS pesos_de_edicao INT
  CHECK (pesos_de_edicao IS NULL OR pesos_de_edicao BETWEEN 2009 AND 2100);
ALTER TABLE public.sisu_cortes  ADD COLUMN IF NOT EXISTS fonte TEXT;
ALTER TABLE public.sisu_cortes  ADD COLUMN IF NOT EXISTS coletado_em DATE;

-- ── Corte final de cada edição (tendência) ──────────────────────────────────
-- Uma linha por curso, modalidade e ano (1º semestre). Dado público, só o servidor grava.
-- O rótulo da modalidade muda quando a regra das cotas muda (renda "até 1,5 SM" virou "até 1 SM"):
-- a tendência compara sempre a MESMA modalidade, então série de cota pode ter menos pontos.
CREATE TABLE IF NOT EXISTS public.sisu_cortes_anuais (
  oferta_id   UUID NOT NULL REFERENCES public.sisu_ofertas(id) ON DELETE CASCADE,
  ano         INT  NOT NULL CHECK (ano BETWEEN 2009 AND 2100),
  modalidade  TEXT NOT NULL,
  nota_corte  NUMERIC(6,2) NOT NULL CHECK (nota_corte > 0 AND nota_corte <= 1000),
  vagas       INT CHECK (vagas IS NULL OR vagas >= 0),
  fonte       TEXT,
  coletado_em DATE,
  lancado_em  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (oferta_id, modalidade, ano)
);
CREATE INDEX IF NOT EXISTS idx_sisu_cortes_anuais_ano ON public.sisu_cortes_anuais(ano);
ALTER TABLE public.sisu_cortes_anuais ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sisu_cortes_anuais_ler ON public.sisu_cortes_anuais;
CREATE POLICY sisu_cortes_anuais_ler ON public.sisu_cortes_anuais FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.sisu_cortes_anuais FROM anon;
GRANT SELECT ON public.sisu_cortes_anuais TO authenticated;

-- ── Acertos do aluno (estimativa enquanto não há nota oficial) ──────────────
-- Um nível de informação por linha: 'area' (4 números de 0 a 45), 'dia' (2 de 0 a 90)
-- ou 'total' (1 de 0 a 180). O CHECK impede misturar: quem diz "por área" tem as quatro
-- áreas e nada mais, para a tela nunca escolher qual número valer.
CREATE TABLE IF NOT EXISTS public.sisu_acertos_enem (
  user_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ano       INT  NOT NULL CHECK (ano BETWEEN 2009 AND 2100),
  nivel     TEXT NOT NULL CHECK (nivel IN ('area', 'dia', 'total')),
  ac_ling   SMALLINT CHECK (ac_ling BETWEEN 0 AND 45),
  ac_ch     SMALLINT CHECK (ac_ch   BETWEEN 0 AND 45),
  ac_cn     SMALLINT CHECK (ac_cn   BETWEEN 0 AND 45),
  ac_mat    SMALLINT CHECK (ac_mat  BETWEEN 0 AND 45),
  ac_dia1   SMALLINT CHECK (ac_dia1 BETWEEN 0 AND 90),
  ac_dia2   SMALLINT CHECK (ac_dia2 BETWEEN 0 AND 90),
  ac_total  SMALLINT CHECK (ac_total BETWEEN 0 AND 180),
  -- A redação não sai de acertos: é a nota que o aluno espera (ou a média das redações dele).
  redacao   NUMERIC(6,2) NOT NULL CHECK (redacao BETWEEN 0 AND 1000),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ano),
  CONSTRAINT sisu_acertos_nivel_coerente CHECK (
    (nivel = 'area'  AND ac_ling IS NOT NULL AND ac_ch IS NOT NULL AND ac_cn IS NOT NULL AND ac_mat IS NOT NULL
                     AND ac_dia1 IS NULL AND ac_dia2 IS NULL AND ac_total IS NULL)
 OR (nivel = 'dia'   AND ac_dia1 IS NOT NULL AND ac_dia2 IS NOT NULL
                     AND ac_ling IS NULL AND ac_ch IS NULL AND ac_cn IS NULL AND ac_mat IS NULL AND ac_total IS NULL)
 OR (nivel = 'total' AND ac_total IS NOT NULL
                     AND ac_ling IS NULL AND ac_ch IS NULL AND ac_cn IS NULL AND ac_mat IS NULL
                     AND ac_dia1 IS NULL AND ac_dia2 IS NULL)
  )
);
ALTER TABLE public.sisu_acertos_enem ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sisu_acertos_dono_ler ON public.sisu_acertos_enem;
CREATE POLICY sisu_acertos_dono_ler ON public.sisu_acertos_enem FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS sisu_acertos_dono_inserir ON public.sisu_acertos_enem;
CREATE POLICY sisu_acertos_dono_inserir ON public.sisu_acertos_enem FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS sisu_acertos_dono_alterar ON public.sisu_acertos_enem;
CREATE POLICY sisu_acertos_dono_alterar ON public.sisu_acertos_enem FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS sisu_acertos_dono_apagar ON public.sisu_acertos_enem;
CREATE POLICY sisu_acertos_dono_apagar ON public.sisu_acertos_enem FOR DELETE TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.sisu_acertos_enem FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sisu_acertos_enem TO authenticated;

-- ── Interruptor do coletor diário ───────────────────────────────────────────
-- Uma linha só. Nasce DESLIGADO: o coletor não roda por engano; a secretaria liga para a
-- inscrição e desliga quando quiser. Sem policy e sem GRANT: só o servidor (service_role) lê e grava.
CREATE TABLE IF NOT EXISTS public.sisu_coletor (
  id             SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ligado         BOOLEAN NOT NULL DEFAULT false,
  ultima_rodada_em TIMESTAMPTZ,
  ultimo_status  TEXT,
  atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_por UUID
);
INSERT INTO public.sisu_coletor (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.sisu_coletor ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sisu_coletor FROM anon, authenticated;

-- O corte mais recente de cada modalidade. `security_invoker` faz a view obedecer
-- à RLS de quem consulta (sem isso ela rodaria com o dono e ignoraria a regra).
CREATE OR REPLACE VIEW public.sisu_cortes_atuais WITH (security_invoker = true) AS
  SELECT DISTINCT ON (oferta_id, modalidade)
         oferta_id, modalidade, data, nota_corte, vagas, fonte, coletado_em
    FROM public.sisu_cortes
   ORDER BY oferta_id, modalidade, data DESC;
REVOKE ALL ON public.sisu_cortes_atuais FROM anon;
GRANT SELECT ON public.sisu_cortes_atuais TO authenticated;

-- Conferência: tudo deve aparecer como "ok" (a linha do coletor deve vir com ligado = false).
SELECT 'sisu_ofertas' AS item, to_regclass('public.sisu_ofertas') IS NOT NULL AS ok
UNION ALL SELECT 'sisu_cortes', to_regclass('public.sisu_cortes') IS NOT NULL
UNION ALL SELECT 'sisu_notas_enem', to_regclass('public.sisu_notas_enem') IS NOT NULL
UNION ALL SELECT 'sisu_acertos_enem', to_regclass('public.sisu_acertos_enem') IS NOT NULL
UNION ALL SELECT 'sisu_cortes_anuais', to_regclass('public.sisu_cortes_anuais') IS NOT NULL
UNION ALL SELECT 'sisu_coletor (desligado)', EXISTS (SELECT 1 FROM public.sisu_coletor WHERE id = 1 AND ligado = false)
UNION ALL SELECT 'sisu_cortes_atuais', to_regclass('public.sisu_cortes_atuais') IS NOT NULL
UNION ALL SELECT 'colunas de fonte', (SELECT count(*) FROM information_schema.columns
   WHERE table_schema = 'public' AND column_name IN ('fonte', 'coletado_em', 'pesos_de_edicao')
     AND table_name IN ('sisu_ofertas', 'sisu_cortes')) = 5;
