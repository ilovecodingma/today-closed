import type { APIRoute } from 'astro';
import { back, form, clip, tooMany } from './_form';
export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const db = (locals as any).runtime.env.DB;
  const f = await form(request);
  if (!f) return new Response('bad', { status: 400 });
  const email = clip(f.get('email'), 200), fid = clip(f.get('facility_id'), 40);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || f.get('consent') !== '1') return new Response('이메일과 동의가 필요합니다', { status: 400 });
  if (await tooMany(db, 'subscriptions')) return new Response('잠시 후 다시 시도하세요', { status: 429 });
  await db.prepare('INSERT OR IGNORE INTO subscriptions(email,facility_id,consent,ts) VALUES(?,?,?,?)').bind(email, fid, '동의함:변경 안내 이메일 수집·이용', new Date().toISOString()).run();
  return back(new URL(request.url), clip(f.get('back'), 300), 'sub');
};
