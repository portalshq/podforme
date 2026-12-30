// Vercel uses temporary storage for local media and the preview SQLite fallback.
process.env.VERCEL = '1';
delete process.env.PODFORME_SCHEDULED;
process.env.DATA_DIR = '/tmp/podforme';
process.env.SECURE_COOKIE = '1';
if (process.env.AUDIO_SPEECH_PROVIDER) {
  if (process.platform === 'linux' && process.arch === 'x64') {
    process.env.FFMPEG_PATH ||= process.cwd() + '/node_modules/@ffmpeg-installer/linux-x64/ffmpeg';
    process.env.FFPROBE_PATH ||= process.cwd() + '/node_modules/@ffprobe-installer/linux-x64/ffprobe';
  } else {
    process.env.FFMPEG_PATH ||= (await import('@ffmpeg-installer/ffmpeg')).default.path;
    process.env.FFPROBE_PATH ||= (await import('@ffprobe-installer/ffprobe')).default.path;
  }
}
if (process.env.VERCEL_ENV === 'production') {
  process.env.APP_ORIGIN ||= 'https://podforme.com';
  if (process.env.PODFORME_LAUNCH === '1' && process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) {
    process.env.PODFORME_SCHEDULED = '1';
    process.env.LIFECYCLE_EMAILS ||= '1';
  }
}
