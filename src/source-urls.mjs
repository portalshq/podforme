const destinations = new Map();

// Vertex returns a redirect URI for some grounded sources.
export async function sourceDestination(uri) {
  let url = typeof uri === 'string' ? URL.parse(uri) : null;
  const original = url?.href;
  if (destinations.has(original)) return destinations.get(original);
  for (let hop = 0; hop < 5; hop++) {
    if (url?.protocol !== 'https:' || url.username || url.password) return null;
    if (url.hostname !== 'vertexaisearch.cloud.google.com') {
      if (/(^|\.)google(?:apis|usercontent)?\.com$/i.test(url.hostname) ||
          /(^|\.)google\.[a-z.]+$/i.test(url.hostname)) return null;
      if (original !== url.href) {
        if (destinations.size >= 1000) destinations.clear();
        destinations.set(original, url.href);
      }
      return url.href;
    }
    try {
      const response = await fetch(url.href, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (response.status < 300 || response.status >= 400 || !location) return null;
      url = URL.parse(location, url.href);
    } catch {
      return null;
    }
  }
  return null;
}

export async function resolvePublicSources(content) {
  const sources = content.sources ?? content.research?.sources;
  if (!Array.isArray(sources)) return [];
  const resolved = await Promise.all(sources.map(async (source) => {
    const url = await sourceDestination(source?.url);
    return url ? { title: source.title || new URL(url).hostname, url } : null;
  }));
  return resolved.filter(Boolean);
}
