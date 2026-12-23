// 공용 유틸: 지역 매핑, 휴관 규칙 해석, 상태 계산, 접속 분류
export const SITE = 'https://today-closed.sung2011103.workers.dev';
export const SITE_NAME = '오늘휴관';

export const CATS: Record<string, { label: string; noun: string; schema: string }> = {
  library: { label: '공공도서관', noun: '도서관', schema: 'Library' },
  pool: { label: '공공수영장', noun: '수영장', schema: 'SportsActivityLocation' },
  sports: { label: '공공체육시설', noun: '체육시설', schema: 'SportsActivityLocation' },
  park: { label: '국립공원 탐방로', noun: '국립공원', schema: 'Park' },
};

const SIDO: [string, string, string][] = [
  ['서울', 'seoul', '서울'], ['부산', 'busan', '부산'], ['대구', 'daegu', '대구'], ['인천', 'incheon', '인천'],
  ['광주', 'gwangju', '광주'], ['대전', 'daejeon', '대전'], ['울산', 'ulsan', '울산'], ['세종', 'sejong', '세종'],
  ['경기', 'gyeonggi', '경기'], ['강원', 'gangwon', '강원'], ['충청북', 'chungbuk', '충북'], ['충청남', 'chungnam', '충남'],
  ['전북', 'jeonbuk', '전북'], ['전라북', 'jeonbuk', '전북'], ['전남광주', 'jeonnam', '전남·광주'], ['전라남', 'jeonnam', '전남'],
  ['경상북', 'gyeongbuk', '경북'], ['경상남', 'gyeongnam', '경남'], ['제주', 'jeju', '제주'],
];
export function sidoEn(name: string): string {
  const n = name || '';
  for (const [k, en] of SIDO) if (n.startsWith(k)) return en;
  return 'etc';
}
export const SIDO_LIST: { en: string; short: string }[] = Array.from(new Map(SIDO.map(([, en, sh]) => [en, { en, short: sh }])).values());
export function sidoShort(en: string): string {
  return SIDO_LIST.find((s) => s.en === en)?.short || en;
}

export function esc(s: any): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// ---------- 날짜 (KST) ----------
export function kstNow(d = new Date()): Date {
  return new Date(d.getTime() + 9 * 3600 * 1000);
}
export function ymd(k: Date): string {
  return k.toISOString().slice(0, 10);
}
export function fmtKst(iso?: string | null): string {
  if (!iso) return '정보 없음';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const k = kstNow(d).toISOString();
  return `${k.slice(0, 10)} ${k.slice(11, 16)} (KST)`;
}

// 법정 공휴일(대체공휴일 포함) — 2026-12 ~ 2027-12. 이 범위를 벗어나면 공휴일 판정을 하지 않고 '확인 필요'로 둔다.
export const HOLIDAY_FROM = '2026-12-01';
export const HOLIDAY_TO = '2027-12-31';
const HOLIDAYS = new Set([
  '2026-12-25', '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-05', '2027-05-13',
  '2027-06-06', '2027-08-15', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-03', '2027-10-04', '2027-10-09',
  '2027-10-11', '2027-12-25', '2027-12-27',
]);
export function holidayKnown(date: string) {
  return date >= HOLIDAY_FROM && date <= HOLIDAY_TO;
}
export function isHoliday(date: string) {
  return HOLIDAYS.has(date);
}

// ---------- 휴관 규칙 해석 ----------
const WD = '일월화수목금토';
export interface Rule {
  kind: 'none' | 'rule' | 'unknown';
  items: { wd: number; nths: number[] }[]; // nths 비면 매주, -1 은 마지막 주
  holiday: boolean;
  special: boolean; // 설·추석 등
  partial: boolean; // 해석하지 못한 조각이 있음
  text: string;
}
const NTH: Record<string, number> = { 첫: 1, 둘: 2, 셋: 3, 넷: 4, 다섯: 5, 두: 2, 세: 3, 네: 4, 마지막: -1, 막: -1 };
const NTH_RE = /(첫|둘|셋|넷|다섯|마지막|막)째\s*주?|(첫|두|세|네|다섯)\s*번째\s*주?|제?\s*([1-5])\s*(?:째|번째)\s*주?|제?\s*([1-5])\s*주/g;
export function parseRule(raw?: string | null): Rule {
  const text = (raw || '').trim();
  const r: Rule = { kind: 'unknown', items: [], holiday: false, special: false, partial: false, text };
  if (!text) return r;
  if (/^(없음|해당\s*없음|무휴|휴관일\s*없음|-)$/.test(text) || /연중\s*무휴|휴관일\s*없음/.test(text)) { r.kind = 'none'; return r; }
  const tokens = text.replace(/매월|매주|월별|격주|\(.*?\)/g, ' ').split(/[+,\/·、&]|및|\d\)/).map((t) => t.trim()).filter(Boolean);
  let pending: number[] = [];
  for (let t of tokens) {
    if (/제외/.test(t)) { if (/공휴일/.test(t)) r.holiday = true; continue; }
    if (/공휴일|휴일|대체|국경일/.test(t)) { r.holiday = true; t = t.replace(/(국가지정|법정|국가|정부지정|임시|대체|관공서의?)?\s*(공휴일|휴일|국경일)/g, '').trim(); if (!/^[월화수목금토일]요?일?$/.test(t)) continue; }
    if (/설날|설\s*연휴|추석|명절|연휴|신정|당일|\d+\s*월\s*\d+\s*일|^설$|^구정$|기념일|근로자의\s*날|특별한|지정한|관장|임시/.test(t)) { r.special = true; continue; }
    if (/^주말$/.test(t.trim())) { r.items.push({ wd: 0, nths: [] }, { wd: 6, nths: [] }); continue; }
    const nths: number[] = [];
    for (const m of t.matchAll(NTH_RE)) nths.push(m[1] ? NTH[m[1]] : m[2] ? NTH[m[2]] : parseInt(m[3] || m[4]));
    const body = t.replace(NTH_RE, '').replace(/요일|마다|에는|에만|은|는|을|를|휴관|휴무|일부|정기/g, '');
    const wds: number[] = [];
    for (const ch of body) { const i = WD.indexOf(ch); if (i >= 0 && !wds.includes(i)) wds.push(i); }
    if (wds.length) { const use = [...pending, ...nths]; for (const w of wds) r.items.push({ wd: w, nths: use }); pending = []; }
    else if (nths.length) pending = nths;
    else if (body.trim()) r.partial = true;
  }
  if (r.items.length || r.holiday || r.special) r.kind = 'rule';
  else if (!r.partial) r.kind = 'unknown';
  return r;
}
function isLastOfMonth(d: Date) {
  return new Date(d.getTime() + 7 * 86400000).getUTCMonth() !== d.getUTCMonth();
}
export function nthOfMonth(d: Date): number {
  return Math.floor((d.getUTCDate() - 1) / 7) + 1;
}
/** 반환: true 휴관, false 휴관 아님, null 판정 불가 */
export function closedOn(rule: Rule, dateStr: string): boolean | null {
  if (rule.kind === 'unknown') return null;
  if (rule.kind === 'none') return false;
  const d = new Date(dateStr + 'T00:00:00Z');
  const wd = d.getUTCDay();
  for (const it of rule.items) {
    if (it.wd !== wd) continue;
    if (!it.nths.length) return true;
    if (it.nths.includes(nthOfMonth(d)) || (it.nths.includes(-1) && isLastOfMonth(d))) return true;
  }
  if (rule.holiday) {
    if (!holidayKnown(dateStr)) return null;
    if (isHoliday(dateStr)) return true;
  }
  if (rule.partial) return null; // 해석하지 못한 조각이 있으면 단정하지 않음
  return false;
}
export function nextClosures(rule: Rule, fromDate: string, days = 21): string[] {
  const out: string[] = [];
  const d0 = new Date(fromDate + 'T00:00:00Z');
  for (let i = 0; i <= days; i++) {
    const d = new Date(d0.getTime() + i * 86400000).toISOString().slice(0, 10);
    if (closedOn(rule, d) === true) out.push(d);
  }
  return out;
}
export function dayLabel(date: string) {
  const d = new Date(date + 'T00:00:00Z');
  return `${date.slice(5, 7)}/${date.slice(8, 10)}(${WD[d.getUTCDay()]})`;
}

// ---------- 상태 ----------
export type Tone = 'ok' | 'warn' | 'bad' | 'unk';
export interface View { tone: Tone; label: string; sub: string; official: boolean }
/** mark: 임시 휴관 공지(lib/closures 의 markOf)로 정한 오늘 상태. 'soon'(예정)은 오늘 상태를 바꾸지 않는다. */
export function facilityView(f: any, st: any | null, today: string, mark?: { kind: string; label: string; sub: string } | null): View {
  if (st && st.state && st.state !== '정상') {
    const tone: Tone = /통제|휴관|폐쇄|공사|중단/.test(st.state) ? (/부분|일부/.test(st.state) ? 'warn' : 'bad') : 'warn';
    return { tone, label: st.state, sub: st.reason || '공식 공지 기준', official: true };
  }
  if (mark && mark.kind !== 'soon') return { tone: mark.kind === 'now' ? 'bad' : 'warn', label: mark.label, sub: mark.sub, official: true };
  if (f.cat === 'park') {
    if (st && st.state === '정상')
      return { tone: 'ok', label: '통제 없음', sub: '국립공원공단 실시간 통제정보 기준 · 개별 탐방로는 원문에서 확인', official: true };
    return { tone: 'unk', label: '확인 필요', sub: '통제 정보를 아직 수집하지 못했습니다', official: false };
  }
  const rule = parseRule(f.close_rule);
  const c = closedOn(rule, today);
  if (c === true) return { tone: 'bad', label: '오늘 정기 휴관일', sub: `정기 휴관일: ${rule.text}`, official: true };
  if (c === false)
    return { tone: 'warn', label: '오늘은 정기 휴관일이 아님', sub: mark ? `${mark.label} 예정입니다(공지 기준). 그 밖의 임시 휴관·공사 여부는 공식 홈페이지·전화로 확인하세요` : '임시 휴관·공사 여부는 이 데이터에 없습니다. 공식 홈페이지·전화로 확인하세요', official: false };
  return { tone: 'unk', label: '확인 필요', sub: rule.text ? `정기 휴관일 표기(${rule.text})를 날짜로 해석하지 못했습니다` : '휴관일 정보가 없습니다', official: false };
}

// ---------- 접속 분류 ----------
const AI_BOTS: [RegExp, string][] = [
  [/OAI-SearchBot/i, 'OAI-SearchBot(ChatGPT 검색)'], [/ChatGPT-User/i, 'ChatGPT-User(사용자 요청)'], [/GPTBot/i, 'GPTBot(학습)'],
  [/PerplexityBot/i, 'PerplexityBot'], [/Perplexity-User/i, 'Perplexity-User'], [/Claude-SearchBot/i, 'Claude-SearchBot'],
  [/Claude-User/i, 'Claude-User'], [/ClaudeBot/i, 'ClaudeBot'], [/anthropic-ai/i, 'anthropic-ai'], [/Applebot/i, 'Applebot'],
  [/Bytespider/i, 'Bytespider'], [/CCBot/i, 'CCBot'], [/Amazonbot/i, 'Amazonbot'], [/meta-externalagent|FacebookBot/i, 'Meta'],
  [/DuckAssistBot/i, 'DuckAssistBot'], [/YouBot/i, 'YouBot'], [/cohere/i, 'cohere'], [/Google-Extended|Gemini/i, 'Google-Extended/Gemini'],
];
const SEARCH_BOTS: [RegExp, string][] = [
  [/Googlebot|Google-InspectionTool|GoogleOther|Storebot/i, 'Googlebot'], [/bingbot|BingPreview/i, 'Bingbot'], [/Yeti/i, 'Naver Yeti'],
  [/Daum|Daumoa/i, 'Daumoa'], [/DuckDuckBot/i, 'DuckDuckBot'], [/YandexBot/i, 'YandexBot'], [/Baiduspider/i, 'Baiduspider'],
];
const AI_REFS: [RegExp, string][] = [
  [/chatgpt\.com|chat\.openai\.com/, 'ChatGPT'], [/perplexity\.ai/, 'Perplexity'], [/gemini\.google\.com|bard\.google\.com/, 'Gemini'],
  [/copilot\.microsoft\.com|copilot\.cloud\.microsoft/, 'Copilot'], [/claude\.ai/, 'Claude'], [/you\.com/, 'You.com'], [/phind\.com/, 'Phind'],
  [/kagi\.com/, 'Kagi'], [/meta\.ai/, 'Meta AI'], [/grok\.com|x\.ai/, 'Grok'], [/chat\.deepseek\.com/, 'DeepSeek'],
];
const SEARCH_REFS: [RegExp, string][] = [
  [/google\./, 'Google'], [/naver\.com/, 'Naver'], [/bing\.com/, 'Bing'], [/daum\.net|kakao\.com/, 'Daum/Kakao'], [/duckduckgo\.com/, 'DuckDuckGo'],
  [/yahoo\./, 'Yahoo'], [/baidu\.com/, 'Baidu'], [/yandex\./, 'Yandex'],
];
// 목록에 없는 로봇의 이름을 UA 에서 뽑는다. 예: 'Mozilla/5.0 (compatible; SeznamBot/4.0; …)' → 'SeznamBot'
export function botName(ua: string): string {
  const m = ua.match(/([A-Za-z][\w.-]*(?:bot|crawler|spider|scrape)[\w.-]*)/i) || ua.match(/(curl|python[\w-]*|go-http-client|wget|headless\w*|axios|node-fetch|okhttp|java)/i);
  return (m ? m[1] : ua.split(/[\/\s(;]/)[0] || '').slice(0, 40);
}
export function classify(ua: string, ref: string, url: string) {
  let klass = 'human', bot = '';
  for (const [re, n] of AI_BOTS) if (re.test(ua)) { klass = 'ai_bot'; bot = n; break; }
  if (klass === 'human') for (const [re, n] of SEARCH_BOTS) if (re.test(ua)) { klass = 'search_bot'; bot = n; break; }
  if (klass === 'human' && /bot|crawler|spider|scrape|curl|python|go-http|wget|headless|monitor|uptime|axios|node-fetch|okhttp|java\//i.test(ua)) {
    klass = 'other_bot';
    bot = botName(ua);
  }
  let ref_kind = 'direct', ref_host = '', ref_name = '';
  if (ref) {
    try {
      ref_host = new URL(ref).hostname;
      if (ref_host === new URL(url).hostname) ref_kind = 'internal';
      else {
        ref_kind = 'other'; ref_name = ref_host;
        for (const [re, n] of AI_REFS) if (re.test(ref_host)) { ref_kind = 'ai'; ref_name = n; break; }
        if (ref_kind === 'other') for (const [re, n] of SEARCH_REFS) if (re.test(ref_host)) { ref_kind = 'search'; ref_name = n; break; }
      }
    } catch { /* ignore */ }
  }
  // utm_source=chatgpt.com 같은 표기
  try {
    const u = new URL(url).searchParams.get('utm_source') || '';
    if (/chatgpt/i.test(u)) { ref_kind = 'ai'; ref_name = 'ChatGPT'; }
  } catch { /* */ }
  return { klass, bot, ref_kind, ref_host, ref_name };
}

export async function sha(s: string, len = 16): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, len);
}
export async function hmac(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export function facPath(f: { cat: string; sido_en: string; id: string; name: string }) {
  if (f.cat === 'park') return `/park/${encodeURIComponent(f.name.replace(/국립공원$/, ''))}`;
  // 이름의 + , : & = ; @ $ 는 encodeURIComponent 가 %2B 같은 예약 문자 이스케이프로 바꾸는데, 한글 이스케이프와 함께 있으면
  // Astro 가 「이중 인코딩」으로 보고 404 를 낸다(decodeURI 뒤에도 %XX 가 남기 때문). 그래서 이 문자들도 '-' 로 바꾼다.
  return `/${f.cat}/${f.sido_en}/${f.id}-${encodeURIComponent(f.name.replace(/[\s/\\?#%+,:&=;@$]+/g, '-'))}`;
}
