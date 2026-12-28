// Vercel uses temporary storage for local media and the preview SQLite fallback.
process.env.VERCEL = '1';
process.env.DATA_DIR = '/tmp/podforme';
process.env.SECURE_COOKIE = '1';
if (process.env.AUDIO_SPEECH_PROVIDER) {
  process.env.FFMPEG_PATH ||= (await import('@ffmpeg-installer/ffmpeg')).default.path;
  process.env.FFPROBE_PATH ||= (await import('@ffprobe-installer/ffprobe')).default.path;
}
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
