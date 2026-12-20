const isObject = (value) => value !== null && typeof value === 'object';

const same = (left, right) => {
  if (Object.is(left, right)) return true;
  if (typeof left === 'number' && typeof right === 'number' && Number.isNaN(left) && Number.isNaN(right)) {
    return true;
  }
  return false;
};

const pushChange = (changes, change) => {
  changes.push(change);
};

const diffValue = (left, right, path, changes, leftMissing = false, rightMissing = false) => {
  if (!leftMissing && !rightMissing && same(left, right)) return;

  const leftObject = !leftMissing && isObject(left);
  const rightObject = !rightMissing && isObject(right);
  const bothArrays = Array.isArray(left) && Array.isArray(right);
  const bothPlain = leftObject && rightObject && !Array.isArray(left) && !Array.isArray(right);

  if (!bothArrays && !bothPlain) {
    let kind = 'changed';
    if (leftMissing) kind = 'added';
    else if (rightMissing) kind = 'removed';
    pushChange(changes, { path, kind, left: leftMissing ? null : left ?? null, right: rightMissing ? null : right ?? null });
    return;
  }

  if (bothArrays) {
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
      diffValue(
        left[index],
        right[index],
        `${path}[${index}]`,
        changes,
        index >= left.length,
        index >= right.length,
      );
    }
    return;
  }

  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    diffValue(
      left[key],
      right[key],
      `${path}.${key}`,
      changes,
      !Object.prototype.hasOwnProperty.call(left, key),
      !Object.prototype.hasOwnProperty.call(right, key),
    );
  }
};

const headerMap = (headers) => {
  const map = {};
  Object.entries(headers || {}).forEach(([key, value]) => {
    map[String(key).toLowerCase()] = value;
  });
  return map;
};

/**
 * Сравнивает два ответа сервера: статус, время, заголовки и тело.
 * left — предыдущий ответ, right — следующий.
 */
export const diffResponses = (left = {}, right = {}) => {
  const changes = [];

  if (left.status !== right.status) {
    changes.push({ path: 'status', kind: 'changed', left: left.status ?? null, right: right.status ?? null });
  }

  const leftTime = left.durationMs ?? null;
  const rightTime = right.durationMs ?? null;
  if (leftTime !== rightTime) {
    changes.push({ path: 'durationMs', kind: 'changed', left: leftTime, right: rightTime });
  }

  const leftHeaders = headerMap(left.headers);
  const rightHeaders = headerMap(right.headers);
  const headerKeys = new Set([...Object.keys(leftHeaders), ...Object.keys(rightHeaders)]);
  for (const key of headerKeys) {
    diffValue(
      leftHeaders[key],
      rightHeaders[key],
      `headers.${key}`,
      changes,
      !Object.prototype.hasOwnProperty.call(leftHeaders, key),
      !Object.prototype.hasOwnProperty.call(rightHeaders, key),
    );
  }

  diffValue(left.body, right.body, 'body', changes);

  const durationDeltaMs = (Number(rightTime) || 0) - (Number(leftTime) || 0);

  return {
    identical: changes.length === 0,
    statusChanged: left.status !== right.status,
    durationDeltaMs,
    changes,
  };
};
