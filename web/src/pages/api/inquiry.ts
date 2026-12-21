import type { APIRoute } from 'astro';
import { back, form, clip, tooMany } from './_form';
export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const db = (locals as any).runtime.env.DB;
  const f = await form(request);
  if (!f) return new Response('bad', { status: 400 });
  if (clip(f.get('website'), 10)) return back(new URL(request.url), clip(f.get('back'), 300), '1'); // 스팸 봇
  const email = clip(f.get('email'), 200), msg = clip(f.get('message'), 1500);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || msg.length < 3 || f.get('consent') !== '1') return new Response('필수 항목을 확인하세요', { status: 400 });
  if (await tooMany(db, 'inquiries')) return new Response('잠시 후 다시 시도하세요', { status: 429 });
  await db.prepare('INSERT INTO inquiries(kind,org,email,message,ts) VALUES(?,?,?,?,?)').bind(clip(f.get('kind'), 30), clip(f.get('org'), 100), email, msg, new Date().toISOString()).run();
  return back(new URL(request.url), clip(f.get('back'), 300), '1');
};
