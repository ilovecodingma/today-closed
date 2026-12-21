import { defineMiddleware } from 'astro:middleware';
import { classify, sha, kstNow, ymd } from './lib/util';

export const onRequest = defineMiddleware(async (context, next) => {
  const res = await next();
  try {
    const url = new URL(context.request.url);
    const p = url.pathname;
    if (p.startsWith('/api/') || p.startsWith('/admin') || p === '/favicon.svg') return res;
    if (context.request.method !== 'GET' && context.request.method !== 'HEAD') return res;
    const rt: any = (context.locals as any).runtime;
    const db = rt?.env?.DB;
    if (!db) return res;
    const ua = context.request.headers.get('user-agent') || '';
    const ref = context.request.headers.get('referer') || '';
    const c = classify(ua, ref, context.request.url);
    const ip = context.request.headers.get('cf-connecting-ip') || '';
    const now = new Date();
    const day = ymd(kstNow(now));
    const region = (context.request as any).cf?.country || '';
    const log = async () => {
      const visitor = c.klass === 'human' ? await sha(ip + '|' + ua + '|' + day, 12) : '';
      await db
        .prepare('INSERT INTO hits(ts,day,path,status,klass,bot,ref_kind,ref_host,ref_name,visitor,region) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .bind(now.toISOString(), day, p.slice(0, 200), res.status, c.klass, c.bot, c.ref_kind, c.ref_host, c.ref_name, visitor, region)
        .run();
    };
    rt.ctx?.waitUntil(log().catch(() => {}));
  } catch { /* 로그 실패는 무시 */ }
  return res;
});
