-- "Mais detalhes" do campus no Meu SISU: panorama da cidade e do campus, com fontes e status.
-- Os textos são gerados com IA a partir de fontes coletadas antes (site oficial, IBGE, verbetes públicos).
-- Só aparecem para o aluno os textos com status diferente de 'rascunho'. Escrita só pelo service_role.

CREATE TABLE IF NOT EXISTS public.campus_perfis (
  campus_chave text PRIMARY KEY,                    -- sigla|municipio|uf, normalizados (ver src/lib/campus-perfil.ts)
  instituicao text NOT NULL,
  sigla text,
  uf text NOT NULL,
  municipio text NOT NULL,
  ibge jsonb NOT NULL DEFAULT '{}'::jsonb,          -- população, área etc., com ano e fonte
  secoes jsonb NOT NULL DEFAULT '[]'::jsonb,        -- [{titulo, paragrafos:[{texto, fontes:[id]}]}]
  fontes jsonb NOT NULL DEFAULT '[]'::jsonb,        -- [{id, titulo, url, consultada_em}]
  status text NOT NULL DEFAULT 'rascunho'
    CHECK (status IN ('rascunho', 'gerado', 'revisado', 'confirmado_pela_instituicao')),
  gerado_em timestamptz NOT NULL DEFAULT now(),
  revisado_por text,
  revisado_em timestamptz,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.campus_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_chave text NOT NULL REFERENCES public.campus_perfis(campus_chave) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  mensagem text NOT NULL CHECK (char_length(mensagem) BETWEEN 10 AND 600),
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS campus_feedback_campus_idx ON public.campus_feedback (campus_chave, criado_em DESC);

ALTER TABLE public.campus_perfis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campus_feedback ENABLE ROW LEVEL SECURITY;

-- Aluno logado lê só o que já foi revisado ou confirmado (rascunho e gerado não saem para o aluno).
DROP POLICY IF EXISTS campus_perfis_leitura_publica ON public.campus_perfis;
CREATE POLICY campus_perfis_leitura_publica ON public.campus_perfis
  FOR SELECT TO authenticated
  USING (status IN ('revisado', 'confirmado_pela_instituicao'));

-- Equipe (admin/staff/teacher) vê tudo, inclusive rascunhos, para revisar.
DROP POLICY IF EXISTS campus_perfis_equipe_le ON public.campus_perfis;
CREATE POLICY campus_perfis_equipe_le ON public.campus_perfis
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text IN ('admin', 'staff', 'teacher')));

-- Feedback: aluno registra o próprio; só a equipe lê. Ninguém edita nem apaga pela API do aluno.
DROP POLICY IF EXISTS campus_feedback_insere_proprio ON public.campus_feedback;
CREATE POLICY campus_feedback_insere_proprio ON public.campus_feedback
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS campus_feedback_equipe_le ON public.campus_feedback;
CREATE POLICY campus_feedback_equipe_le ON public.campus_feedback
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text IN ('admin', 'staff', 'teacher')));
