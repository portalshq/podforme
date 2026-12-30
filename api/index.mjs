import '../src/vercel-runtime.mjs';
const { handleRequest } = await import('../src/server.mjs');

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('podformeRoute');
  if (route && url.pathname === '/api/index') {
    url.searchParams.delete('podformeRoute');
    req.url = (/^(listen|c|stack|wall)\//.test(route) || route === 'wall' ? '/' : '/api/') + route + url.search;
  }
  return handleRequest(req, res);
}
