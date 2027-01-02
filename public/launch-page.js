import { launchSamples } from './launch-samples.js';
import { annualPrice, monthlyPrice, refundDays } from '../src/catalog.mjs';
import { formatMoney, planPrices } from './pricing.js';

const params = new URLSearchParams(location.search);
const campaign = params.get('utm_campaign');
const key = Object.hasOwn(launchSamples, campaign) ? campaign : 'interviews';
const sample = launchSamples[key];
document.title = sample.title + ' · PodForMe';
document.querySelector('h1').textContent = sample.title;
document.querySelector('audio').src = '/media/launch/' + key + '.mp3';
document.querySelector('#takeaway').textContent = sample.takeaway;
const sources = document.querySelector('#sources');
for (const [title, url] of sample.sources) {
  const link = document.createElement('a');
  link.href = url;
  link.rel = 'noreferrer';
  link.textContent = title;
  if (sources.childNodes.length) sources.append(' · ');
  sources.append(link);
}
const start = document.querySelector('.start');
const url = new URL(start.href);
url.searchParams.set('utm_campaign', key);
for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
  const value = params.get(name);
  if (value && /^[a-zA-Z0-9_.-]{1,80}$/.test(value)) url.searchParams.set(name, value);
}
start.href = url.href;
const prices = planPrices({ annual_cents: annualPrice, monthly_cents: monthlyPrice });
document.querySelector('#price').textContent = prices.monthlyEquivalent + '/mo billed ' + formatMoney(prices.annual) +
  ' yearly · Save ' + formatMoney(prices.savings) + ' · Or ' + formatMoney(prices.monthly) +
  '/mo billed monthly · ' + refundDays + '-day refund guarantee';
