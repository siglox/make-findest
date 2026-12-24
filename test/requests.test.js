// Runs each module's request and response against a fake Findest API, with a
// small stand-in for Make's template engine (the real one is not public).
// It covers only the functions this app uses; an unknown one fails the test.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const base = read('base.imljson');
const connection = { apiKey: 'fk_live_test' };

const functions = {
  omit: (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))),
  ifempty: (v, other) => (v === undefined || v === null || v === '' ? other : v),
  encodeURL: encodeURIComponent,
  toCollection: (list, k, v) => Object.fromEntries((list ?? []).map((i) => [i[k], i[v]])),
  parseDate: (value, format, zone) => {
    assert.deepStrictEqual([format, zone], ['YYYY-MM-DDTHH:mm:ss', 'UTC']);
    return new Date(`${value.slice(0, 19)}Z`);
  },
};
const evaluate = (code, scope) => {
  const all = { ...functions, ...scope };
  // Arguments are separated by commas: a `;` is a syntax error here, as in Make.
  return new Function(...Object.keys(all), `return (${code});`)(...Object.values(all));
};
function render(value, scope) {
  if (Array.isArray(value)) return value.map((v) => render(v, scope));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '{{...}}') Object.assign(out, render(v, scope));
      else out[k] = render(v, scope);
    }
    return out;
  }
  if (typeof value !== 'string') return value;
  const whole = /^\{\{((?:(?!\}\}).)*)\}\}$/.exec(value);
  if (whole) return evaluate(whole[1], scope);
  return value.replace(/\{\{(.*?)\}\}/g, (_, code) => evaluate(code, scope) ?? '');
}

function run(spec, parameters, api) {
  const scope = { parameters, connection };
  const url = render(spec.url, scope);
  const request = {
    url: url.startsWith('http') ? url.replace(/([^:])\/\//, '$1/') : base.baseUrl + url,
    method: render(spec.method, scope),
    headers: { ...render(base.headers, scope), ...render(spec.headers ?? {}, scope) },
    qs: render(spec.qs ?? {}, scope),
    body: render(spec.body, scope),
  };
  const response = { statusCode: 200, headers: {}, body: api(request) };
  const { iterate, output, limit, trigger } = spec.response;
  if (!iterate) return { request, output: render(output, { ...scope, ...response }) };
  const all = render(iterate.container ?? iterate, { ...scope, ...response });
  const items = all.filter((item) => !iterate.condition || render(iterate.condition, { ...scope, ...response, item }));
  return {
    request,
    output: items.slice(0, render(limit, scope)).map((item) => render(output, { ...scope, item })),
    trigger: trigger && items.map((item) => render(trigger, { ...scope, item })),
  };
}

const communication = (id) => read(`modules/${id}/communication.imljson`);
const document = (id, status, date = '2026-12-24T21:15:12.241474+00:00') => ({
  ...read('modules/getDocument/samples.imljson'), id, status, destination: { file_id: 'x' }, created_at: date, updated_at: date,
});
const fields = read('modules/getDocument/interface.imljson').map((f) => f.name).sort();

test('every request goes to api.findest.site with the key', () => {
  const calls = [];
  const api = (request) => { calls.push(request); return { documents: [], rules: [], document: document('a', 'uploaded') }; };
  for (const id of readdirSync(new URL('../modules', import.meta.url))) {
    run(communication(id), { limit: 10, id: 'a', url: '/v1/me', method: 'GET' }, api);
  }
  run(read('rpcs/listRules/communication.imljson'), {}, api);
  assert.strictEqual(calls.length, 7);
  for (const { url, headers } of calls) {
    assert.ok(url.startsWith('https://api.findest.site/v1/'), url);
    assert.strictEqual(headers.Authorization, 'Bearer fk_live_test');
  }
  assert.strictEqual(read('connections/apikey/communication.imljson').url, 'https://api.findest.site/v1/me');
});

test('documents come out with real dates and exactly the described fields', () => {
  for (const id of ['getDocument', 'archiveFile']) {
    const { output } = run(communication(id), { id: 'a' }, () => ({ document: document('a', 'uploaded') }));
    assert.deepStrictEqual(Object.keys(output).sort(), fields, id);
    assert.strictEqual(output.created_at.toISOString(), '2026-12-24T21:15:12.000Z');
  }
  for (const id of ['archiveFile', 'searchDocuments', 'watchArchivedDocuments', 'watchDocumentsNeedingAttention']) {
    assert.deepStrictEqual(read(`modules/${id}/interface.imljson`).map((f) => f.name).sort(), fields, id);
  }
});

test('the attention trigger returns only documents with a problem', () => {
  const statuses = ['uploaded', 'no_rule', 'pending', 'failed', 'plan_limit', 'classifying', 'needs_review'];
  const { output, trigger } = run(communication('watchDocumentsNeedingAttention'), { limit: 10 },
    () => ({ documents: statuses.map((s, i) => document(String(i), s)) }));
  assert.deepStrictEqual(output.map((d) => d.status), ['no_rule', 'failed', 'plan_limit', 'needs_review']);
  assert.strictEqual(trigger[0].order, 'unordered'); // the API sorts by creation, we follow the last update
});

test('limits and filters', () => {
  const many = Array.from({ length: 30 }, (_, i) => document(String(i), 'uploaded'));
  const search = run(communication('searchDocuments'), { limit: 5, status: 'failed' }, () => ({ documents: many }));
  assert.strictEqual(search.output.length, 5);
  assert.deepStrictEqual(search.request.qs, { status: 'failed', limit: 200 });
  assert.strictEqual(run(communication('searchDocuments'), {}, () => ({ documents: many })).output.length, 30);
  assert.strictEqual(run(communication('watchArchivedDocuments'), { limit: 3 }, () => ({ documents: many })).output.length, 3);
});

test('a file without a chosen rule sends an empty rule', () => {
  const { request } = run(communication('archiveFile'), { data: 'bytes', fileName: 'a.pdf' }, () => ({ document: document('a', 'pending') }));
  assert.deepStrictEqual(request.body, { file: { value: 'bytes', options: { filename: 'a.pdf' } }, rule_id: '' });
});

test('the API call can only reach Findest', () => {
  for (const url of ['/v1/me', 'v1/me', '//evil.com/x', 'https://evil.com', '@evil.com', '.evil.com']) {
    const { request } = run(communication('makeApiCall'), { url, method: 'GET', qs: [{ key: 'limit', value: '5' }] }, () => ({}));
    assert.strictEqual(new URL(request.url).host, 'api.findest.site', url);
    assert.deepStrictEqual(request.qs, { limit: '5' });
  }
});
