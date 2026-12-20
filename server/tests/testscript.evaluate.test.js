import { evaluateScript, iterationVerdict, normalizeSchedule } from '../src/services/testscript.evaluate.js';

describe('test script checks', () => {
  test('keeps a repeat count inside 1..30 and stops on failure by default', () => {
    expect(normalizeSchedule({})).toEqual({ iterations: 1, intervalMs: 0, stopOnFailure: true });
    expect(normalizeSchedule({ iterations: 0, intervalMs: -5, stopOnFailure: false })).toEqual({
      iterations: 1,
      intervalMs: 0,
      stopOnFailure: false,
    });
    expect(normalizeSchedule({ iterations: 100, intervalMs: 90000 }).iterations).toBe(30);
  });

  test('checks every assertion and stores a value when an environment is selected', () => {
    const variables = { todoId: '1' };
    const evaluated = evaluateScript(`
      pm.test('status', () => {
        pm.expect(pm.response.status).to.equal(200);
      });
      pm.test('fast', () => {
        pm.expect(pm.response.time).to.be.below(1000);
      });
      pm.environment.set('todoId', pm.response.body.id);
    `, {
      status: 200,
      body: { id: 7 },
      headers: {},
      durationMs: 40,
    }, { variables, environmentId: 3, iteration: 2 });

    expect(evaluated.results.map((result) => result.passed)).toEqual([true, true]);
    expect(evaluated.results[0].iteration).toBe(2);
    expect(evaluated.assignments).toEqual([{ key: 'todoId', value: '7' }]);
    expect(variables.todoId).toBe('7');
  });

  test('a short script checks status, time and a field, then stores it', () => {
    const variables = {};
    const evaluated = evaluateScript(`
      # ожидание ответа
      status = 200
      time < 1000
      body.id = 1
      body.title includes "delectus"
      body.id exists
      save body.id as todoId
    `, {
      status: 200,
      body: { id: 1, title: 'delectus aut autem' },
      headers: {},
      durationMs: 40,
    }, { variables, environmentId: 3 });

    expect(evaluated.results.every((result) => result.passed)).toBe(true);
    expect(evaluated.results.map((result) => result.assertion)).toEqual([
      'status = 200',
      'time < 1000',
      'body.id = 1',
      'body.title includes "delectus"',
      'body.id exists',
      'save body.id as todoId',
    ]);
    expect(evaluated.assignments).toEqual([{ key: 'todoId', value: '1' }]);
  });

  test('a short script reports the failing line and an unknown line', () => {
    const evaluated = evaluateScript(`
      status = 201
      this is not a check
    `, { status: 200, body: {}, headers: {}, durationMs: 5 });

    expect(evaluated.results[0].passed).toBe(false);
    expect(evaluated.results[0].assertion).toBe('status = 201');
    expect(evaluated.results[1].assertion).toBe('Line 3');
    expect(evaluated.results[1].passed).toBe(false);
  });

  test('a quoted function or arrow stays a short check, and inherited fields are missing', () => {
    const variables = {};
    const evaluated = evaluateScript(`
      status = 200 # comment after the check
      body.title includes "function"
      body.note includes "a => b"
      body.toString exists
      save body.user as user
    `, {
      status: 200,
      body: { title: 'function name', note: 'a => b', user: { id: 4 } },
      headers: {},
      durationMs: 10,
    }, { variables, environmentId: 1 });

    expect(evaluated.results.map((result) => [result.assertion, result.passed])).toEqual([
      ['status = 200', true],
      ['body.title includes "function"', true],
      ['body.note includes "a => b"', true],
      ['body.toString exists', false],
      ['save body.user as user', true],
    ]);
    expect(evaluated.assignments).toEqual([{ key: 'user', value: '{"id":4}' }]);
    expect(evaluated.results[3].message).toMatch(/toString/);
  });

  test('a script with no checks is not a failed iteration', () => {
    const evaluated = evaluateScript('# only a comment\n\n', {
      status: 200,
      body: {},
      headers: {},
      durationMs: 1,
    });
    expect(iterationVerdict(evaluated.results)).toEqual({ failed: false, passed: false });
    expect(iterationVerdict([{ passed: false }])).toEqual({ failed: true, passed: false });
    expect(iterationVerdict([{ passed: true }])).toEqual({ failed: false, passed: true });
  });

  test('an object saved from JavaScript is stored as JSON', () => {
    const evaluated = evaluateScript(`
      pm.environment.set('user', pm.response.body.user);
    `, {
      status: 200,
      body: { user: { id: 4 } },
      headers: {},
      durationMs: 1,
    }, { variables: {}, environmentId: 2 });
    expect(evaluated.assignments).toEqual([{ key: 'user', value: '{"id":4}' }]);
  });

  test('a missing environment fails the check that tries to save a variable', () => {
    const evaluated = evaluateScript(`
      pm.test('save id', () => {
        pm.environment.set('todoId', 1);
      });
    `, { status: 200, body: {}, headers: {}, durationMs: 1 });

    expect(evaluated.results[0].passed).toBe(false);
    expect(evaluated.results[0].message).toMatch(/environment/i);
    expect(evaluated.assignments).toEqual([]);
  });
});
