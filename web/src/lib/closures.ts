// 임시 휴관 공지(closures 표): 기관 게시판의 휴관 공지를 NoticeLens 가 읽어 검증을 통과한 것만 받는다.
// - 읽기: 목록·첫 화면·목록 배지는 10분 캐시 하나를 같이 쓴다. 시설 쪽은 그 캐시에 이 시설이 있을 때만 색인 (facility_id, end_date) 로 한 번 읽는다.
// - 쓰기: /api/ingest 의 closures* op (같은 Bearer 키). 공지 한 건의 행은 한 요청에 모두 담아 보낸다.
import { cached, uncache } from './db';
import { kstNow, sha, sidoEn, ymd } from './util';

export interface ClosureRow {
  id: string; facility_id: string; facility_name: string; org: string; sido: string; sido_en: string; sigungu: string;
  start_date: string; end_date: string; open_ended: number; start_time: string; end_time: string;
  scope: string; parts: string; reason: string; source_url: string; posted: string; received_at: string;
  // 시설 쪽에서만 읽는 열(목록 캐시에는 없다)
  exceptions?: string; quote?: string; title?: string; checks?: string; model?: string;
  // 목록용(시설과 이어졌을 때)
  f_name?: string; f_cat?: string; f_sido_en?: string; f_sido?: string; f_sigungu?: string;
}
export type MarkKind = 'now' | 'hours' | 'part' | 'soon';
export interface Mark { kind: MarkKind; label: string; sub: string; row: ClosureRow }

const COLS = 'id, facility_id, facility_name, org, sido, sido_en, sigungu, start_date, end_date, open_ended, start_time, end_time, scope, parts, reason, exceptions, quote, title, source_url, posted, checks, model, received_at';
/** 목록·배지·첫 화면이 쓰는 열만(근거 문구·글 제목·검증 결과는 시설 쪽에서만 읽는다 → 캐시 한 줄이 작게 유지된다) */
const LIST_COLS = 'id, facility_id, facility_name, org, sido, sido_en, sigungu, start_date, end_date, open_ended, start_time, end_time, scope, parts, reason, source_url, posted, received_at';
const CACHE_KEY = 'c:closures:current';
const WD = '일월화수목금토';
const DAY = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 끝나는 날이 공지에 없을 때 표시를 유지하는 날수. 지나면 읽기에서 빠진다(다시 받으면 이어진다). */
export const OPEN_END_DAYS = 60;

const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const realDate = (s: string) => DATE_RE.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

// ---------- 표시 ----------
export function arr(json?: string | null): string[] {
  try { const v = JSON.parse(json || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : []; } catch { return []; }
}
export function obj(json?: string | null): any {
  try { const v = JSON.parse(json || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
/** '12/28(월)'. 기준 날짜(ref)와 해가 다르면 '2027년 1/4(월)'. */
export function dayText(date: string, ref: string): string {
  const d = new Date(date + 'T00:00:00Z');
  const md = `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WD[d.getUTCDay()]})`;
  return date.slice(0, 4) === ref.slice(0, 4) ? md : `${date.slice(0, 4)}년 ${md}`;
}
/** 기간을 한 줄로: '12/28(월) ~ 2027년 1/1(금)', '12/28(월) 13:00부터 · 끝나는 날은 공지에 없음' */
export function periodText(r: ClosureRow, today: string): string {
  const s = dayText(r.start_date, today) + (r.start_time ? ` ${r.start_time}` : '');
  if (r.open_ended) return `${s}부터 · 끝나는 날은 공지에 없음`;
  if (r.end_date === r.start_date) return r.start_time || r.end_time ? `${dayText(r.start_date, today)} ${r.start_time || ''}~${r.end_time || ''}`.trim() : s + ' 하루';
  return `${s} ~ ${dayText(r.end_date, r.start_date)}${r.end_time ? ` ${r.end_time}` : ''}`; // 끝일의 해는 시작일과 다를 때만
}
export function scopeText(r: ClosureRow): string {
  if (r.scope !== 'partial') return '전체 휴관';
  const p = arr(r.parts);
  return p.length ? `일부 휴관(${p.join(', ')})` : '일부 휴관';
}
/** 검증 결과를 짧은 말로. 받은 것은 모두 검증을 통과한 것이고, 여기서는 어떤 확인을 거쳤는지만 보여 준다. */
export function checkPills(r: ClosureRow): string[] {
  const c = obj(r.checks);
  const out: string[] = [];
  if (c.date_in === 'image') out.push('공지 그림에서 읽음');
  else if (c.date_in === 'attachment') out.push('첨부 문서에서 읽음');
  if (c.weekday === true) out.push('날짜·요일 달력 대조 통과');
  if (c.cross) out.push('두 번째 모델 교차 확인 통과');
  return out;
}
/** 상자 아래 안내 한 줄의 앞머리: 읽은 것이 공지 그림인지 첨부 문서인지(둘 다 있으면 둘 다). */
export function readFrom(rows: ClosureRow[]): string {
  const k = new Set(rows.map((r) => obj(r.checks).date_in));
  if (k.has('attachment')) return k.size > 1 ? '공지 그림·첨부 문서를' : '공지 첨부 문서를';
  return '공지 그림을';
}
/** 한 시설의 공지들(게시, 끝일 >= 오늘)로 오늘 상태를 정한다. 없으면 null. soonDays: 며칠 안에 시작하는 것까지 「예정」으로 볼지. */
export function markOf(rows: ClosureRow[], today: string, soonDays = 14): Mark | null {
  const live = rows.filter((r) => r.end_date >= today);
  const cur = live.filter((r) => r.start_date <= today);
  const tail = (r: ClosureRow) => `${periodText(r, today)}${r.reason ? ' · ' + r.reason : ''} · 공지 기준(기계 판독, 원문 확인 권장)`;
  const whole = cur.filter((r) => r.scope !== 'partial');
  if (whole.length) {
    // 첫날 시작 시각·마지막 날 끝 시각이 적혀 있으면 하루 종일은 아니다
    const full = whole.find((r) => !((r.start_date === today && r.start_time) || (r.end_date === today && r.end_time && !r.open_ended)));
    if (full) return { kind: 'now', label: '오늘 임시 휴관', sub: tail(full), row: full };
    return { kind: 'hours', label: '오늘 일부 시간 임시 휴관', sub: tail(whole[0]), row: whole[0] };
  }
  if (cur.length) return { kind: 'part', label: '일부 시설 임시 휴관 중', sub: `${scopeText(cur[0])} · ${tail(cur[0])}`, row: cur[0] };
  const next = live.filter((r) => r.start_date > today && r.start_date <= addDays(today, soonDays)).sort((a, b) => (a.start_date < b.start_date ? -1 : 1))[0];
  if (next) return { kind: 'soon', label: `${dayText(next.start_date, today)}부터 ${next.scope === 'partial' ? '일부 ' : ''}임시 휴관`, sub: tail(next), row: next };
  return null;
}

// ---------- 읽기 ----------
/** 같은 시설·같은 기간·같은 범위가 여러 글에 올라와 있으면 나중에 올린 글 하나만 남긴다. 순서는 그대로. */
export function dedupe<T extends ClosureRow>(rows: T[]): T[] {
  const best = new Map<string, T>();
  const key = (r: T) => [r.facility_id || `${r.org}|${r.facility_name}`, r.start_date, r.end_date, r.start_time, r.end_time, r.scope, r.parts].join('|');
  for (const r of rows) { const b = best.get(key(r)); if (!b || (r.posted || '') > (b.posted || '')) best.set(key(r), r); }
  return rows.filter((r) => best.get(key(r)) === r);
}
/** 시설 쪽: 지금·앞으로의 게시 공지. 색인 (facility_id, end_date) 로 그 시설 행만 읽는다. */
export async function facilityClosures(db: any, facilityId: string, today: string): Promise<ClosureRow[]> {
  try {
    const r = await db.prepare(`SELECT ${COLS} FROM closures WHERE facility_id=? AND end_date>=? AND status='published' ORDER BY start_date, end_date LIMIT 8`).bind(facilityId, today).all();
    return dedupe((r.results || []) as ClosureRow[]);
  } catch { return []; }
}
const LIST_LIMIT = 600;
/** 게시 중인 공지 목록의 10분 캐시(메모리 → kv 한 줄 → 원본 조회). 캐시가 자정을 넘겨 묵어도 빠지는 것이 없게 어제부터 읽는다 → 쓰는 쪽이 오늘 기준으로 한 번 더 거른다. */
function liveRows(db: any, today: string): Promise<ClosureRow[]> {
  return cached<ClosureRow[]>(db, 600, CACHE_KEY, async () => {
    const r = await db.prepare(`SELECT ${LIST_COLS.split(', ').map((c) => 'c.' + c).join(', ')}, f.name f_name, f.cat f_cat, f.sido_en f_sido_en, f.sido f_sido, f.sigungu f_sigungu FROM closures c LEFT JOIN facilities f ON f.id=c.facility_id AND c.facility_id!='' WHERE c.end_date>=? AND c.status='published' ORDER BY c.start_date, c.end_date, c.id LIMIT ${LIST_LIMIT}`).bind(addDays(today, -1)).all();
    return (r.results || []) as ClosureRow[];
  });
}
/** 게시 중인 지금·앞으로의 공지 전부(시설 정보 포함). 10분 캐시 하나를 목록·첫 화면·목록 배지가 같이 쓴다. 돌려받은 배열은 고치지 말 것. */
export async function currentClosures(db: any, today: string): Promise<ClosureRow[]> {
  try { return dedupe((await liveRows(db, today)).filter((r) => r.end_date >= today)); } catch { return []; }
}
/** 이 시설에 지금·앞으로의 공지가 있을 수 있는지를 같은 10분 캐시로 본다(시설 쪽이 공지 없는 시설에서는 표를 읽지 않게).
 *  목록이 한도까지 찼거나 캐시를 못 읽으면 알 수 없으니 true → 시설 쪽이 색인 조회로 직접 확인한다. 새 공지는 길어야 10분 뒤 시설 쪽에 나온다. */
export async function mayHaveClosure(db: any, facilityId: string, today: string): Promise<boolean> {
  try {
    const rows = await liveRows(db, today);
    return rows.length >= LIST_LIMIT || rows.some((r) => r.facility_id === facilityId && r.end_date >= today);
  } catch { return true; }
}
/** 시설 id → 오늘 상태. 목록 배지용. */
export async function closureMarks(db: any, today: string): Promise<Map<string, Mark>> {
  const by = new Map<string, ClosureRow[]>();
  for (const r of await currentClosures(db, today)) if (r.facility_id) (by.get(r.facility_id) || by.set(r.facility_id, []).get(r.facility_id)!).push(r);
  const out = new Map<string, Mark>();
  for (const [id, rows] of by) { const m = markOf(rows, today); if (m) out.set(id, m); }
  return out;
}

// ---------- 쓰기(/api/ingest) ----------
const clip = (v: any, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const list = (v: any, n: number, each: number) => JSON.stringify((Array.isArray(v) ? v : []).map((x) => clip(x, each)).filter(Boolean).slice(0, n));
const TIME_RE = /^([01]\d|2[0-4]):[0-5]\d$/;
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const ph = (n: number) => Array(n).fill('?').join(',');
const nameKey = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

interface Clean extends Omit<ClosureRow, 'received_at'> { notice_id: string; sido: string; hash: string }
/** 받은 한 줄을 검사해 저장할 값으로 바꾼다. 못 쓰는 줄은 이유를 돌려준다. */
async function clean(r: any, today: string): Promise<Clean | string> {
  let u: URL;
  try { u = new URL(String(r?.source_url ?? '').trim()); } catch { return '원문 주소가 없거나 주소 형식이 아님'; }
  const source_url = u.href; // 따옴표·꺾쇠 같은 글자는 표준 방식으로 바꿔 둔다
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || source_url.length > 600) return '원문 주소는 http(s) 여야 함';
  const facility_name = clip(r.facility_name, 80);
  if (!facility_name) return '시설 이름 없음';
  const start_date = String(r.start_date ?? '');
  if (!realDate(start_date)) return '시작일 형식(YYYY-MM-DD) 아님';
  const open_ended = r.open_ended ? 1 : 0;
  let end_date = open_ended ? addDays(start_date, OPEN_END_DAYS) : String(r.end_date || start_date);
  if (!realDate(end_date)) return '끝일 형식(YYYY-MM-DD) 아님';
  if (end_date < start_date) return '끝일이 시작일보다 앞';
  if (!open_ended && Date.parse(end_date) - Date.parse(start_date) > 400 * DAY) return '기간이 400일을 넘음';
  if (end_date < addDays(today, -30)) return '끝난 지 30일이 넘은 공지';
  if (start_date > addDays(today, 400)) return '시작일이 400일 넘게 남음';
  const posted = realDate(String(r.posted ?? '')) ? String(r.posted) : '';
  const time = (t: any) => (TIME_RE.test(String(t ?? '')) ? String(t) : '');
  const facility_id = /^[\w-]{1,40}$/.test(String(r.facility_id ?? '')) ? String(r.facility_id) : '';
  const c = r.checks && typeof r.checks === 'object' ? r.checks : {};
  if (!clip(c.cross, 40)) return '교차 확인 없는 판독은 받지 않음';
  const checks = JSON.stringify({
    weekday: c.weekday === true, cross: clip(c.cross, 40), date_in: clip(c.date_in, 20),
    confidence: typeof c.confidence === 'number' && c.confidence >= 0 && c.confidence <= 1 ? Math.round(c.confidence * 100) / 100 : null,
    notes: (Array.isArray(c.notes) ? c.notes : []).map((x: any) => clip(x, 40)).filter(Boolean).slice(0, 8),
  });
  const row = {
    facility_id, facility_name, org: clip(r.org, 80), sido: clip(r.sido, 20), sido_en: sidoEn(clip(r.sido, 20)), sigungu: clip(r.sigungu, 20),
    start_date, end_date, open_ended, start_time: time(r.start_time), end_time: time(r.end_time),
    scope: r.scope === 'partial' ? 'partial' : 'whole', parts: list(r.parts, 8, 60), reason: clip(r.reason, 160), exceptions: list(r.exceptions, 5, 160),
    quote: clip(r.quote, 300), title: clip(r.title, 160), source_url, posted, checks, model: clip(r.model, 120),
    notice_id: /^[\w.-]{4,64}$/.test(String(r.notice_id ?? '')) ? String(r.notice_id) : await sha(source_url, 12),
  };
  // 식별자: 원문 주소 + 시설(이어졌으면 시설 id, 아니면 적힌 이름) + 기간
  const id = await sha([source_url, facility_id || nameKey(facility_name), start_date, open_ended ? 'open' : end_date].join('|'), 16);
  const hash = await sha(JSON.stringify(row), 16);
  return { id, hash, ...row };
}
const changeStmt = (db: any, fid: string, now: string, kind: string, summary: string, period: string, url: string) =>
  db.prepare('INSERT INTO changes(facility_id,ts,kind,summary,old,new,source_url) VALUES(?,?,?,?,?,?,?)').bind(fid, now, kind, summary.slice(0, 200), '', period, url);
/** 변경 이력에 같은 시설·같은 기간의 같은 줄이 한 요청에서 두 번 들어가지 않게(같은 휴관을 두 글이 알린 경우) */
const once = (seen: Set<string>, ...k: string[]) => { const key = k.join('|'); if (seen.has(key)) return false; seen.add(key); return true; };
const GONE = '임시 휴관 공지 철회';
const goneText = (r: { start_date: string; end_date: string; open_ended: number }) => `임시 휴관 공지를 내렸습니다 (${periodPlain(r)})`;
const periodPlain = (r: { start_date: string; end_date: string; open_ended: number }) => (r.open_ended ? `${r.start_date}~` : r.end_date === r.start_date ? r.start_date : `${r.start_date}~${r.end_date}`);
const dropCache = (db: any) => db.prepare('DELETE FROM kv WHERE k=?').bind(CACHE_KEY);

/** /api/ingest 의 closures, closures_withdraw, closures_sync, closures_stats op. */
export async function closuresOp(db: any, body: any, now: string): Promise<any> {
  const today = ymd(kstNow(new Date(now)));
  if (body.op === 'closures_stats') {
    const by = (await db.prepare(`SELECT status, COUNT(*) n, SUM(facility_id!='') linked, SUM(end_date>=?) live, SUM(end_date>=? AND start_date<=?) now, MAX(received_at) received, MAX(updated_at) updated FROM closures GROUP BY status`).bind(today, today, today).all()).results;
    return { today, by };
  }
  if (body.op === 'closures_withdraw' || body.op === 'closures_sync') {
    let rows: any[] = [];
    if (body.op === 'closures_sync') {
      // 보내는 쪽의 「지금 게시」 목록에 없는 공지를 내린다. 빈 목록으로 전부 내리는 것은 confirm_empty 가 있을 때만.
      const keep = new Set<string>((Array.isArray(body.keep) ? body.keep : []).map(String));
      if (!keep.size && !body.confirm_empty) return { error: 'keep 가 비어 있음(전부 철회하려면 confirm_empty)', withdrawn: 0 };
      const live = (await db.prepare(`SELECT id, notice_id, facility_id, facility_name, start_date, end_date, open_ended, source_url FROM closures WHERE end_date>=? AND status='published'`).bind(today).all()).results as any[];
      rows = live.filter((r) => !keep.has(r.notice_id));
    } else {
      const by: [string, any[]][] = [['id', body.ids], ['notice_id', body.notice_ids], ['source_url', body.source_urls]];
      for (const [col, vals] of by) for (const part of chunk((Array.isArray(vals) ? vals : []).map(String).slice(0, 900), 90)) {
        if (!part.length) continue;
        const res = await db.prepare(`SELECT id, notice_id, facility_id, facility_name, start_date, end_date, open_ended, source_url FROM closures WHERE ${col} IN (${ph(part.length)}) AND status='published'`).bind(...part).all();
        rows.push(...(res.results as any[]));
      }
      rows = [...new Map(rows.map((r) => [r.id, r])).values()];
    }
    const stmts: any[] = [];
    const seen = new Set<string>();
    for (const part of chunk(rows.map((r) => r.id), 90)) stmts.push(db.prepare(`UPDATE closures SET status='withdrawn', updated_at=? WHERE id IN (${ph(part.length)})`).bind(now, ...part));
    for (const r of rows) if (r.facility_id && r.end_date >= today && once(seen, r.facility_id, periodPlain(r))) stmts.push(changeStmt(db, r.facility_id, now, GONE, goneText(r), '', r.source_url));
    if (rows.length) stmts.push(dropCache(db));
    for (const part of chunk(stmts, 90)) await db.batch(part);
    uncache(CACHE_KEY);
    return { withdrawn: rows.length };
  }

  // closures: 받은 줄을 넣거나 고치고, 같은 공지(notice_id)의 행 가운데 이번에 오지 않은 것은 내린다.
  const input: any[] = Array.isArray(body.rows) ? body.rows.slice(0, 400) : [];
  const rejected: { i: number; why: string }[] = [];
  const rows = new Map<string, Clean>();
  for (let i = 0; i < input.length; i++) {
    const c = await clean(input[i], today);
    if (typeof c === 'string') rejected.push({ i, why: c });
    else if (!rows.has(c.id)) rows.set(c.id, c);
  }
  // 시설 id 가 이 사이트에 있는지 확인하고, 있으면 지역은 시설 쪽 값을 쓴다
  const fids = [...new Set([...rows.values()].map((r) => r.facility_id).filter(Boolean))];
  const fac = new Map<string, any>();
  for (const part of chunk(fids, 90)) for (const f of (await db.prepare(`SELECT id, sido, sido_en, sigungu FROM facilities WHERE id IN (${ph(part.length)})`).bind(...part).all()).results as any[]) fac.set(f.id, f);
  let unlinked = 0;
  for (const r of rows.values()) {
    const f = r.facility_id ? fac.get(r.facility_id) : null;
    if (f) { r.sido = f.sido || r.sido; r.sido_en = f.sido_en || r.sido_en; r.sigungu = f.sigungu || r.sigungu; }
    else { if (r.facility_id) r.hash += ':unlinked'; r.facility_id = ''; unlinked++; }
  }
  const notices = [...new Set([...rows.values()].map((r) => r.notice_id))];
  const old = new Map<string, any>();
  const OLD = 'SELECT id, notice_id, hash, status, facility_id, start_date, end_date, open_ended, source_url FROM closures WHERE';
  for (const part of chunk(notices, 90)) for (const o of (await db.prepare(`${OLD} notice_id IN (${ph(part.length)})`).bind(...part).all()).results as any[]) old.set(o.id, o);
  // 같은 원문·시설·기간이 다른 공지 식별자로 이미 들어와 있을 수 있다(보내는 쪽 식별자가 바뀐 경우) → 식별자로도 찾아 고쳐 쓴다
  for (const part of chunk([...rows.keys()].filter((id) => !old.has(id)), 90)) for (const o of (await db.prepare(`${OLD} id IN (${ph(part.length)})`).bind(...part).all()).results as any[]) old.set(o.id, o);
  const stmts: any[] = [];
  const seen = new Set<string>();
  let added = 0, updated = 0, unchanged = 0, withdrawn = 0;
  for (const r of rows.values()) {
    const o = old.get(r.id);
    const vals = [r.facility_id, r.facility_name, r.org, r.sido, r.sido_en, r.sigungu, r.start_date, r.end_date, r.open_ended, r.start_time, r.end_time, r.scope, r.parts, r.reason, r.exceptions, r.quote, r.title, r.source_url, r.posted, r.checks, r.model, r.notice_id, r.hash];
    if (!o) {
      added++;
      stmts.push(db.prepare(`INSERT INTO closures(id,facility_id,facility_name,org,sido,sido_en,sigungu,start_date,end_date,open_ended,start_time,end_time,scope,parts,reason,exceptions,quote,title,source_url,posted,checks,model,notice_id,hash,status,received_at,updated_at) VALUES(?,${ph(vals.length)},'published',?,?)`).bind(r.id, ...vals, now, now));
    } else if (o.hash !== r.hash || o.status !== 'published') {
      updated++;
      stmts.push(db.prepare(`UPDATE closures SET facility_id=?,facility_name=?,org=?,sido=?,sido_en=?,sigungu=?,start_date=?,end_date=?,open_ended=?,start_time=?,end_time=?,scope=?,parts=?,reason=?,exceptions=?,quote=?,title=?,source_url=?,posted=?,checks=?,model=?,notice_id=?,hash=?,status='published',updated_at=? WHERE id=?`).bind(...vals, now, r.id));
    } else { unchanged++; continue; }
    if (r.facility_id && r.end_date >= today && (!o || o.status !== 'published') && once(seen, 'in', r.facility_id, periodPlain(r)))
      stmts.push(changeStmt(db, r.facility_id, now, '임시 휴관 공지', `${r.scope === 'partial' ? '일부 ' : ''}임시 휴관 ${periodPlain(r)}${r.reason ? ' · ' + r.reason : ''}`, periodPlain(r), r.source_url));
  }
  if (body.replace !== false) {
    const gone = [...old.values()].filter((o) => o.status === 'published' && !rows.has(o.id));
    withdrawn = gone.length;
    for (const part of chunk(gone.map((o) => o.id), 90)) stmts.push(db.prepare(`UPDATE closures SET status='withdrawn', updated_at=? WHERE id IN (${ph(part.length)})`).bind(now, ...part));
    for (const o of gone) if (o.facility_id && o.end_date >= today && once(seen, 'out', o.facility_id, periodPlain(o))) stmts.push(changeStmt(db, o.facility_id, now, GONE, goneText(o), '', o.source_url));
  }
  if (stmts.length) stmts.push(dropCache(db));
  for (const part of chunk(stmts, 90)) await db.batch(part);
  uncache(CACHE_KEY);
  return { added, updated, unchanged, withdrawn, unlinked, rejected };
}
