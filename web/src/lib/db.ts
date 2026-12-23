export function getEnv(locals: any): any {
  return locals.runtime.env;
}
export async function all<T = any>(db: any, sql: string, ...args: any[]): Promise<T[]> {
  const r = await db.prepare(sql).bind(...args).all();
  return (r.results || []) as T[];
}
export async function one<T = any>(db: any, sql: string, ...args: any[]): Promise<T | null> {
  return ((await db.prepare(sql).bind(...args).first()) as T) || null;
}

// ── 읽기 절감 캐시 ──────────────────────────────────────────────
// D1 무료 한도(하루 500만 rows_read)는 계정 전체가 같이 쓴다. 집계·목록 쿼리는 한 번 계산한 결과를
// 메모리(아이솔레이트) → kv 테이블(1행 읽기) 순으로 다시 쓰고, 둘 다 없거나 낡았을 때만 원본 쿼리를 돌린다.
const MEM = new Map<string, { t: number; v: any }>();
function memSet(key: string, t: number, v: any) {
  if (MEM.size >= 300) MEM.delete(MEM.keys().next().value as string);
  MEM.set(key, { t, v });
}
async function keyOf(sql: string, args: any[]): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sql + '\u0001' + JSON.stringify(args)));
  return 'c:' + Array.from(new Uint8Array(buf).slice(0, 9), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function cached<T>(db: any, ttlSec: number, key: string, build: () => Promise<T>): Promise<T> {
  const now = Date.now(), ttl = ttlSec * 1000;
  const m = MEM.get(key);
  if (m && now - m.t < ttl) return m.v as T;
  try {
    const row: any = await db.prepare('SELECT v, ts FROM kv WHERE k=?').bind(key).first();
    const t = row ? Date.parse(row.ts) : 0;
    if (row && now - t < ttl) {
      const v = JSON.parse(row.v);
      memSet(key, t, v);
      return v as T;
    }
  } catch { /* 캐시 읽기 실패 → 원본 쿼리 */ }
  const v = await build();
  memSet(key, now, v);
  try {
    const s = JSON.stringify(v);
    if (s.length < 500_000) await db.prepare('INSERT OR REPLACE INTO kv(k,v,ts) VALUES(?,?,?)').bind(key, s, new Date(now).toISOString()).run();
  } catch { /* 캐시 쓰기 실패는 무시 */ }
  return v;
}
/** 이 아이솔레이트의 메모리 캐시에서 키 하나를 지운다(자료를 고친 직후). kv 쪽 행은 부르는 곳에서 지운다. */
export function uncache(key: string) {
  MEM.delete(key);
}
/** all() 과 같되 결과를 ttlSec 초 동안 다시 쓴다. 돌려받은 배열은 고치지 말 것(여러 요청이 같이 씀). */
export async function allC<T = any>(db: any, ttlSec: number, sql: string, ...args: any[]): Promise<T[]> {
  return cached(db, ttlSec, await keyOf(sql, args), () => all<T>(db, sql, ...args));
}
/** one() 과 같되 결과를 ttlSec 초 동안 다시 쓴다. */
export async function oneC<T = any>(db: any, ttlSec: number, sql: string, ...args: any[]): Promise<T | null> {
  return cached(db, ttlSec, await keyOf(sql, args), () => one<T>(db, sql, ...args));
}
