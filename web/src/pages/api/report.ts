import type { APIRoute } from 'astro';
import { back, form, clip, tooMany } from './_form';
export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const db = (locals as any).runtime.env.DB;
  const f = await form(request);
  if (!f) return new Response('bad', { status: 400 });
  const msg = clip(f.get('message'), 800);
  if (msg.length < 3) return new Response('내용을 입력하세요', { status: 400 });
  if (await tooMany(db, 'reports')) return new Response('잠시 후 다시 시도하세요', { status: 429 });
  await db.prepare('INSERT INTO reports(facility_id,message,contact,ts) VALUES(?,?,?,?)').bind(clip(f.get('facility_id'), 40), msg, clip(f.get('contact'), 100), new Date().toISOString()).run();
  return back(new URL(request.url), clip(f.get('back'), 300), 'rep');
};
