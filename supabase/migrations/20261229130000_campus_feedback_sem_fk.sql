-- O relato do aluno não pode depender de o campus já ter texto revisado: a maioria dos campus
-- ainda não tem perfil, e o erro que o aluno aponta justamente pode ser a falta dele.
-- Sem a chave estrangeira, o relato é gravado mesmo sem linha em campus_perfis.
ALTER TABLE public.campus_feedback DROP CONSTRAINT IF EXISTS campus_feedback_campus_chave_fkey;
