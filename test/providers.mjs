// Loaded only in the isolated integration-test server. No real provider credentials or charges.
import { mock } from 'node:test';
import { EventEmitter } from 'node:events';
import { writeFileSync, appendFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import Stripe from 'stripe';

const dir = process.env.DATA_DIR;
const price = {
  id: 'price_podforme',
  currency: 'usd',
  unit_amount: 12000,
  active: true,
  livemode: false,
  recurring: { interval: 'year', interval_count: 1 },
};
const customer = 'cus_fixture';
let checkout;
let sequence = 0;
const stripe = new Stripe('sk_test_fixture');
const replace = (resource, name, fn) => {
  Object.getPrototypeOf(resource)[name] = fn;
};
replace(stripe.accounts, 'retrieveCurrent', async () => ({ id: 'acct_podforme' }));
replace(stripe.prices, 'retrieve', async (id) => {
  assert.equal(id, price.id);
  return price;
});
replace(stripe.checkout.sessions, 'create', async (input) => {
  assert.equal(input.mode, 'subscription');
  assert.equal(input.line_items[0].price, price.id);
  assert.equal(input.subscription_data.metadata.product, 'podforme');
  assert.equal(input.subscription_data.billing_mode.type, 'flexible');
  sequence++;
  checkout = {
    ...input,
    id: sequence === 1 ? 'cs_test_fixture' : 'cs_test_fixture_' + sequence,
    status: 'complete',
    payment_status: sequence === 1 ? 'unpaid' : 'paid',
    livemode: false,
    currency: 'usd',
    amount_subtotal: 12000,
    customer,
    customer_details: {
      email: 'listener@example.org',
    },
    subscription: 'sub_fixture_' + sequence,
  };
  return { id: checkout.id, url: input.success_url.replace('{CHECKOUT_SESSION_ID}', checkout.id) };
});
replace(stripe.checkout.sessions, 'retrieve', async (id) => {
  assert.equal(id, checkout.id);
  return checkout;
});
replace(stripe.subscriptions, 'retrieve', async (id) => {
  const path = join(dir, 'subscription-state');
  const status = existsSync(path) ? readFileSync(path, 'utf8') : 'active';
  const paid = status !== 'past_due';
  return {
    id,
    metadata: checkout.metadata,
    livemode: false,
    customer,
    status: status === 'renewed' ? 'active' : status,
    items: { data: [{ price, quantity: 1, current_period_end: Math.floor(Date.now() / 1000) + 86400 }] },
    latest_invoice: {
      id: status === 'active' ? 'in_test' : 'in_renewal',
      customer, amount_paid: paid ? 12000 : 0, status: paid ? 'paid' : 'open', currency: 'usd',
    },
  };
});
replace(stripe.billingPortal.sessions, 'create', async (input) => ({ url: input.return_url }));

const notes =
  'A detailed editorial brief grounded in the relationship between the listener’s interests, a concrete example from a primary source, an independent check, and a useful challenge to the conventional account. Consider the intended learning context and chosen format.';
const episode = {
  title: 'Who owns the first draft?',
  topics: ['Artificial intelligence', 'Entrepreneurship'],
};
const script =
  'A founder shows a customer two versions of the same idea and asks which one they would actually use. ';
const description = 'A daily exploration of the practical choices behind an emerging technology.';
let tasteIdeas;
const localFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (process.env.TURSO_TEST_DATABASE_URL && url instanceof Request &&
      new URL(url.url).origin === 'http://127.0.0.1:' + new URL(process.env.TURSO_TEST_DATABASE_URL).port)
    return localFetch(url, options);
  const input = JSON.parse(options.body);
  if (url === 'https://api.resend.com/emails') {
    const code = input.text.match(/\b\d{6}\b/)[0];
    writeFileSync(join(dir, 'test-code'), code, { mode: 0o600 });
    return Response.json({ id: 'email_test' });
  }
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal(input.store, false);
  const data = JSON.parse(input.input);
  if (data.listener) {
    const selected = [tasteIdeas[0], tasteIdeas[2]].map(({ format, title, description }) => ({
      format, title, description,
    }));
    assert.deepEqual(data.listener.examplesTheyChose, selected);
  }
  let text;
  const annotations = [];
  const output = [];
  if (input.text?.format.name === 'taste_test') {
    assert.deepEqual(data.interests, episode.topics);
    assert.ok(data.focusPrompt.includes('sales lead'));
    assert.equal(data.style, 'Analytical');
    assert.equal(data.listenerName, undefined);
    assert.equal(data.email, undefined);
    assert.equal(data.alertPhone, undefined);
    tasteIdeas = [
      ['Case study', 'A founder’s first sales hire', 'Follow a team as it hands over its first customer conversation.', 'facade'],
      ['Experiment', 'Can a model qualify a lead?', 'Compare a model’s shortlist with the founder’s actual sales calls.', 'circuit'],
      ['Debate', 'Who should own the pitch?', 'Hear both sides of the choice between hiring and staying hands-on.', 'prism'],
      ['Workshop', 'Build your first sales scorecard', 'Use the last five calls to decide what to measure before hiring.', 'book'],
    ].map(([format, title, description, cover]) => ({ format, title, description, cover }));
    text = JSON.stringify({ concepts: tasteIdeas });
    appendFileSync(join(dir, 'calls'), 'taste\n');
  } else if (input.tools) {
    assert.ok(data.brief === notes || data.brief.startsWith('Create a named daily coaching show'));
    output.push({ type: 'web_search_call', status: 'completed' });
    annotations.push(
      { type: 'url_citation', title: 'Source A', url: 'https://example.org/a' },
      { type: 'url_citation', title: 'Source B', url: 'https://example.org/b' },
      { type: 'url_citation', title: 'Unused source', url: 'https://example.org/c' },
    );
    text = 'Research notes for the test program.';
    appendFileSync(join(dir, 'calls'), 'research\n');
  } else if (input.text) {
    assert.ok(data.brief === notes || data.brief.startsWith('Create a named daily coaching show'));
    assert.equal(data.research.sources.length, 3);
    const words = data.context ? data.listener.minutes * 148 : 140;
    const generated = {
      description,
      actionPrompt: 'Ask two recent prospects which objection nearly killed the deal before discounting.',
      script: script.repeat(Math.round(words / 19)),
      evidence: [1, 2],
    };
    text = JSON.stringify(
      data.context
        ? {
            ...generated,
            ...(data.context.next || { title: 'A new subject', topics: [data.listener.interests[0]] }),
          }
        : {
            ...generated,
            name: 'The Working Draft',
            cover: 'staircase',
            episodes: [
              episode,
              ...[
                'The product that changed hands',
                'When to stop iterating',
                'How to measure the cost of waiting',
                'An experiment with two customers',
              ].map((title) => ({ ...episode, title })),
            ],
          },
    );
    appendFileSync(join(dir, 'calls'), 'write\n');
  } else {
    assert.ok(data.listener.goal);
    assert.ok(data.listener.interests.length);
    text = notes;
    appendFileSync(join(dir, 'calls'), 'enhance\n');
  }
  output.push({ type: 'message', content: [{ type: 'output_text', text, annotations }] });
  return Response.json({ output, status: 'completed' });
};

class TestSpeech extends EventEmitter {
  constructor() {
    super();
    queueMicrotask(() => this.dispatch({ type: 'session.created' }));
  }
  dispatch(data) {
    this.emit('message', JSON.stringify(data));
  }
  send(raw) {
    const event = JSON.parse(raw);
    if (event.type === 'session.update') this.dispatch({ type: 'session.updated' });
    if (event.type === 'response.create') {
      const words = event.response.input[0].content[0].text.trim().split(/\s+/).length;
      const pcm = Buffer.alloc(Math.round((words / 148) * 60) * 48000);
      this.dispatch({ type: 'response.output_audio.delta', delta: pcm.toString('base64') });
      this.dispatch({ type: 'response.done', response: { status: 'completed' } });
      appendFileSync(join(dir, 'calls'), 'voice\n');
    }
  }
  close() {}
  terminate() {}
}
mock.module('ws', { defaultExport: TestSpeech, namedExports: { WebSocket: TestSpeech } });
