export function back(url: URL, to: string, tag: string) {
  const p = to && to.startsWith('/') && !to.startsWith('//') ? to : '/';
  return new Response(null, { status: 303, headers: { location: `${p}?sent=${tag}#sent` } });
}
export async function form(request: Request) {
  const ct = request.headers.get('content-type') || '';
  if (!ct.includes('form')) return null;
  return await request.formData();
}
export const clip = (v: any, n: number) => String(v ?? '').trim().slice(0, n);
export async function tooMany(db: any, table: string, mins = 60, max = 60) {
  const r: any = await db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE ts > ?`).bind(new Date(Date.now() - mins * 60000).toISOString()).first();
  return (r?.n || 0) > max;
}
