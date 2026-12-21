import type { APIRoute } from 'astro';
import { makeCookie } from '../../lib/admin';
import { safeEq, sha } from '../../lib/util';
export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime.env;
  const ip = request.headers.get('cf-connecting-ip') || '';
  const key = 'fail:' + (await sha(ip, 10)) + ':' + new Date().toISOString().slice(0, 13);
  const row: any = await env.DB.prepare('SELECT v FROM kv WHERE k=?').bind(key).first();
  if (row && Number(row.v) >= 8) return new Response('시도 횟수 초과. 1시간 뒤 다시 시도하세요.', { status: 429 });
  const f = await request.formData();
  const pw = String(f.get('password') || '');
  if (env.ADMIN_PASSWORD && safeEq(pw, env.ADMIN_PASSWORD)) {
    return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': await makeCookie(env) } });
  }
  await env.DB.prepare('INSERT OR REPLACE INTO kv(k,v,ts) VALUES(?,?,?)').bind(key, String((row ? Number(row.v) : 0) + 1), new Date().toISOString()).run();
  return new Response(null, { status: 303, headers: { location: '/admin?e=1' } });
};
