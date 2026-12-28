/**
 * Teste de interesses: "que áreas combinam com o que eu gosto de fazer?"
 *
 * Inspirado nos seis tipos de interesse profissional de Holland (RIASEC). NÃO é um teste psicológico
 * validado e não mede aptidão: serve para o aluno que não sabe por onde começar a procurar curso.
 * O resultado é uma sugestão para conversar com a coordenação/orientação, nunca uma decisão.
 *
 * LGPD (alunos menores): as respostas e o resultado NÃO são gravados em lugar nenhum — vivem só na
 * memória da tela e somem ao sair. Esta biblioteca é pura de propósito: não importa Supabase nem storage.
 */

export const TIPOS = ["R", "I", "A", "S", "E", "C"] as const;
export type Tipo = (typeof TIPOS)[number];

export interface Questao { id: number; tipo: Tipo; texto: string }
export interface Profissao {
  nome: string;
  /** O que a pessoa faz no dia a dia, em uma frase. Sem salário nem "empregabilidade": não temos esse dado. */
  faz: string;
}
export interface PerfilDeInteresse {
  tipo: Tipo; nome: string; resumo: string;
  /** Profissões que costumam combinar com o perfil (texto para o aluno). */
  profissoes: Profissao[];
  /** Palavras (já sem acento) para a busca de cursos do Meu SISU. */
  buscas: string[];
}

export const PERFIS: Record<Tipo, PerfilDeInteresse> = {
  R: {
    tipo: "R", nome: "Mão na massa",
    resumo: "Você gosta de coisas concretas: montar, construir, consertar, mexer com máquinas, plantas e natureza.",
    profissoes: [
      { nome: "Engenheiro(a) civil", faz: "Projeta e acompanha obras: prédios, pontes, estradas e saneamento." },
      { nome: "Engenheiro(a) mecânico(a) ou elétrico(a)", faz: "Cria e mantém máquinas, motores e sistemas de energia." },
      { nome: "Engenheiro(a) agrônomo(a)", faz: "Cuida de lavouras, solo e produção de alimentos." },
      { nome: "Técnico(a) de nível médio", faz: "Monta, testa e conserta equipamentos. Os cursos técnicos da ETEC levam a isso." },
    ],
    buscas: ["engenharia", "arquitetura", "agronomia", "tecnologia"],
  },
  I: {
    tipo: "I", nome: "Investigador(a)",
    resumo: "Você gosta de entender como as coisas funcionam, resolver problemas difíceis e pesquisar a fundo.",
    profissoes: [
      { nome: "Médico(a)", faz: "Diagnostica e trata doenças, e acompanha a saúde das pessoas." },
      { nome: "Pesquisador(a) em ciências", faz: "Investiga, testa hipóteses e publica o que descobre." },
      { nome: "Químico(a) ou biólogo(a)", faz: "Analisa substâncias e seres vivos em laboratório e na indústria." },
      { nome: "Desenvolvedor(a) de software", faz: "Escreve programas e sistemas que resolvem problemas do dia a dia." },
    ],
    buscas: ["fisica", "quimica", "biologia", "computacao", "matematica", "medicina"],
  },
  A: {
    tipo: "A", nome: "Criativo(a)",
    resumo: "Você gosta de criar, de se expressar e de fazer as coisas do seu jeito: imagem, texto, música, ideias novas.",
    profissoes: [
      { nome: "Designer", faz: "Cria a aparência de produtos, sites, embalagens e marcas." },
      { nome: "Jornalista", faz: "Apura, escreve e apresenta notícias e reportagens." },
      { nome: "Ator/atriz, músico ou diretor(a) de cinema", faz: "Cria e interpreta espetáculos, músicas e filmes." },
      { nome: "Fotógrafo(a) ou videomaker", faz: "Registra imagens e monta vídeos para pessoas e empresas." },
    ],
    buscas: ["design", "artes", "jornalismo", "musica", "cinema", "arquitetura"],
  },
  S: {
    tipo: "S", nome: "Pessoas e cuidado",
    resumo: "Você gosta de ajudar, ensinar, ouvir e trabalhar com gente, e se importa com a comunidade.",
    profissoes: [
      { nome: "Professor(a)", faz: "Planeja aulas e acompanha o aprendizado de crianças, jovens ou adultos." },
      { nome: "Psicólogo(a)", faz: "Escuta, acompanha e ajuda pessoas a lidar com dificuldades emocionais." },
      { nome: "Assistente social", faz: "Trabalha com famílias e comunidades para garantir direitos e apoio." },
      { nome: "Enfermeiro(a)", faz: "Cuida de pacientes, aplica tratamentos e organiza o trabalho da equipe de saúde." },
    ],
    buscas: ["pedagogia", "psicologia", "enfermagem", "servico social", "letras"],
  },
  E: {
    tipo: "E", nome: "Liderança e negócios",
    resumo: "Você gosta de liderar, decidir, convencer, empreender e alcançar metas ambiciosas.",
    profissoes: [
      { nome: "Administrador(a) ou gestor(a)", faz: "Organiza equipes, metas e recursos de empresas e projetos." },
      { nome: "Advogado(a)", faz: "Defende direitos e orienta pessoas e empresas sobre a lei." },
      { nome: "Publicitário(a) ou profissional de marketing", faz: "Planeja campanhas para divulgar marcas e produtos." },
      { nome: "Empreendedor(a)", faz: "Cria e toca o próprio negócio, da ideia à venda." },
    ],
    buscas: ["administracao", "direito", "economia", "relacoes internacionais", "publicidade"],
  },
  C: {
    tipo: "C", nome: "Organização e números",
    resumo: "Você gosta de ordem, planejamento, precisão e de trabalhar com números, dados e processos.",
    profissoes: [
      { nome: "Contador(a)", faz: "Registra as contas de empresas e cuida dos impostos e balanços." },
      { nome: "Analista de dados ou estatístico(a)", faz: "Organiza números e transforma dados em respostas para decisões." },
      { nome: "Analista financeiro(a) ou auditor(a)", faz: "Acompanha dinheiro, custos e controles de uma empresa." },
      { nome: "Analista de sistemas", faz: "Mapeia processos e organiza as ferramentas que uma empresa usa." },
    ],
    buscas: ["contabeis", "estatistica", "sistemas de informacao", "administracao", "economia"],
  },
};

/** Ordem fixa e misturada (R I A S E C, R I A S E C…): quatro por tipo, sem agrupar os tipos na tela. */
const POR_TIPO: Record<Tipo, string[]> = {
  R: [
    "Gosto de montar, consertar ou construir coisas com as mãos.",
    "Prefiro atividades ao ar livre a ficar o dia todo dentro de uma sala.",
    "Tenho curiosidade de entender como máquinas e aparelhos funcionam.",
    "Gosto de cuidar de plantas, de animais ou de uma horta.",
  ],
  I: [
    "Gosto de resolver problemas difíceis de matemática ou de lógica.",
    "Fico curioso(a) para descobrir por que as coisas acontecem (ciência).",
    "Gosto de pesquisar um assunto a fundo até entender bem.",
    "Me interesso por saber como o corpo humano funciona e como surgem as doenças.",
  ],
  A: [
    "Gosto de desenhar, pintar, fotografar ou criar coisas visuais.",
    "Gosto de escrever histórias, poemas, letras de música ou textos.",
    "Gosto de música, teatro, dança ou cinema, e de participar ou criar.",
    "Tenho muitas ideias diferentes e gosto de fazer as coisas do meu jeito.",
  ],
  S: [
    "Gosto de ajudar as pessoas quando elas têm um problema.",
    "Gosto de ensinar ou explicar as coisas para os colegas.",
    "Escuto bem os outros e as pessoas costumam me contar seus problemas.",
    "Me sinto bem trabalhando em grupo e fazendo coisas pela comunidade.",
  ],
  E: [
    "Gosto de liderar um grupo e de tomar decisões.",
    "Gosto de convencer as pessoas e de defender as minhas ideias.",
    "Tenho vontade de abrir o meu próprio negócio um dia.",
    "Gosto de competir e de buscar metas ambiciosas.",
  ],
  C: [
    "Gosto de manter as coisas organizadas (planilhas, listas, agenda).",
    "Me sinto bem seguindo regras e fazendo as tarefas com cuidado, sem erro.",
    "Gosto de trabalhar com números, dinheiro e contas.",
    "Prefiro um plano claro, com passos definidos, a improvisar.",
  ],
};

export const QUESTOES: Questao[] = (() => {
  const lista: Questao[] = [];
  const porRodada = POR_TIPO.R.length;
  for (let i = 0; i < porRodada; i++) for (const tipo of TIPOS) lista.push({ id: lista.length + 1, tipo, texto: POR_TIPO[tipo][i] });
  return lista;
})();

export const ESCALA = ["Nada a ver comigo", "Pouco a ver", "Mais ou menos", "Bastante a ver", "Tudo a ver comigo"] as const;
export const PONTOS_POR_TIPO = POR_TIPO.R.length * (ESCALA.length - 1); // 16

export type Respostas = Record<number, number>;

export interface ResultadoDoTeste {
  /** Pontos de cada tipo (0 a `PONTOS_POR_TIPO`). */
  pontos: Record<Tipo, number>;
  /** Tipos do mais forte ao mais fraco (empate: ordem R, I, A, S, E, C). */
  ordem: Tipo[];
  /** Os que entram como "seu perfil": os 2 primeiros e, se empatar com o 2º, o 3º também. */
  destaque: Tipo[];
  /** Respostas parecidas em tudo (ou tudo no zero): não há perfil a destacar. */
  semPerfil: boolean;
}

/** Só calcula com as 24 respostas, cada uma de 0 a 4. Resposta faltando ou fora da escala → null (nada é chutado). */
export function calcularInteresses(respostas: Respostas): ResultadoDoTeste | null {
  const pontos = Object.fromEntries(TIPOS.map((t) => [t, 0])) as Record<Tipo, number>;
  for (const q of QUESTOES) {
    const v = respostas[q.id];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v >= ESCALA.length) return null;
    pontos[q.tipo] += v;
  }
  const ordem = [...TIPOS].sort((a, b) => pontos[b] - pontos[a] || TIPOS.indexOf(a) - TIPOS.indexOf(b));
  const valores = ordem.map((t) => pontos[t]);
  const semPerfil = valores[0] === 0 || valores[0] - valores[valores.length - 1] <= 4;
  const destaque = semPerfil ? [] : ordem.slice(0, 2).concat(valores[2] === valores[1] ? [ordem[2]] : []);
  return { pontos, ordem, destaque, semPerfil };
}

/** Quantas respostas válidas já há (para a barra de progresso). */
export const respondidas = (respostas: Respostas) =>
  QUESTOES.filter((q) => Number.isInteger(respostas[q.id]) && respostas[q.id] >= 0 && respostas[q.id] < ESCALA.length).length;

export const AVISO_DO_TESTE =
  "Este teste não é um exame psicológico nem mede o que você sabe fazer: ele só mostra do que você diz gostar. " +
  "Use como ponto de partida e converse com a coordenação ou com o seu orientador. Suas respostas não ficam salvas em lugar nenhum.";
