import { isJavaScriptScript, runShortScript } from './testscript.short.js';

const clampInt = (value, min, max, fallback) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
};

export const normalizeSchedule = ({ iterations, intervalMs, stopOnFailure } = {}) => ({
  iterations: clampInt(iterations, 1, 30, 1),
  intervalMs: clampInt(intervalMs, 0, 60000, 0),
  stopOnFailure: stopOnFailure === undefined ? true : Boolean(stopOnFailure),
});

const buildExpect = (actual) => ({
  to: {
    equal: (expected) => {
      if (actual !== expected) {
        throw new Error(`Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`);
      }
    },
    be: {
      below: (limit) => {
        if (!(actual < limit)) throw new Error(`Expected ${actual} to be below ${limit}`);
      },
      above: (limit) => {
        if (!(actual > limit)) throw new Error(`Expected ${actual} to be above ${limit}`);
      },
      a: (type) => {
        if (typeof actual !== type) throw new Error(`Expected ${typeof actual} to be ${type}`);
      },
    },
    include: (value) => {
      const text = typeof actual === 'string' ? actual : JSON.stringify(actual);
      if (!text.includes(value)) throw new Error(`Expected response to include "${value}"`);
    },
    have: {
      property: (key) => {
        if (typeof actual !== 'object' || actual === null || !(key in actual)) {
          throw new Error(`Expected object to have property "${key}"`);
        }
      },
      status: (code) => {
        if (actual !== code) throw new Error(`Expected status ${actual} to equal ${code}`);
      },
    },
  },
  not: {
    to: {
      equal: (expected) => {
        if (actual === expected) {
          throw new Error(`Expected ${JSON.stringify(actual)} not to equal ${JSON.stringify(expected)}`);
        }
      },
    },
  },
});

/**
 * Выполняет код скрипта против одного ответа.
 * pm.environment.set пишет в variables и в assignments, если выбрано окружение.
 */
export const evaluateScript = (code, responseData, {
  variables = {},
  environmentId,
  iteration = 1,
  onResult,
} = {}) => {
  const results = [];
  const assignments = [];
  const { status, body, headers, durationMs } = responseData || {};

  const push = (row) => {
    const result = { ...row, iteration };
    results.push(result);
    onResult?.(result);
  };

  const pm = {
    response: {
      status,
      body,
      headers,
      time: durationMs,
      json: () => (typeof body === 'string' ? JSON.parse(body) : body),
    },
    environment: {
      get: (key) => variables[String(key)],
      set: (key, value) => {
        const name = String(key || '').trim();
        if (!name) throw new Error('Variable name is empty');
        if (!environmentId) throw new Error('Select an environment to store a variable');
        const stored = value == null
          ? ''
          : typeof value === 'object'
            ? JSON.stringify(value)
            : String(value);
        variables[name] = stored;
        const existing = assignments.find((item) => item.key === name);
        if (existing) existing.value = stored;
        else assignments.push({ key: name, value: stored });
      },
    },
    test: (name, fn) => {
      try {
        fn();
        push({ assertion: name, passed: true, message: null });
      } catch (error) {
        push({ assertion: name, passed: false, message: error.message });
      }
    },
    expect: buildExpect,
  };

  try {
    if (isJavaScriptScript(code)) {
      // eslint-disable-next-line no-new-func
      const fn = new Function('pm', code);
      fn(pm);
    } else {
      runShortScript(code, pm);
    }
  } catch (error) {
    push({ assertion: 'Script execution', passed: false, message: error.message });
  }

  return { results, assignments };
};

export const iterationVerdict = (results) => {
  const failed = results.some((result) => !result.passed);
  return {
    failed,
    passed: results.length > 0 && !failed,
  };
};

export const statusFromResults = (results) => {
  if (!results.length) return 'empty';
  return results.every((result) => result.passed) ? 'passed' : 'failed';
};
