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

-- O corte mais recente de cada modalidade. `security_invoker` faz a view obedecer
-- à RLS de quem consulta (sem isso ela rodaria com o dono e ignoraria a regra).
CREATE OR REPLACE VIEW public.sisu_cortes_atuais WITH (security_invoker = true) AS
  SELECT DISTINCT ON (oferta_id, modalidade)
         oferta_id, modalidade, data, nota_corte, vagas
    FROM public.sisu_cortes
   ORDER BY oferta_id, modalidade, data DESC;
REVOKE ALL ON public.sisu_cortes_atuais FROM anon;
GRANT SELECT ON public.sisu_cortes_atuais TO authenticated;
