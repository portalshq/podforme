// Vercel invokes this handler per request. Local SQLite is for preview sessions only.
process.env.VERCEL = '1';
process.env.DATA_DIR = '/tmp/podforme';
process.env.SECURE_COOKIE = '1';
const { handleRequest } = await import('../src/server.mjs');

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('podformeRoute');
  if (route && url.pathname === '/api/index') {
    url.searchParams.delete('podformeRoute');
    req.url = '/api/' + route + url.search;
  }
  return handleRequest(req, res);
}
