// Log only response diagnostics. Requests can contain credentials and listener data.
function safeText(value, limit = 500) {
  if (typeof value !== 'string') return undefined;
  return value
    .replace(/\bBearer\s+[^\s,;"']+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk|rk|pk)[-_][a-z0-9_-]{12,}/gi, '[redacted]')
    .replace(/\bAIza[a-z0-9_-]{20,}/gi, '[redacted]')
    .replace(/\beyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+/gi, '[redacted]')
    .replace(/((?:access_token|refresh_token|api_key|client_secret|password)\s*[=:]\s*)[^\s,;"']+/gi, '$1[redacted]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted email]')
    .replace(/(https?:\/\/[^\s?]+)\?[^\s"']+/gi, '$1?[redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, limit);
}

export function logGenerationFailure(kind, stage, error) {
  console.error(JSON.stringify({ event: 'generation.failed', kind, stage, error: {
    name: safeText(error?.name, 80),
    code: safeText(error?.code || error?.cause?.code, 80),
    httpStatus: typeof error?.status === 'number' ? error.status : undefined,
    // Validation errors can include the entire generated document.
    message: error?.name === 'ZodError' ? 'Generated output failed validation.' : safeText(error?.message),
  } }));
}

export function serviceResponseDetails(body) {
  let parsed;
  try { parsed = JSON.parse(body); } catch { return {}; }
  const error = parsed?.error;
  if (!error || typeof error !== 'object') return {};
  return {
    code: typeof error.code === 'number' ? error.code : safeText(error.code, 100),
    status: safeText(error.status || error.type, 100),
    reason: safeText(error.details?.find?.(detail => detail?.reason)?.reason, 100),
    message: safeText(error.message),
  };
}

export async function serviceFetch(provider, operation, url, options, fetchImpl = globalThis.fetch) {
  let response;
  try {
    response = await fetchImpl(url, options);
  } catch (error) {
    console.error(JSON.stringify({ event: 'service.request.failed', provider, operation,
      error: { name: safeText(error?.name, 80), code: safeText(error?.cause?.code || error?.code, 80) } }));
    throw error;
  }
  if (!response.ok) {
    let details = {};
    try { details = serviceResponseDetails(await response.clone().text()); } catch { /* Response may be unreadable. */ }
    console.error(JSON.stringify({ event: 'service.response.failed', provider, operation,
      httpStatus: response.status,
      requestId: safeText(response.headers.get('x-request-id') || response.headers.get('request-id'), 120),
      error: details }));
  }
  return response;
}
