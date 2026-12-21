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
