import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireTeacherOrAdmin } from '@/lib/server-auth';
import { bateComBusca, carregarTudo, normalizarBusca } from '@/lib/carregar-tudo';

const admin = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

/**
 * Lançamento oficial do professor: idempotente (1 registro por aluno+prova,
 * source='teacher'). Substitui o upsert antigo (a UNIQUE user+exam foi
 * removida para permitir múltiplas tentativas do aluno). Não toca nas
 * tentativas do próprio aluno (source='self').
 */
async function saveTeacherAttempt(
  db: ReturnType<typeof admin>,
  row: { user_id: string; exam_id: string; score: number; total_questions: number; answers: unknown[]; tri_score?: number | null }
) {
  await db.from('exam_attempts')
    .delete()
    .eq('user_id', row.user_id)
    .eq('exam_id', row.exam_id)
    .eq('source', 'teacher');
  return db.from('exam_attempts').insert({
    ...row,
    source: 'teacher',
    completed_at: new Date().toISOString(),
  });
}

const norm = (s: string) =>
  (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();

const salaOrder = (s: string | null | undefined) => {
  const m = (s ?? '').match(/\d+/);
  return m ? Number(m[0]) : 9999;
};

const compareBySalaAndName = (
  a: { name: string; sala: string | null },
  b: { name: string; sala: string | null },
) => {
  const sa = salaOrder(a.sala);
  const sb = salaOrder(b.sala);
  if (sa !== sb) return sa - sb;
  const sc = (a.sala || '\uffff').localeCompare(b.sala || '\uffff', 'pt-BR', { numeric: true, sensitivity: 'base' });
  if (sc !== 0) return sc;
  return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
};

const matchesSalaFilter = (studentSala: string | null, rawFilter: string) => {
  const f = normalizarBusca(rawFilter).trim();
  if (!f) return true;
  if (f === '__sem_sala__') return !studentSala?.trim();
  const s = normalizarBusca(studentSala).trim();
  if (!s) return false;
  if (s === f) return true;
  const fNum = f.match(/^(?:sala\s*)?(\d+)$/);
  if (fNum) {
    const sNum = s.match(/^(?:sala\s*)?(\d+)$/);
    return sNum ? sNum[1] === fNum[1] : false;
  }
  return s.includes(f);
};

function bestMatch<T extends { id: string; name: string }>(target: string, profiles: T[]) {
  const tn = norm(target);
  const tokens = tn.split(' ');
  const exact = profiles.find(p => norm(p.name) === tn);
  if (exact) return { profile: exact, confidence: 'high' as const };
  if (tokens.length >= 2) {
    const t2 = tokens.slice(0, 2).join(' ');
    const hit = profiles.find(p => norm(p.name).startsWith(t2));
    if (hit) return { profile: hit, confidence: 'high' as const };
  }
  let best: typeof profiles[0] | null = null, bestScore = 0;
  for (const p of profiles) {
    const pt = norm(p.name).split(' ');
    const m = tokens.filter(t => pt.includes(t)).length;
    const score = m / Math.max(tokens.length, pt.length);
    if (score > bestScore) { bestScore = score; best = p; }
  }
  if (best && bestScore >= 0.75) return { profile: best, confidence: 'high' as const };
  if (best && bestScore >= 0.5) return { profile: best, confidence: 'low' as const };
  return null;
}

// GET: list exams OR get one exam with attempts
export async function GET(req: NextRequest) {
  const caller = await requireTeacherOrAdmin();
  if (!caller) return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });

  const db = admin();
  const { searchParams } = new URL(req.url);
  const examId = searchParams.get('examId');

  if (!examId) {
    // List all simulado_importado exams
    const { data, error } = await db.from('exams')
      .select('id, title, year, answer_key')
      .eq('exam_type', 'simulado_importado')
      .order('created_at', { ascending: false });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ exams: data });
  }

  // Get specific exam + all attempts + student names + distinct salas
  const [examRes, attemptsRes, salasRes] = await Promise.all([
    db.from('exams').select('id, title, year, answer_key').eq('id', examId).single(),
    db.from('exam_attempts')
      .select('id, user_id, score, answers, completed_at, profile:profiles!user_id(name)')
      .eq('exam_id', examId)
      .order('completed_at', { ascending: false }),
    carregarTudo<{ id: string; sala: string | null }>((de, ate) =>
      db.from('profiles').select('id, sala').eq('role', 'student').is('arquivado_em', null).order('id').range(de, ate),
    ),
  ]);

  if (examRes.error) return NextResponse.json({ error: examRes.error.message }, { status: 500 });
  const salas = [...new Set(salasRes.data.map(p => p.sala?.trim()).filter((s): s is string => !!s))]
    .sort((a, b) => salaOrder(a) - salaOrder(b) || a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));

  return NextResponse.json({ exam: examRes.data, attempts: attemptsRes.data || [], salas });
}

export async function POST(req: NextRequest) {
  const caller = await requireTeacherOrAdmin();
  if (!caller) return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });

  const db = admin();
  const body = await req.json();
  const { action } = body;

  // ── Save gabarito ──────────────────────────────────────────
  if (action === 'save_gabarito') {
    const { examId, answerKey } = body as { examId: string; answerKey: string[] };
    const { error } = await db.from('exams').update({ answer_key: answerKey }).eq('id', examId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  // ── Save score only (no per-question) ─────────────────────
  if (action === 'save_score') {
    const { examId, userId, score } = body as { examId: string; userId: string; score: number };
    const { error } = await saveTeacherAttempt(db, {
      user_id: userId, exam_id: examId, score, total_questions: 0, answers: [],
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  // ── Save full card (per-question answers) ─────────────────
  if (action === 'save_card') {
    const { examId, userId, selected, answerKey } = body as {
      examId: string; userId: string; selected: string[]; answerKey: string[];
    };
    const score = selected.filter((a, i) => a && a.toUpperCase() === (answerKey[i] || '').toUpperCase()).length;
    const answers = selected.map((s, i) => ({ q: i + 1, selected: s.toUpperCase() }));
    const { error } = await saveTeacherAttempt(db, {
      user_id: userId, exam_id: examId, score, total_questions: answerKey.length, answers,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true, score });
  }

  // ── Excel preview ──────────────────────────────────────────
  if (action === 'excel_preview') {
    const { rows } = body as { rows: string[][] };
    const headerRow = rows[0] || [];
    const normalizeHeader = (h: any) =>
      String(h ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    const nameIdx = headerRow.findIndex((h) => {
      const nh = normalizeHeader(h);
      return ["nome", "estudante", "aluno", "student", "name"].some((kw) => nh.includes(kw));
    });
    const finalNameIdx = nameIdx !== -1 ? nameIdx : 0;
    const salaIdx = headerRow.findIndex((h) => ['sala', 'turma', 'class', 'room'].some(kw => normalizeHeader(h).includes(kw)));

    const scoreIdx = headerRow.findIndex((h) => {
      const nh = normalizeHeader(h);
      return ["nota", "acertos", "pontos", "score", "points", "grade"].some((kw) => nh.includes(kw));
    });
    const finalScoreIdx = scoreIdx !== -1 ? scoreIdx : (finalNameIdx === 0 ? 1 : 0);

    const hasQHeaders = headerRow.some(h => {
      const nh = normalizeHeader(h);
      return nh.startsWith('q') && /\d+/.test(nh);
    });

    const dataRows = rows.slice(1);
    const { data: profiles } = await carregarTudo<{ id: string; name: string | null; sala: string | null }>((de, ate) =>
      db.from('profiles').select('id, name, sala').eq('role', 'student').is('arquivado_em', null).order('id').range(de, ate),
    );
    const list = profiles.map(p => ({ id: p.id, name: p.name || '', sala: p.sala })).filter(p => p.name);

    const results = dataRows.map(row => {
      const name = String(row[finalNameIdx] || '').trim();
      if (!name) return null;
      const sala = salaIdx >= 0 ? String(row[salaIdx] || '').trim() : '';
      const salaCandidates = sala ? list.filter(p => (p.sala || '').toLowerCase().includes(sala.toLowerCase())) : list;
      const match = bestMatch(name, salaCandidates.length ? salaCandidates : list);
      const isDetailed = hasQHeaders || (row.length > 3 && scoreIdx === -1);
      const scoreRaw = isDetailed ? null : Number(row[finalScoreIdx]);
      let answers: string[] | null = null;
      if (isDetailed) {
        answers = row.filter((_, idx) => idx !== finalNameIdx && idx !== salaIdx).map(v => (v || '').trim().toUpperCase());
      }
      return { name, sala, userId: match?.profile.id ?? null, matchedName: match?.profile.name ?? null, matchedSala: match?.profile.sala ?? null, confidence: match?.confidence ?? 'none', score: scoreRaw, answers, isDetailed };
    }).filter(Boolean);

    return NextResponse.json({ results });
  }

  if (action === 'search_students') {
    const { name, sala } = body as { name?: string; sala?: string };
    const qName = (name ?? '').trim();
    const qSala = (sala ?? '').trim();

    const { data, error } = await carregarTudo<{ id: string; name: string | null; full_name: string | null; sala: string | null; institution: string | null }>(
      (de, ate) =>
        db.from('profiles')
          .select('id, name, full_name, sala, institution')
          .eq('role', 'student')
          .is('arquivado_em', null)
          .order('id')
          .range(de, ate),
    );
    if (error) return NextResponse.json({ error: (error as { message?: string }).message || 'Erro ao buscar alunos' }, { status: 500 });

    const students = data
      .filter(p => {
        if (qSala && !matchesSalaFilter(p.sala, qSala)) return false;
        return qName ? bateComBusca({ name: p.name, full_name: p.full_name }, qName) : true;
      })
      .map(p => ({ id: p.id, name: p.name?.trim() || p.full_name?.trim() || 'Aluno', sala: p.sala, institution: p.institution }))
      .sort(compareBySalaAndName)
      .slice(0, qSala || qName ? 120 : 60);

    return NextResponse.json({ students });
  }

  // ── Excel apply ────────────────────────────────────────────
  if (action === 'excel_apply') {
    const { examId, entries, answerKey } = body as {
      examId: string;
      answerKey: string[] | null;
      entries: { userId: string; score: number | null; answers: string[] | null }[];
    };

    let ok = 0, err = 0;
    const appliedUserIds: string[] = [];
    for (const e of entries) {
      let score = e.score ?? 0;
      let answers: object[] = [];
      if (e.answers && answerKey) {
        score = e.answers.filter((a, i) => a && a.toUpperCase() === (answerKey[i] || '').toUpperCase()).length;
        answers = e.answers.map((s, i) => ({ q: i + 1, selected: s.toUpperCase() }));
      }
      const { error } = await saveTeacherAttempt(db, {
        user_id: e.userId, exam_id: examId, score, total_questions: answerKey?.length ?? 0, answers,
      });
      if (error) err++; else { ok++; appliedUserIds.push(e.userId); }
    }
    return NextResponse.json({ ok, err, appliedUserIds });
  }

  return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });
}
