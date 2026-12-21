import { hmac, safeEq } from './util';
export async function isAdmin(request: Request, env: any): Promise<boolean> {
  const c = (request.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith('adm='));
  if (!c || !env.SESSION_SECRET) return false;
  const [exp, sig] = c.slice(4).split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEq(sig, await hmac(env.SESSION_SECRET, exp));
}
export async function makeCookie(env: any) {
  const exp = String(Date.now() + 12 * 3600 * 1000);
  const sig = await hmac(env.SESSION_SECRET, exp);
  return `adm=${exp}.${sig}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`;
}
