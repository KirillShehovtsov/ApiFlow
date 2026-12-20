import { jest } from '@jest/globals';
import { generateBody } from '../src/services/bodygen.service.js';

describe('generateBody', () => {
  const originalKey = process.env.AI_API_KEY;
  const originalFetch = global.fetch;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = originalKey;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('builds JSON from a description without a model key', async () => {
    delete process.env.AI_API_KEY;
    const result = await generateBody({
      format: 'json',
      description: 'Пользователь с именем, email и возрастом',
    });

    expect(result.source).toBe('local');
    const body = JSON.parse(result.body);
    expect(body).toMatchObject({
      email: 'user@example.com',
      name: 'Иван Иванов',
      age: 25,
    });
  });

  test('builds XML that follows a JSON Schema', async () => {
    delete process.env.AI_API_KEY;
    const result = await generateBody({
      format: 'xml',
      schema: {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email' },
          active: { type: 'boolean' },
        },
      },
    });

    expect(result.format).toBe('xml');
    expect(result.body).toContain('<email>user@example.com</email>');
    expect(result.body).toContain('<active>true</active>');
  });

  test('rejects an empty request', async () => {
    delete process.env.AI_API_KEY;
    await expect(generateBody({ format: 'json' })).rejects.toMatchObject({ status: 400 });
  });

  test('asks the model when AI_API_KEY is set', async () => {
    process.env.AI_API_KEY = 'test-key';
    process.env.AI_BASE_URL = 'https://llm.example/v1';
    process.env.AI_MODEL = 'test-model';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '```json\n{"title":"from-model"}\n```' } }] }),
    });

    const result = await generateBody({ format: 'json', description: 'заголовок' });

    expect(result.source).toBe('model');
    expect(JSON.parse(result.body)).toEqual({ title: 'from-model' });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://llm.example/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  test('falls back to the local body when the model fails', async () => {
    process.env.AI_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });

    const result = await generateBody({
      format: 'json',
      description: 'товар с ценой',
    });

    expect(result.source).toBe('local');
    expect(result.warning).toMatch(/500/);
    expect(JSON.parse(result.body).price).toBe(199.9);
  });
});
