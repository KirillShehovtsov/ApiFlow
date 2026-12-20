import { jest } from '@jest/globals';
import { generateScript } from '../src/services/scriptgen.service.js';

describe('generateScript', () => {
  const originalKey = process.env.AI_API_KEY;
  const originalFetch = global.fetch;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = originalKey;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('turns a Russian description into short checks without a model key', async () => {
    delete process.env.AI_API_KEY;
    const result = await generateScript({
      description: 'статус 200 и время меньше 1 секунды, id существует, title содержит "хлеб и масло", сохрани id как todoId',
    });

    expect(result.source).toBe('local');
    expect(result.code).toBe([
      'status = 200',
      'time < 1000',
      'body.id exists',
      'body.title includes "хлеб и масло"',
      'save body.id as todoId',
      '',
    ].join('\n'));
  });

  test('keeps a line that is already short syntax and skips an unknown clause', async () => {
    delete process.env.AI_API_KEY;
    const result = await generateScript({
      description: 'status != 404\nпожалуйста',
    });

    expect(result.code).toBe('status != 404\n');
    expect(result.warning).toBe('Пропущено: пожалуйста');
  });

  test('reads English checks, seconds and a nested field', async () => {
    delete process.env.AI_API_KEY;
    const result = await generateScript({
      description: 'status code is not 500, response time under 1 second, body.items.0.id exists, title equals draft',
    });

    expect(result.code).toBe([
      'status != 500',
      'time < 1000',
      'body.items.0.id exists',
      'body.title = "draft"',
      '',
    ].join('\n'));
  });

  test('rejects a description that has no checks', async () => {
    delete process.env.AI_API_KEY;
    await expect(generateScript({ description: '   ' })).rejects.toMatchObject({ status: 400 });
    await expect(generateScript({ description: 'просто текст' })).rejects.toMatchObject({ status: 400 });
  });

  test('asks the model when AI_API_KEY is set', async () => {
    process.env.AI_API_KEY = 'test-key';
    process.env.AI_BASE_URL = 'https://llm.example/v1';
    process.env.AI_MODEL = 'test-model';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '```\nstatus = 201\nbody.id exists\n```' } }],
      }),
    });

    const result = await generateScript({
      description: 'создан и есть id',
      method: 'POST',
      url: 'https://example.com/todos',
    });

    expect(result).toEqual({ source: 'model', code: 'status = 201\nbody.id exists\n' });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://llm.example/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
    const request = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(request.model).toBe('test-model');
    expect(request.messages[1].content).toContain('создан и есть id');
    expect(request.messages[1].content).toContain('POST');
  });

  test('accepts a JavaScript script from the model', async () => {
    process.env.AI_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: 'pm.test("status", () => {\n  pm.expect(pm.response.status).to.equal(200);\n});',
          },
        }],
      }),
    });

    const result = await generateScript({ description: 'на javascript проверь статус 200' });
    expect(result.source).toBe('model');
    expect(result.code).toContain('pm.test');
  });

  test('falls back to the local script when the model fails', async () => {
    process.env.AI_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });

    const result = await generateScript({ description: 'статус 200' });
    expect(result.source).toBe('local');
    expect(result.fallback).toBe(true);
    expect(result.code).toBe('status = 200\n');
    expect(result.warning).toMatch(/500/);
  });
});
