import { jest } from '@jest/globals';
import 'dotenv/config';
import { createServer } from 'http';
import app from '../app.js';
import prisma from '../src/config/db.js';

jest.setTimeout(40000);

const stamp = Date.now();
const password = 'Pass123!';
const email = `flow-${stamp}@example.com`;
const otherEmail = `flow-other-${stamp}@example.com`;

let server;
let base;
let token;
let otherToken;
let userId;
let otherUserId;
let collectionId;
let requestId;
let environmentId;
let scriptId;
let historyId;

const api = async (method, path, { token: auth, body, raw } = {}) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(raw ? {} : { 'Content-Type': 'application/json' }),
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await response.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => {});
  if (otherUserId) await prisma.user.delete({ where: { id: otherUserId } }).catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('ApiFlow HTTP API', () => {
  test('register rejects missing fields and accepts a new user', async () => {
    const missing = await api('POST', '/api/auth/register', { body: { email } });
    expect(missing.status).toBe(400);

    const created = await api('POST', '/api/auth/register', {
      body: { name: 'Flow Tester', email, password },
    });
    expect(created.status).toBe(201);
    expect(created.data.data.token).toEqual(expect.any(String));
    expect(created.data.data.user.email).toBe(email);
    token = created.data.data.token;
    userId = created.data.data.user.id;

    const duplicate = await api('POST', '/api/auth/register', {
      body: { name: 'Flow Tester', email, password },
    });
    expect(duplicate.status).toBe(409);
  });

  test('login rejects a wrong password and returns a token for the right one', async () => {
    const missing = await api('POST', '/api/auth/login', { body: { email } });
    expect(missing.status).toBe(400);

    const wrong = await api('POST', '/api/auth/login', {
      body: { email, password: 'WrongPass1!' },
    });
    expect(wrong.status).toBe(401);

    const ok = await api('POST', '/api/auth/login', { body: { email, password } });
    expect(ok.status).toBe(200);
    token = ok.data.data.token;
  });

  test('profile requires a token, updates the name, and rejects a bad password change', async () => {
    const anon = await api('GET', '/api/auth/me');
    expect(anon.status).toBe(401);

    const badToken = await api('GET', '/api/auth/me', { token: 'not-a-jwt' });
    expect(badToken.status).toBe(401);

    const me = await api('GET', '/api/auth/me', { token });
    expect(me.status).toBe(200);
    expect(me.data.data.email).toBe(email);

    const renamed = await api('PUT', '/api/auth/me', {
      token,
      body: { name: 'Flow Updated', email },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.data.data.name).toBe('Flow Updated');

    const badPassword = await api('PUT', '/api/auth/me', {
      token,
      body: { newPassword: 'NextPass1!' },
    });
    expect(badPassword.status).toBe(400);

    const wrongCurrent = await api('PUT', '/api/auth/me', {
      token,
      body: { currentPassword: 'nope', newPassword: 'NextPass1!' },
    });
    expect(wrongCurrent.status).toBe(400);
  });

  test('collections can be created, renamed, and hidden from another user', async () => {
    const missing = await api('POST', '/api/collections', { token, body: {} });
    expect(missing.status).toBe(400);

    const created = await api('POST', '/api/collections', {
      token,
      body: { name: 'Demo collection' },
    });
    expect(created.status).toBe(201);
    collectionId = created.data.data.id;

    const renamed = await api('PUT', `/api/collections/${collectionId}`, {
      token,
      body: { name: 'Renamed collection' },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.data.data.name).toBe('Renamed collection');

    const list = await api('GET', '/api/collections', { token });
    expect(list.data.data.some((item) => item.id === collectionId)).toBe(true);

    const other = await api('POST', '/api/auth/register', {
      body: { name: 'Other', email: otherEmail, password },
    });
    otherToken = other.data.data.token;
    otherUserId = other.data.data.user.id;

    const hidden = await api('PUT', `/api/collections/${collectionId}`, {
      token: otherToken,
      body: { name: 'Stolen' },
    });
    expect(hidden.status).toBe(404);

    const missingCollection = await api('DELETE', '/api/collections/99999999', { token });
    expect(missingCollection.status).toBe(404);
  });

  test('saved requests keep the body text and can be edited', async () => {
    const created = await api('POST', '/api/requests', {
      token,
      body: {
        name: 'Get todo',
        method: 'GET',
        url: 'https://jsonplaceholder.typicode.com/todos/1',
        headers: { Accept: 'application/json' },
        queryParams: {},
        body: '{"note":"keep me"}',
        collectionId,
      },
    });
    expect(created.status).toBe(201);
    expect(created.data.data.body).toBe('{"note":"keep me"}');
    requestId = created.data.data.id;

    const listed = await api('GET', `/api/requests/collection/${collectionId}`, { token });
    expect(listed.status).toBe(200);
    expect(listed.data.data.some((item) => item.id === requestId)).toBe(true);

    const one = await api('GET', `/api/requests/${requestId}`, { token });
    expect(one.data.data.method).toBe('GET');

    const updated = await api('PUT', `/api/requests/${requestId}`, {
      token,
      body: {
        name: 'Get todo updated',
        method: 'GET',
        url: 'https://jsonplaceholder.typicode.com/todos/1',
        headers: { Accept: 'application/json' },
        queryParams: { demo: '1' },
        body: '',
      },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.data.body).toBeNull();
    expect(updated.data.data.name).toBe('Get todo updated');

    const foreign = await api('GET', `/api/requests/${requestId}`, { token: otherToken });
    expect(foreign.status).toBe(404);
  });

  test('environments substitute variables into an outgoing request', async () => {
    const created = await api('POST', '/api/environments', {
      token,
      body: {
        name: 'Local',
        variables: [
          { key: 'host', value: 'https://jsonplaceholder.typicode.com' },
          { key: 'todoId', value: '1' },
        ],
      },
    });
    expect(created.status).toBe(201);
    environmentId = created.data.data.id;
    expect(created.data.data.variables).toHaveLength(2);

    const updated = await api('PUT', `/api/environments/${environmentId}`, {
      token,
      body: {
        name: 'Local renamed',
        variables: [
          { key: 'host', value: 'https://jsonplaceholder.typicode.com' },
          { key: 'todoId', value: '1' },
        ],
      },
    });
    expect(updated.data.data.name).toBe('Local renamed');

    const list = await api('GET', '/api/environments', { token });
    expect(list.data.data.some((item) => item.id === environmentId)).toBe(true);

    const missingEnv = await api('GET', '/api/environments/99999999', { token });
    expect(missingEnv.status).toBe(404);
  });

  test('proxy validates input, reports a bad URL, and returns a live response', async () => {
    const missing = await api('POST', '/api/proxy/execute', { token, body: { method: 'GET' } });
    expect(missing.status).toBe(400);

    const badUrl = await api('POST', '/api/proxy/execute', {
      token,
      body: { method: 'GET', url: 'not a url' },
    });
    expect(badUrl.status).toBe(200);
    expect(badUrl.data.data.status).toBeNull();
    expect(JSON.stringify(badUrl.data.data.body)).toMatch(/Invalid URL/i);

    const live = await api('POST', '/api/proxy/execute', {
      token,
      body: {
        method: 'GET',
        url: '{{host}}/todos/{{todoId}}',
        headers: {},
        queryParams: {},
        environmentId,
      },
    });
    expect(live.status).toBe(200);
    expect(live.data.data.status).toBe(200);
    expect(live.data.data.body.userId).toBe(1);
    expect(live.data.data.durationMs).toEqual(expect.any(Number));
    expect(live.data.data.headers).toEqual(expect.any(Object));
  });

  test('history stores the call and can drop one item or everything', async () => {
    const list = await api('GET', '/api/history?limit=20', { token });
    expect(list.status).toBe(200);
    expect(list.data.data.length).toBeGreaterThan(0);
    historyId = list.data.data[0].id;
    expect(list.data.data[0].requestData.url).toContain('jsonplaceholder');

    const one = await api('GET', `/api/history/${historyId}`, { token });
    expect(one.status).toBe(200);

    const foreign = await api('DELETE', `/api/history/${historyId}`, { token: otherToken });
    expect(foreign.status).toBe(404);

    const removed = await api('DELETE', `/api/history/${historyId}`, { token });
    expect(removed.status).toBe(200);

    const cleared = await api('DELETE', '/api/history/clear', { token });
    expect(cleared.status).toBe(200);
    const after = await api('GET', '/api/history', { token });
    expect(after.data.data).toEqual([]);
  });

  test('curl import and body generation reject bad input and return a payload', async () => {
    const missingCurl = await api('POST', '/api/curl/parse', { token, body: {} });
    expect(missingCurl.status).toBe(400);

    const parsed = await api('POST', '/api/curl/parse', {
      token,
      body: {
        curl: 'curl -X POST "https://api.example.com/users?active=true" -H "Accept: application/json" -d "{\\"name\\":\\"Ann\\"}"',
      },
    });
    expect(parsed.status).toBe(200);
    expect(parsed.data.data.method).toBe('POST');
    expect(parsed.data.data.url).toContain('https://api.example.com/users');
    expect(parsed.data.data.queryParams.active).toBe('true');

    const badCurl = await api('POST', '/api/curl/parse', { token, body: { curl: 'wget https://example.com' } });
    expect(badCurl.status).toBe(400);

    const emptyBody = await api('POST', '/api/generate-body', { token, body: { format: 'json' } });
    expect(emptyBody.status).toBe(400);

    const badSchema = await api('POST', '/api/generate-body', {
      token,
      body: { format: 'json', schema: '{oops' },
    });
    expect(badSchema.status).toBe(400);

    const generated = await api('POST', '/api/generate-body', {
      token,
      body: {
        format: 'json',
        description: 'Пользователь с именем, email и возрастом',
      },
    });
    expect(generated.status).toBe(200);
    expect(generated.data.data.source).toBe('local');
    expect(JSON.parse(generated.data.data.body).email).toBe('user@example.com');

    const xml = await api('POST', '/api/generate-body', {
      token,
      body: {
        format: 'xml',
        schema: {
          type: 'object',
          properties: { email: { type: 'string', format: 'email' } },
        },
      },
    });
    expect(xml.data.data.body).toContain('<email>user@example.com</email>');
  });

  test('test scripts save assertions, run them, and keep the results', async () => {
    const missing = await api('POST', '/api/test-scripts', { token, body: { name: 'nope' } });
    expect(missing.status).toBe(400);

    const created = await api('POST', '/api/test-scripts', {
      token,
      body: {
        requestId,
        name: 'Status and shape',
        code: `
          pm.test('status is 200', () => {
            pm.expect(pm.response.status).to.equal(200);
          });
          pm.test('body has id', () => {
            pm.expect(pm.response.body).to.have.property('id');
          });
        `,
      },
    });
    expect(created.status).toBe(201);
    scriptId = created.data.data.id;

    const passed = await api('POST', `/api/test-scripts/${scriptId}/run`, {
      token,
      body: { status: 200, body: { id: 7 }, headers: {}, durationMs: 12 },
    });
    expect(passed.data.data.status).toBe('passed');
    expect(passed.data.data.results).toHaveLength(2);
    expect(passed.data.data.results.every((item) => item.passed)).toBe(true);

    const failed = await api('POST', `/api/test-scripts/${scriptId}/run`, {
      token,
      body: { status: 404, body: {}, headers: {}, durationMs: 4 },
    });
    expect(failed.data.data.status).toBe('failed');
    expect(failed.data.data.results.some((item) => item.passed === false)).toBe(true);

    const broken = await api('POST', '/api/test-scripts', {
      token,
      body: { requestId, name: 'Broken', code: 'function (' },
    });
    const brokenRun = await api('POST', `/api/test-scripts/${broken.data.data.id}/run`, {
      token,
      body: { status: 200, body: {}, headers: {}, durationMs: 1 },
    });
    expect(brokenRun.data.data.status).toBe('failed');
    expect(brokenRun.data.data.results[0].assertion).toBe('Script execution');

    const runs = await api('GET', `/api/test-scripts/${scriptId}/runs`, { token });
    expect(runs.data.data.length).toBeGreaterThanOrEqual(2);

    const renamed = await api('PUT', `/api/test-scripts/${scriptId}`, {
      token,
      body: { name: 'Status and shape renamed' },
    });
    expect(renamed.data.data.name).toBe('Status and shape renamed');

    const repeated = await api('POST', '/api/test-scripts', {
      token,
      body: {
        requestId,
        name: 'Repeat and save title',
        iterations: 2,
        intervalMs: 0,
        stopOnFailure: true,
        code: `
          pm.test('status is 200', () => {
            pm.expect(pm.response.status).to.equal(200);
          });
          pm.test('faster than 5s', () => {
            pm.expect(pm.response.time).to.be.below(5000);
          });
          pm.environment.set('seenTitle', pm.response.body.title);
        `,
      },
    });
    expect(repeated.status).toBe(201);
    expect(repeated.data.data.iterations).toBe(2);

    const liveRepeat = await api('POST', `/api/test-scripts/${repeated.data.data.id}/run`, {
      token,
      body: { environmentId },
    });
    expect(liveRepeat.status).toBe(200);
    expect(liveRepeat.data.data.status).toBe('passed');
    expect(liveRepeat.data.data.summary.completed).toBe(2);
    expect(liveRepeat.data.data.summary.passedIterations).toBe(2);
    expect(liveRepeat.data.data.results).toHaveLength(4);

    const envAfter = await api('GET', `/api/environments/${environmentId}`, { token });
    expect(envAfter.data.data.variables.some((item) => item.key === 'seenTitle' && item.value === 'delectus aut autem')).toBe(true);

    const stopping = await api('POST', '/api/test-scripts', {
      token,
      body: {
        requestId,
        name: 'Stop early',
        iterations: 3,
        intervalMs: 0,
        stopOnFailure: true,
        code: `
          pm.test('impossible status', () => {
            pm.expect(pm.response.status).to.equal(999);
          });
        `,
      },
    });
    const stopped = await api('POST', `/api/test-scripts/${stopping.data.data.id}/run`, {
      token,
      body: { environmentId },
    });
    expect(stopped.data.data.status).toBe('failed');
    expect(stopped.data.data.summary.completed).toBe(1);
    expect(stopped.data.data.summary.stoppedEarly).toBe(true);
    await api('DELETE', `/api/test-scripts/${repeated.data.data.id}`, { token });
    await api('DELETE', `/api/test-scripts/${stopping.data.data.id}`, { token });

    const foreign = await api('GET', `/api/test-scripts/${scriptId}`, { token: otherToken });
    expect(foreign.status).toBe(404);

    await api('DELETE', `/api/test-scripts/${broken.data.data.id}`, { token });
  });

  test('an empty collection reports empty, then a full run executes requests and scripts', async () => {
    const emptyCollection = await api('POST', '/api/collections', {
      token,
      body: { name: 'Empty' },
    });
    const emptyRun = await api('POST', `/api/collections/${emptyCollection.data.data.id}/run`, {
      token,
      body: {},
    });
    expect(emptyRun.status).toBe(200);
    expect(emptyRun.data.data.status).toBe('empty');
    expect(emptyRun.data.data.summary.totalRequests).toBe(0);

    const run = await api('POST', `/api/collections/${collectionId}/run`, {
      token,
      body: { environmentId },
    });
    expect(run.status).toBe(200);
    expect(run.data.data.summary.totalRequests).toBe(1);
    expect(run.data.data.items[0].status).toBe(200);
    expect(run.data.data.items[0].scripts[0].status).toBe('passed');
    expect(run.data.data.status).toBe('passed');

    const runs = await api('GET', `/api/collections/${collectionId}/runs`, { token });
    expect(runs.data.data[0].id).toBe(run.data.data.id);

    const one = await api('GET', `/api/collections/runs/${run.data.data.id}`, { token });
    expect(one.status).toBe(200);

    const hidden = await api('GET', `/api/collections/runs/${run.data.data.id}`, { token: otherToken });
    expect(hidden.status).toBe(404);

    await api('DELETE', `/api/collections/${emptyCollection.data.data.id}`, { token });
  });

  test('collections export and import native and Postman files', async () => {
    const exported = await api('GET', `/api/collections/${collectionId}/export`, { token });
    expect(exported.status).toBe(200);
    expect(exported.data.__apiflow_export).toBe(true);
    expect(exported.data.collection.requests[0].testScripts.length).toBeGreaterThan(0);
    expect(exported.data.collection.requests[0].body).toBeNull();

    const imported = await api('POST', '/api/collections/import', { token, body: exported.data });
    expect(imported.status).toBe(201);
    expect(imported.data.data.name).toBe('Renamed collection');

    const postman = await api('POST', '/api/collections/import', {
      token,
      body: {
        info: { name: 'Postman sample' },
        item: [
          {
            name: 'List',
            request: {
              method: 'GET',
              header: [{ key: 'Accept', value: 'application/json' }],
              url: { raw: 'https://example.com/items?limit=2', query: [{ key: 'limit', value: '2' }] },
            },
          },
        ],
      },
    });
    expect(postman.status).toBe(201);
    const postmanRequests = await api('GET', `/api/requests/collection/${postman.data.data.id}`, { token });
    expect(postmanRequests.data.data[0].method).toBe('GET');
    expect(JSON.parse(postmanRequests.data.data[0].queryParams).limit).toBe('2');

    const badImport = await api('POST', '/api/collections/import', { token, body: { nope: true } });
    expect(badImport.status).toBe(400);

    await api('DELETE', `/api/collections/${imported.data.data.id}`, { token });
    await api('DELETE', `/api/collections/${postman.data.data.id}`, { token });
  });

  test('load test rejects a request without a URL and stores a one-call report', async () => {
    const missing = await api('POST', '/api/load-tests/start', { token, body: { request: { method: 'GET' } } });
    expect(missing.status).toBe(400);

    const started = await api('POST', '/api/load-tests/start', {
      token,
      body: {
        request: {
          method: 'GET',
          url: 'https://jsonplaceholder.typicode.com/todos/1',
          headers: {},
          queryParams: {},
        },
        options: { totalRequests: 1, concurrency: 1, timeoutMs: 8000, durationMs: 0, intervalMs: 0 },
      },
    });
    expect(started.status).toBe(202);
    const jobId = started.data.data.jobId;

    let state = 'waiting';
    for (let attempt = 0; attempt < 20 && state !== 'completed' && state !== 'failed'; attempt += 1) {
      await sleep(300);
      const status = await api('GET', `/api/load-tests/${jobId}`, { token });
      expect(status.status).toBe(200);
      state = status.data.data.state;
    }
    expect(state).toBe('completed');

    const report = await api('GET', `/api/load-tests/${jobId}/report`, { token });
    expect(report.status).toBe(200);
    expect(report.data.data.summary.totalRequests).toBe(1);
    expect(report.data.data.performance.avgResponseTime).toEqual(expect.any(Number));
    expect(report.data.data.performance.requestsPerSecond).toEqual(expect.any(Number));

    const history = await api('GET', '/api/load-tests/history?limit=5', { token });
    expect(history.data.data.some((item) => item.jobId === jobId)).toBe(true);

    const unknown = await api('GET', '/api/load-tests/missing-job', { token });
    expect(unknown.status).toBe(404);

    const denied = await api('GET', `/api/load-tests/${jobId}`, { token: otherToken });
    expect(denied.status).toBe(403);
  });

  test('deleting a request removes its scripts, and deleting a collection removes its runs', async () => {
    const removedScript = await api('DELETE', `/api/test-scripts/${scriptId}`, { token });
    expect(removedScript.status).toBe(200);
    const goneScript = await api('GET', `/api/test-scripts/${scriptId}`, { token });
    expect(goneScript.status).toBe(404);

    const removedRequest = await api('DELETE', `/api/requests/${requestId}`, { token });
    expect(removedRequest.status).toBe(200);

    const removedEnv = await api('DELETE', `/api/environments/${environmentId}`, { token });
    expect(removedEnv.status).toBe(200);

    const removedCollection = await api('DELETE', `/api/collections/${collectionId}`, { token });
    expect(removedCollection.status).toBe(200);
    const runs = await api('GET', `/api/collections/${collectionId}/runs`, { token });
    expect(runs.status).toBe(404);
  });
});
