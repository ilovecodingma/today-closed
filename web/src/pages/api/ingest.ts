import type { APIRoute } from 'astro';
import { safeEq, sidoEn } from '../../lib/util';
import { closuresOp } from '../../lib/closures';

export const prerender = false;
const json = (o: any, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const auth = (req: Request, env: any) => {
  const h = req.headers.get('authorization') || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  return !!env.INGEST_KEY && safeEq(t, env.INGEST_KEY);
};
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const ph = (n: number) => Array(n).fill('?').join(',');

export const GET: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime.env;
  if (!auth(request, env)) return json({ error: 'unauthorized' }, 401);
  const db = env.DB;
  const cats = (await db.prepare('SELECT cat, COUNT(*) n, MIN(last_seen) oldest, MAX(last_seen) newest FROM facilities GROUP BY cat').all()).results;
  const waste = await db.prepare('SELECT COUNT(*) n, COUNT(DISTINCT sido_en||sigungu) sg, MIN(last_seen) oldest FROM waste').first();
  const runs = (await db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 20').all()).results;
  return json({ cats, waste, runs, now: new Date().toISOString() });
};

export const POST: APIRoute = async (ctx) => {
  try { return await handle(ctx); } catch (e: any) { return json({ error: 'server', message: String(e?.message || e) }, 500); }
};
const handle: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime.env;
  if (!auth(request, env)) return json({ error: 'unauthorized' }, 401);
  const db = env.DB;
  let body: any;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const now = new Date().toISOString();
  const rows: any[] = body.rows || [];
  let stats: any = { op: body.op, n: rows.length };

  if (body.op === 'facilities') {
    const ids = rows.map((r) => r.id);
    const ex = new Map<string, any>();
    for (const part of chunk(ids, 90)) {
      const res = await db.prepare(`SELECT id,hash,close_rule,hours,last_seen FROM facilities WHERE id IN (${ph(part.length)})`).bind(...part).all();
      for (const r of res.results as any[]) ex.set(r.id, r);
    }
    const stmts: any[] = [];
    const seen: string[] = [];
    let added = 0, changed = 0, unchangedFresh = 0;
    for (const r of rows) {
      const old = ex.get(r.id);
      const sido_en = sidoEn(r.sido || '');
      if (!old) {
        added++;
        stmts.push(db.prepare(`INSERT INTO facilities(id,cat,name,sido,sido_en,sigungu,address,lat,lon,phone,homepage,operator,close_rule,hours,extra,source_name,source_url,source_date,hash,first_seen,last_seen,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(r.id, r.cat, r.name, r.sido, sido_en, r.sigungu, r.address, r.lat, r.lon, r.phone, r.homepage, r.operator, r.close_rule, r.hours, r.extra, r.source_name, r.source_url, r.source_date, r.hash, now, now, now));
        stmts.push(db.prepare(`INSERT INTO changes(facility_id,ts,kind,summary,old,new,source_url) VALUES(?,?,?,?,?,?,?)`).bind(r.id, now, '최초수집', '공식 자료에서 처음 수집', '', '', r.source_url));
      } else if (old.hash !== r.hash) {
        changed++;
        stmts.push(db.prepare(`UPDATE facilities SET name=?,sido=?,sido_en=?,sigungu=?,address=?,lat=?,lon=?,phone=?,homepage=?,operator=?,close_rule=?,hours=?,extra=?,source_name=?,source_url=?,source_date=?,hash=?,last_seen=?,updated_at=? WHERE id=?`)
          .bind(r.name, r.sido, sido_en, r.sigungu, r.address, r.lat, r.lon, r.phone, r.homepage, r.operator, r.close_rule, r.hours, r.extra, r.source_name, r.source_url, r.source_date, r.hash, now, now, r.id));
        const add = (kind: string, summary: string, o: string, n: string) =>
          stmts.push(db.prepare(`INSERT INTO changes(facility_id,ts,kind,summary,old,new,source_url) VALUES(?,?,?,?,?,?,?)`).bind(r.id, now, kind, summary, o || '', n || '', r.source_url));
        if ((old.close_rule || '') !== (r.close_rule || '')) add('정기 휴관일 변경', '공식 자료의 정기 휴관일이 바뀌었습니다', old.close_rule, r.close_rule);
        if ((old.hours || '') !== (r.hours || '')) add('운영시간 변경', '공식 자료의 운영시간이 바뀌었습니다', old.hours, r.hours);
        if ((old.close_rule || '') === (r.close_rule || '') && (old.hours || '') === (r.hours || '')) add('정보 갱신', '시설 정보(연락처·주소 등)가 갱신되었습니다', '', '');
      } else if (!old.last_seen || Date.now() - Date.parse(old.last_seen) > 20 * 3600 * 1000) seen.push(r.id); // D1 무료 쓰기 한도 보호: 하루 한 번만 갱신
      else unchangedFresh++;
    }
    for (const part of chunk(seen, 90)) stmts.push(db.prepare(`UPDATE facilities SET last_seen=? WHERE id IN (${ph(part.length)})`).bind(now, ...part));
    for (const part of chunk(stmts, 90)) await db.batch(part);
    stats = { ...stats, added, changed, unchanged: seen.length + unchangedFresh };
  } else if (body.op === 'status') {
    const stmts: any[] = [];
    let changed = 0;
    for (const r of rows) {
      const old: any = await db.prepare('SELECT state FROM status WHERE facility_id=?').bind(r.facility_id).first();
      stmts.push(db.prepare(`INSERT INTO status(facility_id,state,reason,start_date,end_date,detail,source_url,checked_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(facility_id) DO UPDATE SET state=excluded.state,reason=excluded.reason,start_date=excluded.start_date,end_date=excluded.end_date,detail=excluded.detail,source_url=excluded.source_url,checked_at=excluded.checked_at`)
        .bind(r.facility_id, r.state, r.reason || '', r.start_date || '', r.end_date || '', r.detail || '', r.source_url || '', now));
      if (old && old.state !== r.state) {
        changed++;
        stmts.push(db.prepare(`INSERT INTO changes(facility_id,ts,kind,summary,old,new,source_url) VALUES(?,?,?,?,?,?,?)`).bind(r.facility_id, now, '운영 상태 변경', `${old.state} → ${r.state}`, old.state, r.state, r.source_url || ''));
      } else if (!old) {
        stmts.push(db.prepare(`INSERT INTO changes(facility_id,ts,kind,summary,old,new,source_url) VALUES(?,?,?,?,?,?,?)`).bind(r.facility_id, now, '최초수집', `현재 상태 ${r.state} 확인`, '', r.state, r.source_url || ''));
      }
    }
    for (const part of chunk(stmts, 90)) await db.batch(part);
    stats = { ...stats, changed };
  } else if (body.op === 'notices') {
    const stmts: any[] = [];
    let added = 0;
    const byFac = new Map<string, any[]>();
    for (const r of rows) (byFac.get(r.facility_id) || byFac.set(r.facility_id, []).get(r.facility_id)!).push(r);
    for (const [fid, list] of byFac) {
      const had: any = await db.prepare('SELECT COUNT(*) n FROM notices WHERE facility_id=?').bind(fid).first();
      const exIds = new Set(((await db.prepare('SELECT id FROM notices WHERE facility_id=?').bind(fid).all()).results as any[]).map((x) => x.id));
      for (const r of list) {
        if (exIds.has(r.id)) continue;
        added++;
        stmts.push(db.prepare('INSERT OR IGNORE INTO notices(id,facility_id,title,date,url,checked_at) VALUES(?,?,?,?,?,?)').bind(r.id, fid, r.title, r.date, r.url, now));
        if (had.n > 0) stmts.push(db.prepare(`INSERT INTO changes(facility_id,ts,kind,summary,old,new,source_url) VALUES(?,?,?,?,?,?,?)`).bind(fid, now, '새 공지', r.title, '', r.date, r.url));
      }
    }
    for (const part of chunk(stmts, 90)) await db.batch(part);
    stats = { ...stats, added };
  } else if (body.op === 'waste') {
    const ids = rows.map((r) => r.id);
    const ex = new Map<string, any>();
    for (const part of chunk(ids, 90)) {
      const res = await db.prepare(`SELECT id,hash,last_seen FROM waste WHERE id IN (${ph(part.length)})`).bind(...part).all();
      for (const r of res.results as any[]) ex.set(r.id, r);
    }
    const stmts: any[] = [];
    const seen: string[] = [];
    let changed = 0, added = 0;
    for (const r of rows) {
      const o = ex.get(r.id); const h = o?.hash;
      if (h === undefined || h !== r.hash) {
        if (h === undefined) added++; else changed++;
        stmts.push(db.prepare(`INSERT INTO waste(id,sido,sido_en,sigungu,zone,zone_area,data,source_date,hash,last_seen) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET sido=excluded.sido,sido_en=excluded.sido_en,sigungu=excluded.sigungu,zone=excluded.zone,zone_area=excluded.zone_area,data=excluded.data,source_date=excluded.source_date,hash=excluded.hash,last_seen=excluded.last_seen`)
          .bind(r.id, r.sido, sidoEn(r.sido || ''), r.sigungu, r.zone, r.zone_area, r.data, r.source_date, r.hash, now));
        if (h !== undefined) stmts.push(db.prepare(`INSERT INTO changes(facility_id,ts,kind,summary,old,new,source_url) VALUES(?,?,?,?,?,?,?)`).bind('waste:' + r.id, now, '배출 정보 변경', `${r.sido} ${r.sigungu} ${r.zone || ''} 배출 정보가 바뀌었습니다`, '', '', 'https://www.data.go.kr/data/15025450/standard.do'));
      } else if (!o.last_seen || Date.now() - Date.parse(o.last_seen) > 20 * 3600 * 1000) seen.push(r.id);
    }
    for (const part of chunk(seen, 90)) stmts.push(db.prepare(`UPDATE waste SET last_seen=? WHERE id IN (${ph(part.length)})`).bind(now, ...part));
    for (const part of chunk(stmts, 90)) await db.batch(part);
    stats = { ...stats, added, changed, unchanged: seen.length };
  } else if (body.op === 'run') {
    await db.prepare('INSERT INTO runs(ts,job,ok,count,detail) VALUES(?,?,?,?,?)').bind(now, body.job, body.ok ? 1 : 0, body.count || 0, String(body.detail || '').slice(0, 800)).run();
  } else if (body.op === 'gsc') {
    const stmts = rows.map((r) => db.prepare('INSERT OR REPLACE INTO gsc(day,kind,key,clicks,impressions,position) VALUES(?,?,?,?,?,?)').bind(r.day, r.kind, r.key, r.clicks, r.impressions, r.position));
    for (const part of chunk(stmts, 90)) await db.batch(part);
  } else if (body.op === 'kv') {
    await db.prepare('INSERT OR REPLACE INTO kv(k,v,ts) VALUES(?,?,?)').bind(body.k, body.v, now).run();
  } else if (body.op === 'prune') {
    await db.prepare(`DELETE FROM hits WHERE day < date('now','-400 day')`).run();
    // 끝난 지 오래된 임시 휴관 공지(색인 ix_cl_end 범위만 읽음). 표가 없는 환경에서도 점검 작업이 멈추지 않게 한다.
    try { await db.prepare(`DELETE FROM closures WHERE end_date < date('now','-400 day')`).run(); } catch { /* */ }
  } else if (typeof body.op === 'string' && body.op.startsWith('closures')) {
    // 임시 휴관 공지(NoticeLens 판독): closures | closures_withdraw | closures_sync | closures_stats
    if (!['closures', 'closures_withdraw', 'closures_sync', 'closures_stats'].includes(body.op)) return json({ error: 'unknown op' }, 400);
    stats = { ...stats, ...(await closuresOp(db, body, now)) };
    if (stats.error) return json({ ok: false, ...stats }, 400);
  } else return json({ error: 'unknown op' }, 400);
  return json({ ok: true, ...stats });
};
