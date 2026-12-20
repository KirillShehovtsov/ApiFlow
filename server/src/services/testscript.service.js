import prisma from '../config/db.js';
import { publishTestScriptUpdate } from './testscript.hub.js';
import { executeRequest } from './proxy.service.js';
import { getVariablesMap, mergeVariables } from './environment.service.js';
import { decodeStoredBody } from '../utils/storedBody.js';
import { evaluateScript, iterationVerdict, normalizeSchedule, statusFromResults } from './testscript.evaluate.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const parseObject = (value) => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const presentRun = (row) => {
  if (!row) return row;
  const { summaryData, ...rest } = row;
  let summary = null;
  if (summaryData) {
    try {
      summary = JSON.parse(summaryData);
    } catch {
      summary = null;
    }
  }
  return { ...rest, summary };
};

// ─── CRUD ────────────────────────────────────────────────────────────────────

// Получить все тест-скрипты запроса
export const getByRequest = async (requestId, userId) => {
  // Проверяем что запрос принадлежит пользователю
  const request = await prisma.request.findFirst({
    where: { id: requestId, collection: { userId } },
  });
  if (!request) {
    const err = new Error('Request not found'); err.status = 404; throw err;
  }
  return prisma.testScript.findMany({ where: { requestId }, orderBy: { createdAt: 'asc' } });
};

// Получить один скрипт
export const getById = async (id, userId) => {
  const script = await prisma.testScript.findFirst({
    where: { id, request: { collection: { userId } } },
    include: { runs: { orderBy: { createdAt: 'desc' }, take: 10, include: { results: true } } },
  });
  if (!script) {
    const err = new Error('Test script not found'); err.status = 404; throw err;
  }
  return { ...script, runs: (script.runs || []).map(presentRun) };
};

const storedDescription = (description) => {
  const text = String(description || '').trim().slice(0, 4000);
  return text || null;
};

// Создать скрипт
export const create = async (userId, { requestId, name, code, description, iterations, intervalMs, stopOnFailure }) => {
  const request = await prisma.request.findFirst({
    where: { id: requestId, collection: { userId } },
  });
  if (!request) {
    const err = new Error('Request not found'); err.status = 404; throw err;
  }
  const schedule = normalizeSchedule({ iterations, intervalMs, stopOnFailure });
  return prisma.testScript.create({
    data: { name, code, description: storedDescription(description), requestId, ...schedule },
  });
};

// Обновить скрипт
export const update = async (id, userId, { name, code, description, iterations, intervalMs, stopOnFailure }) => {
  const script = await prisma.testScript.findFirst({
    where: { id, request: { collection: { userId } } },
  });
  if (!script) {
    const err = new Error('Test script not found'); err.status = 404; throw err;
  }
  const schedule = normalizeSchedule({
    iterations: iterations === undefined ? script.iterations : iterations,
    intervalMs: intervalMs === undefined ? script.intervalMs : intervalMs,
    stopOnFailure: stopOnFailure === undefined ? script.stopOnFailure : stopOnFailure,
  });
  return prisma.testScript.update({
    where: { id },
    data: {
      ...(name && { name }),
      ...(code !== undefined && { code }),
      ...(description !== undefined && { description: storedDescription(description) }),
      ...schedule,
    },
  });
};

// Удалить скрипт
export const remove = async (id, userId) => {
  const script = await prisma.testScript.findFirst({
    where: { id, request: { collection: { userId } } },
  });
  if (!script) {
    const err = new Error('Test script not found'); err.status = 404; throw err;
  }
  return prisma.testScript.delete({ where: { id } });
};

// ─── Выполнение ──────────────────────────────────────────────────────────────

const findOwnedScript = async (id, userId, includeRequest = false) => {
  const script = await prisma.testScript.findFirst({
    where: { id, request: { collection: { userId } } },
    include: includeRequest ? { request: true } : undefined,
  });
  if (!script) {
    const err = new Error('Test script not found');
    err.status = 404;
    throw err;
  }
  return script;
};

const persistRun = async (testRunId, status, results, summary) => {
  if (results.length) {
    await prisma.testResult.createMany({
      data: results.map((result) => ({
        runId: testRunId,
        iteration: result.iteration || 1,
        assertion: result.assertion,
        passed: result.passed,
        message: result.message || null,
      })),
    });
  }
  await prisma.testRun.update({
    where: { id: testRunId },
    data: { status, summaryData: summary ? JSON.stringify(summary) : null },
  });
};

const timingSummary = (durations) => {
  if (!durations.length) return { minMs: 0, avgMs: 0, maxMs: 0 };
  const sum = durations.reduce((total, value) => total + value, 0);
  return {
    minMs: Math.min(...durations),
    avgMs: Math.round(sum / durations.length),
    maxMs: Math.max(...durations),
  };
};

/**
 * Проверяет уже полученный ответ. Так работают старые вызовы и прогон коллекции
 * с одной отправкой.
 */
export const run = async (id, userId, responseData, { environmentId, iteration = 1 } = {}) => {
  const script = await findOwnedScript(id, userId);
  const variables = environmentId ? await getVariablesMap(Number(environmentId), userId) : {};
  const testRun = await prisma.testRun.create({
    data: { testScriptId: id, status: 'running' },
  });
  publishTestScriptUpdate(userId, id, {
    event: 'started',
    runId: testRun.id,
    status: 'running',
  });

  const liveResults = [];
  const evaluated = evaluateScript(script.code, responseData, {
    variables,
    environmentId,
    iteration,
    onResult: (result) => {
      liveResults.push(result);
      publishTestScriptUpdate(userId, id, {
        event: 'progress',
        runId: testRun.id,
        status: 'running',
        result,
        results: liveResults,
      });
    },
  });

  const savedVariables = [];
  if (environmentId && evaluated.assignments.length) {
    await mergeVariables(Number(environmentId), userId, evaluated.assignments);
    savedVariables.push(...evaluated.assignments.map((item) => item.key));
  }

  const status = statusFromResults(evaluated.results);
  const summary = {
    iterations: 1,
    completed: 1,
    passedIterations: status === 'passed' ? 1 : 0,
    failedIteration: status === 'failed' ? 1 : null,
    stoppedEarly: false,
    ...timingSummary([responseData?.durationMs || 0]),
    savedVariables,
  };
  await persistRun(testRun.id, status, evaluated.results, summary);
  publishTestScriptUpdate(userId, id, {
    event: 'completed',
    runId: testRun.id,
    status,
    results: evaluated.results,
    summary,
  });
  return { runId: testRun.id, status, results: evaluated.results, summary };
};

/**
 * Отправляет запрос скрипта столько раз, сколько задано в нём самом.
 * Каждая отправка проверяется тем же кодом. Пауза — между отправками.
 * Первая ошибка останавливает остальные отправки, если это включено.
 */
export const runScheduled = async (id, userId, { environmentId } = {}) => {
  const script = await findOwnedScript(id, userId, true);
  const schedule = normalizeSchedule(script);
  const variables = environmentId ? await getVariablesMap(Number(environmentId), userId) : {};
  const testRun = await prisma.testRun.create({
    data: { testScriptId: id, status: 'running' },
  });
  publishTestScriptUpdate(userId, id, {
    event: 'started',
    runId: testRun.id,
    status: 'running',
    summary: { iterations: schedule.iterations, completed: 0 },
  });

  const results = [];
  const durations = [];
  const savedVariables = new Set();
  let completed = 0;
  let passedIterations = 0;
  let failedIteration = null;
  let stoppedEarly = false;
  let lastResponse = null;

  let attempt = 0;
  try {
    for (let iteration = 1; iteration <= schedule.iterations; iteration += 1) {
      attempt = iteration;
      lastResponse = await executeRequest(userId, {
        method: script.request.method,
        url: script.request.url,
        headers: parseObject(script.request.headers),
        queryParams: parseObject(script.request.queryParams),
        body: decodeStoredBody(script.request.body) || undefined,
        environmentId: environmentId || undefined,
      });
      durations.push(lastResponse.durationMs || 0);

      const evaluated = evaluateScript(script.code, {
        status: lastResponse.status,
        body: lastResponse.body,
        headers: lastResponse.headers || {},
        durationMs: lastResponse.durationMs || 0,
      }, {
        variables,
        environmentId,
        iteration,
      });
      results.push(...evaluated.results);
      if (environmentId && evaluated.assignments.length) {
        await mergeVariables(Number(environmentId), userId, evaluated.assignments);
        evaluated.assignments.forEach((item) => savedVariables.add(item.key));
      }

      completed += 1;
      const verdict = iterationVerdict(evaluated.results);
      if (verdict.passed) passedIterations += 1;
      if (verdict.failed && failedIteration == null) failedIteration = iteration;

      publishTestScriptUpdate(userId, id, {
        event: 'progress',
        runId: testRun.id,
        status: 'running',
        results,
        summary: { iterations: schedule.iterations, completed, passedIterations },
      });

      if (verdict.failed && schedule.stopOnFailure) {
        stoppedEarly = iteration < schedule.iterations;
        break;
      }
      if (iteration < schedule.iterations && schedule.intervalMs > 0) {
        await sleep(schedule.intervalMs);
      }
    }
  } catch (error) {
    const iteration = attempt || 1;
    results.push({
      assertion: 'Script execution',
      passed: false,
      message: error.message,
      iteration,
    });
    if (failedIteration == null) failedIteration = iteration;
    if (completed < iteration) completed = iteration;
    stoppedEarly = iteration < schedule.iterations;
  }

  const status = !results.length
    ? 'empty'
    : results.every((result) => result.passed) && !stoppedEarly
      ? 'passed'
      : 'failed';
  const summary = {
    iterations: schedule.iterations,
    completed,
    passedIterations,
    failedIteration,
    stoppedEarly,
    ...timingSummary(durations),
    savedVariables: [...savedVariables],
  };
  await persistRun(testRun.id, status, results, summary);
  publishTestScriptUpdate(userId, id, {
    event: 'completed',
    runId: testRun.id,
    status,
    results,
    summary,
  });
  return {
    runId: testRun.id,
    status,
    results,
    summary,
    lastResponse,
  };
};

export const getRuns = async (id, userId) => {
  await findOwnedScript(id, userId);
  const rows = await prisma.testRun.findMany({
    where: { testScriptId: id },
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: { results: true },
  });
  return rows.map(presentRun);
};
