import type { APIRoute } from 'astro';
export const prerender = false;
export const GET: APIRoute = async () => new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': 'adm=; Path=/; Max-Age=0; HttpOnly; Secure' } });
