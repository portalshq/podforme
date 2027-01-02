import { createRudderStackHttpTransport, createRudderStackSink, rudderStackSource, dataPlaneUrl, RudderStackDeliveryError } from '@portalshq/analytics/adapters/rudderstack';
import { waitUntil } from '@vercel/functions';

// Delivery is independent of the event transaction. The queue preserves events
// across restarts and retries with the same message ID.
export async function initializeAnalytics(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS analytics_outbox (
      event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
      due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      lease TEXT, status TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE INDEX IF NOT EXISTS analytics_due ON analytics_outbox(status,due);
    CREATE TRIGGER IF NOT EXISTS analytics_enqueue AFTER INSERT ON events
    WHEN (SELECT consent FROM sessions WHERE id=NEW.session_id)=1
    BEGIN INSERT OR IGNORE INTO analytics_outbox(event_id,due) VALUES(NEW.id,unixepoch()*1000); END;
    DROP TRIGGER IF EXISTS referral_event;
    DROP TRIGGER IF EXISTS referral_activation_event;
  `);
}

export function analyticsConfig(env = process.env) {
  const source = rudderStackSource(env);
  if (!source.writeKey || !source.endpoint) return null;
  try {
    dataPlaneUrl(source.endpoint);
    return source;
  } catch { return null; }
}

export const utmKeys = ['source', 'medium', 'campaign', 'content', 'term'];
export const safeUtm = value => typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,80}$/.test(value) ? value : '';

export function sourceAttribution(clip) {
  const sources = JSON.parse(clip.content).sources;
  if (!Array.isArray(sources)) return {};
  const source = sources.find(item => item?.portals_channel_id || item?.portals_creator_id);
  return Object.fromEntries(['portals_channel_id', 'portals_creator_id']
    .filter(key => typeof source?.[key] === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(source[key]))
    .map(key => [key, source[key]]));
}

export function analyticsPayload(row, environment, anonymousId, referral = {}) {
  const attribution = JSON.parse(row.attribution);
  const utms = {};
  const campaign = {};
  for (const key of utmKeys) {
    const value = safeUtm(attribution[key]);
    if (value) {
      utms['utm_' + key] = value;
      campaign[key === 'campaign' ? 'name' : key] = value;
    }
  }
  return {
    type: 'track', messageId: row.id, anonymousId, event: row.name, timestamp: row.occurred,
    properties: { ...JSON.parse(row.properties), ...referral, ...utms, portals_app_id: 'podforme',
      product_name: 'podforme', environment, portals_event_id: row.id },
    context: { ip: '0.0.0.0', ...(Object.keys(campaign).length ? { campaign } : {}) },
  };
}

export async function drainAnalytics(db, hash, { env = process.env, send = fetch, limit = 25 } = {}) {
  const config = analyticsConfig(env);
  if (!config) return;
  const transport = createRudderStackHttpTransport({
    ...config, productName: 'podforme',
    fetch: (url, options) => {
      // The shared adapter sets routing and removes private properties. Add
      // campaign context from the sanitized UTM properties it retained.
      const body = JSON.parse(options.body);
      const campaign = {};
      for (const key of utmKeys) {
        const value = safeUtm(body.properties['utm_' + key]);
        if (value) campaign[key === 'campaign' ? 'name' : key] = value;
      }
      if (Object.keys(campaign).length) body.context.campaign = campaign;
      return send(url, { ...options, body: JSON.stringify(body) });
    },
  });
  const sink = createRudderStackSink(transport);
  for (let n = 0; n < limit; n++) {
    const now = Date.now();
    const lease = globalThis.crypto.randomUUID();
    const claim = await db.prepare(`UPDATE analytics_outbox SET lease=?,due=?,attempts=attempts+1
      WHERE event_id=(SELECT event_id FROM analytics_outbox WHERE status='pending' AND due<=? ORDER BY due LIMIT 1)
      RETURNING event_id,attempts`).get(lease, now + 60000, now);
    if (!claim) break;
    const row = await db.prepare(`SELECT e.*,s.attribution,s.consent FROM events e
      JOIN sessions s ON s.id=e.session_id WHERE e.id=?`).get(claim.event_id);
    let status = 'sent';
    try {
      if (!row?.consent) status = 'excluded';
      else {
        const ref = JSON.parse(row.attribution).ref;
        const clip = ref && /^custom\.(referral_|gift_redeemed)/.test(row.name)
          ? await db.prepare('SELECT e.content FROM share_clips c JOIN episodes e ON e.id=c.episode WHERE c.code=?').get(ref)
          : null;
        const payload = analyticsPayload(row, config.environment, hash(row.session_id).slice(0, 32),
          clip ? sourceAttribution(clip) : {});
        await sink.send([{
          id: row.id, name: row.name, version: row.version, occurredAt: row.occurred,
          provenance: payload.properties.portals_provenance || 'server',
          identity: { anonymousId: payload.anonymousId },
          properties: payload.properties,
        }]);
      }
    } catch (error) {
      if (error instanceof RudderStackDeliveryError && !error.options.retryable) status = 'failed';
      else {
        await db.prepare('UPDATE analytics_outbox SET lease=NULL,due=? WHERE event_id=? AND lease=?')
          .run(Date.now() + Math.min(3600000, 1000 * 2 ** Math.min(claim.attempts, 12)), claim.event_id, lease);
        continue;
      }
    }

    await db.prepare('UPDATE analytics_outbox SET status=?,lease=NULL WHERE event_id=? AND lease=?')
      .run(status, claim.event_id, lease);
  }
}

let retryTimer;
export function scheduleAnalytics(db, hash) {
  if (!analyticsConfig()) return;
  if (!process.env.VERCEL && !retryTimer) {
    retryTimer = setInterval(() => {
      void drainAnalytics(db, hash).catch(() => console.error('RudderStack retry failed.'));
    }, 15000);
    retryTimer.unref();
  }
  db.afterCommit(() => {
    const work = drainAnalytics(db, hash).catch(() => console.error('RudderStack delivery could not be scheduled.'));
    if (process.env.VERCEL) waitUntil(work);
  });
}
