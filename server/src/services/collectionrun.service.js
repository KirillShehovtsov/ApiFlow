import prisma from '../config/db.js';
import { executeRequest } from './proxy.service.js';
import { run as runTestScript, runScheduled } from './testscript.service.js';
import { decodeStoredBody } from '../utils/storedBody.js';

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

const previewBody = (body) => {
  if (body == null) return null;
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  if (text.length <= 4000) return body;
  return `${text.slice(0, 4000)}…`;
};

const toDto = (row) => {
  const report = JSON.parse(row.reportData);
  return {
    id: row.id,
    collectionId: row.collectionId,
    status: row.status,
    createdAt: row.createdAt,
    collectionName: report.collectionName,
    summary: report.summary,
    items: report.items,
  };
};

export const runCollection = async (collectionId, userId, { environmentId } = {}) => {
  const collection = await prisma.collection.findFirst({
    where: { id: collectionId, userId },
    include: {
      requests: {
        orderBy: { createdAt: 'asc' },
        include: { testScripts: { orderBy: { createdAt: 'asc' } } },
      },
    },
  });

  if (!collection) {
    const error = new Error('Collection not found');
    error.status = 404;
    throw error;
  }

  const items = [];
  for (const request of collection.requests) {
    const sendsItself = request.testScripts.length > 0
      && request.testScripts.every((script) => (script.iterations || 1) > 1);
    let response = {
      status: null,
      body: null,
      headers: {},
      durationMs: 0,
    };
    if (!sendsItself) {
      try {
        response = await executeRequest(userId, {
          method: request.method,
          url: request.url,
          headers: parseObject(request.headers),
          queryParams: parseObject(request.queryParams),
          body: decodeStoredBody(request.body) || undefined,
          environmentId: environmentId || undefined,
        });
      } catch (error) {
        response = {
          status: null,
          body: { error: error.message },
          headers: {},
          durationMs: 0,
        };
      }
    }

    const scripts = [];
    for (const script of request.testScripts) {
      try {
        const repeated = (script.iterations || 1) > 1;
        const result = repeated
          ? await runScheduled(script.id, userId, { environmentId })
          : await runTestScript(script.id, userId, {
            status: response.status,
            body: response.body,
            headers: response.headers || {},
            durationMs: response.durationMs || 0,
          }, { environmentId });
        if (repeated && result.lastResponse) {
          response = result.lastResponse;
        }
        scripts.push({
          id: script.id,
          name: script.name,
          status: result.status,
          results: result.results,
          summary: result.summary,
        });
      } catch (error) {
        scripts.push({
          id: script.id,
          name: script.name,
          status: 'failed',
          results: [{ assertion: 'Script execution', passed: false, message: error.message, iteration: 1 }],
          summary: null,
        });
      }
    }

    items.push({
      requestId: request.id,
      name: request.name,
      method: request.method,
      url: request.url,
      status: response.status,
      durationMs: response.durationMs || 0,
      bodyPreview: previewBody(response.body),
      scripts,
    });
  }

  const summary = items.reduce((acc, item) => {
    acc.totalRequests += 1;
    acc.totalDurationMs += item.durationMs || 0;
    if (item.status == null) acc.transportErrors += 1;
    else if (item.status >= 400) acc.httpErrors += 1;
    item.scripts.forEach((script) => {
      acc.totalScripts += 1;
      if (script.status === 'passed') acc.passedScripts += 1;
      else if (script.status === 'failed') acc.failedScripts += 1;
      script.results.forEach((result) => {
        acc.totalAssertions += 1;
        if (result.passed) acc.passedAssertions += 1;
        else acc.failedAssertions += 1;
      });
    });
    return acc;
  }, {
    totalRequests: 0,
    transportErrors: 0,
    httpErrors: 0,
    totalScripts: 0,
    passedScripts: 0,
    failedScripts: 0,
    totalAssertions: 0,
    passedAssertions: 0,
    failedAssertions: 0,
    totalDurationMs: 0,
  });

  let status = 'passed';
  if (!items.length) status = 'empty';
  else if (summary.transportErrors > 0 || summary.failedScripts > 0) status = 'failed';
  else if (summary.passedScripts === 0 && summary.httpErrors > 0) status = 'failed';

  const report = {
    collectionName: collection.name,
    summary,
    items,
  };

  const saved = await prisma.collectionRun.create({
    data: {
      collectionId: collection.id,
      status,
      reportData: JSON.stringify(report),
    },
  });

  return toDto(saved);
};

export const getCollectionRuns = async (collectionId, userId) => {
  const collection = await prisma.collection.findFirst({
    where: { id: collectionId, userId },
  });
  if (!collection) {
    const error = new Error('Collection not found');
    error.status = 404;
    throw error;
  }

  const rows = await prisma.collectionRun.findMany({
    where: { collectionId, collection: { userId } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return rows.map(toDto);
};

export const getCollectionRun = async (runId, userId) => {
  const row = await prisma.collectionRun.findFirst({
    where: { id: runId, collection: { userId } },
  });
  if (!row) {
    const error = new Error('Collection run not found');
    error.status = 404;
    throw error;
  }
  return toDto(row);
};
