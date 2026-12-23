import { SITE, SIDO_LIST, facPath, parseRule, kstNow, ymd } from '../lib/util';
import { currentClosures } from '../lib/closures';
import { all } from '../lib/db';
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export const GET = async ({ locals, request }: any) => {
  const cache = (caches as any).default;
  const hit = await cache.match(request.url);
  if (hit) return hit;
  const db = locals.runtime.env.DB;
  const urls: [string, string?][] = [['/'], ['/library'], ['/pool'], ['/sports'], ['/park'], ['/waste'], ['/about'], ['/contact'], ['/business'], ['/privacy'], ['/terms'], ['/yeonmal'], ['/yeonmal/library'], ['/yeonmal/sports'], ['/yeonmal/waste'], ['/yeonmal/park']];
  const day = (iso?: string) => (iso ? iso.slice(0, 10) : undefined);
  const fac = await all(db, 'SELECT id,cat,name,sido_en,sigungu,close_rule,hours,last_seen FROM facilities');
  const seenSido = new Set<string>(), seenCatSido = new Set<string>(), seenSg = new Set<string>();
  for (const f of fac) {
    if (f.cat !== 'park') {
      if (!f.close_rule && !f.hours) continue; // 내용 빈약한 페이지는 noindex 이므로 제외
      seenCatSido.add(`${f.cat}/${f.sido_en}`);
    }
    seenSido.add(f.sido_en);
    if (f.sigungu) seenSg.add(`${f.sido_en}/${f.sigungu}`);
    urls.push([facPath(f), day(f.last_seen)]);
  }
  for (const c of seenCatSido) urls.push([`/${c}`]);
  for (const s of seenSido) urls.push([`/area/${s}`]);
  for (const s of seenSg) { const [a, b] = s.split('/'); urls.push([`/area/${a}/${encodeURIComponent(b)}`]); }
  const w = await all(db, 'SELECT sido_en, sigungu, MAX(last_seen) t FROM waste GROUP BY sido_en, sigungu');
  const ws = new Set<string>();
  for (const r of w) { ws.add(r.sido_en); urls.push([`/waste/${r.sido_en}/${encodeURIComponent(r.sigungu)}`, day(r.t)]); }
  for (const s of ws) urls.push([`/waste/${s}`]);
  // 연말연시 페이지(시도·시군구)
  const ymf = await all(db, "SELECT DISTINCT cat, sido_en, sigungu FROM facilities WHERE cat!='park' AND sigungu!='' AND (close_rule!='' OR hours!='')");
  const ymS = new Set<string>();
  for (const f of ymf) { const t = f.cat === 'library' ? 'library' : 'sports'; ymS.add(`/yeonmal/${t}/${f.sido_en}`); ymS.add(`/yeonmal/${t}/${f.sido_en}/${encodeURIComponent(f.sigungu)}`); }
  for (const r of w) { ymS.add(`/yeonmal/waste/${r.sido_en}`); ymS.add(`/yeonmal/waste/${r.sido_en}/${encodeURIComponent(r.sigungu)}`); }
  for (const u of ymS) urls.push([u]);
  // 임시 휴관 공지 모음: 실린 공지가 있을 때만 넣는다(없으면 그 쪽은 noindex)
  const cl = await currentClosures(db, ymd(kstNow()));
  if (cl.length) urls.push(['/imsi', day(cl.reduce((m, r) => ((r.received_at || '') > m ? r.received_at : m), ''))]);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(([u, m]) => `<url><loc>${x(SITE + u)}</loc>${m ? `<lastmod>${m}</lastmod>` : ''}</url>`).join('\n') + '\n</urlset>';
  const res = new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  locals.runtime.ctx.waitUntil(cache.put(request.url, res.clone()));
  return res;
};
