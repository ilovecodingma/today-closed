// 연말연시(성탄절·신정) 페이지용 계산: 기존 D1 데이터(정기 휴관일 원문·공휴일 운영시간·배출 요일/미수거일)에서 사실로 계산 가능한 것만.
import { parseRule, closedOn, isHoliday, SITE, SIDO_LIST } from './util';
import { all, allC } from './db';

export const YDATES = [
  { d: '2026-12-24', short: '12/24(목)', tag: '성탄절 전날' },
  { d: '2026-12-25', short: '12/25(금)', tag: '성탄절·공휴일' },
  { d: '2026-12-31', short: '12/31(목)', tag: '연말' },
  { d: '2027-01-01', short: '1/1(금)', tag: '신정·공휴일' },
];
const WDS = '일월화수목금토';
export function wdOf(date: string) { return new Date(date + 'T00:00:00Z').getUTCDay(); }

export type DS = 'closed' | 'open' | 'unk';
export const DS_LABEL: Record<DS, string> = { closed: '휴관 표기', open: '정기 휴관일 아님', unk: '확인 필요' };
export const DS_CLASS: Record<DS, string> = { closed: 'bad', open: 'ok', unk: 'unk' };

const EXPLICIT: Record<string, RegExp> = {
  '2026-12-24': /(?<!\d)12\s*월\s*24\s*일(?!\d)|크리스마스\s*이브/,
  '2026-12-25': /성탄|크리스마스|(?<!\d)12\s*월\s*25\s*일(?!\d)/,
  '2026-12-31': /(?<!\d)12\s*월\s*31\s*일(?!\d)|연말|송년/,
  '2027-01-01': /신정|새해|(?<!\d)1\s*월\s*1\s*일(?!\d)/,
};
/** 시설 하루 상태. 정기 휴관일 원문에서 계산 가능한 것만. 임시 휴관은 반영하지 않는다. */
const dayMemo = new Map<string, DS>();
export function facDay(f: any, date: string): DS {
  const text = f.close_rule || '';
  const mk = date + '|' + text;
  const m = dayMemo.get(mk);
  if (m) return m;
  const r = facDay0(text, date);
  dayMemo.set(mk, r);
  return r;
}
function facDay0(text: string, date: string): DS {
  if (EXPLICIT[date].test(text)) return 'closed';
  const rule = parseRule(text);
  const c = closedOn(rule, date);
  if (c === true) return 'closed';
  if (c === null) return 'unk';
  if (/관장|임시|지정한|특별|기타|별도|필요시/.test(text)) return 'unk';
  return 'open';
}
export function holidayHours(f: any): string {
  try { const h = JSON.parse(f.hours || '[]'); const x = h.find((r: any) => String(r[0]).startsWith('공휴일')); return x ? x[1] : ''; } catch { return ''; }
}
export function weekdayHours(f: any): string {
  try { const h = JSON.parse(f.hours || '[]'); const x = h.find((r: any) => String(r[0]).startsWith('평일')); return x ? x[1] : ''; } catch { return ''; }
}
export function countStates(rows: any[]) {
  const out: Record<string, { closed: number; open: number; unk: number }> = {};
  for (const y of YDATES) out[y.d] = { closed: 0, open: 0, unk: 0 };
  for (const f of rows) for (const y of YDATES) out[y.d][facDay(f, y.d)]++;
  return out;
}

// ---- 쓰레기 배출 ----
export function parseDays(s?: string): Set<number> | null {
  const t = (s || '').replace(/요일/g, '').trim();
  if (!t) return null;
  if (/매일|전일|연중|일\s*~\s*토/.test(t)) return new Set([0, 1, 2, 3, 4, 5, 6]);
  const set = new Set<number>();
  for (const ch of t) { const i = WDS.indexOf(ch); if (i >= 0) set.add(i); }
  return set.size ? set : null;
}
export type WS = 'collect' | 'off' | 'none' | 'unk';
export const WS_LABEL: Record<WS, string> = { collect: '배출 요일(수거 제외 표기 없음)', off: '배출 요일 아님', none: '미수거일 표기에 해당', unk: '확인 필요' };
export const WS_CLASS: Record<WS, string> = { collect: 'ok', off: 'unk', none: 'bad', unk: 'warn' };
const NONE_EXPLICIT: Record<string, RegExp> = {
  '2026-12-24': /(?<!\d)12\s*월\s*24\s*일(?!\d)/,
  '2026-12-25': /공휴일|휴일|성탄|크리스마스|(?<!\d)12\s*월\s*25\s*일(?!\d)/,
  '2026-12-31': /(?<!\d)12\s*월\s*31\s*일(?!\d)|연말/,
  '2027-01-01': /공휴일|휴일|신정|새해|(?<!\d)1\s*월\s*1\s*일(?!\d)/,
};
export function wasteDay(kind: any, noneDay: string, date: string): WS {
  if (!kind) return 'unk';
  const days = parseDays(kind.days);
  if (!days) return 'unk';
  if (!days.has(wdOf(date))) return 'off';
  const t = (noneDay || '').replace(/임시\s*공휴일|임시\s*휴일|대체\s*공휴일/g, '');
  if (NONE_EXPLICIT[date].test(t)) return 'none';
  if (/^\s*(없음|무|-|해당\s*없음)?\s*$/.test(t) || /공휴일|휴일|명절|설날|추석|일요일|토요일|연휴|무휴|신정/.test(t)) return 'collect';
  return 'unk';
}

export const FAQ = (qa: [string, string][]) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: qa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });

const memo = new Map<string, { t: number; v: any }>();
export async function cached<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const m = memo.get(key);
  if (m && Date.now() - m.t < ttlSec * 1000) return m.v;
  const v = await fn();
  memo.set(key, { t: Date.now(), v });
  return v;
}
export const TOPICS: Record<string, { label: string; cats: string[]; noun: string; h: string }> = {
  library: { label: '도서관', cats: ['library'], noun: '도서관', h: '성탄절·신정 도서관 휴관' },
  sports: { label: '수영장·체육시설', cats: ['pool', 'sports'], noun: '수영장·체육시설', h: '신정·성탄절 수영장·체육시설 운영' },
  waste: { label: '쓰레기 배출', cats: [], noun: '쓰레기 배출', h: '연말연시 쓰레기 배출 일정' },
};

// 연말 페이지 데이터 불러오기. 라우트(페이지) 쪽에서 먼저 불러 404 상태를 정한다.
// 컴포넌트 안에서 DB 조회(await) 뒤에 상태를 바꾸면 응답이 이미 200 으로 시작돼, 없는 시군구가 「찾을 수 없음」 본문 + 200 으로 나갔다.
export async function loadYeonmal(db: any, topic: string | undefined, rest: string | undefined) {
  const T = TOPICS[topic || ''];
  const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  const segs = (rest || '').split('/').filter(Boolean).map(dec);
  const isW = topic === 'waste';
  const inCats = (T?.cats || []).map(() => '?').join(',');
  let nf = !T || segs.length > 2;
  let level = 0, sido = '', sg = '';
  let sidoRows: any[] = [], items: any[] = [];
  if (nf) {
    // 없는 주제·너무 깊은 경로
  } else if (segs.length === 0) {
    sidoRows = await cached('ym-' + topic, 3600, () => isW
      ? allC(db, 3600, 'SELECT sido_en, COUNT(DISTINCT sigungu) g, COUNT(*) n FROM waste GROUP BY sido_en')
      : allC(db, 3600, `SELECT sido_en, COUNT(DISTINCT sigungu) g, COUNT(*) n FROM facilities WHERE cat IN (${inCats}) AND (close_rule!='' OR hours!='') GROUP BY sido_en`, ...T.cats));
  } else {
    sido = segs[0];
    if (!SIDO_LIST.find((s) => s.en === sido)) nf = true;
    else if (segs.length === 1) {
      level = 1;
      items = isW ? await allC(db, 3600, 'SELECT sigungu, COUNT(*) n FROM waste WHERE sido_en=? GROUP BY sigungu ORDER BY sigungu', sido)
        : await all(db, `SELECT * FROM facilities WHERE cat IN (${inCats}) AND sido_en=? AND (close_rule!='' OR hours!='') ORDER BY sigungu, name`, ...T.cats, sido);
    } else {
      level = 2; sg = segs[1];
      items = isW ? await all(db, 'SELECT * FROM waste WHERE sido_en=? AND sigungu=? ORDER BY zone, zone_area', sido, sg)
        : await all(db, `SELECT * FROM facilities WHERE cat IN (${inCats}) AND sido_en=? AND sigungu=? AND (close_rule!='' OR hours!='') ORDER BY cat, name`, ...T.cats, sido, sg);
    }
    if (!nf && !items.length) nf = true;
  }
  return { nf, level, sido, sg, sidoRows, items };
}
export type YeonmalData = Awaited<ReturnType<typeof loadYeonmal>>;
export { SITE, isHoliday };
