const LINE_HINT = 'status = 200, time < 1000, body.id = 1, body.title includes "text", body.id exists, save body.id as name';

const stripQuotedAndComments = (code) => String(code || '')
  .split(/\r?\n/)
  .map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) return '';
    return line
      .replace(/"(?:\\.|[^"\\])*"/g, '""')
      .replace(/'(?:\\.|[^'\\])*'/g, "''")
      .replace(/\/\/.*$/, '')
      .replace(/#.*$/, '');
  })
  .join('\n');

// Слово function или pm. внутри кавычек или комментария не переключает строку в JavaScript.
export const isJavaScriptScript = (code) => {
  const plain = stripQuotedAndComments(code);
  return /\bpm\s*\./.test(plain) || /=>/.test(plain) || /\bfunction\b/.test(plain);
};

const stripTrailingComment = (line) => {
  let quote = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote) {
      if (char === '\\') {
        index += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '#') return line.slice(0, index);
    if (char === '/' && line[index + 1] === '/') return line.slice(0, index);
  }
  return line;
};

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const readPath = (root, segments) => {
  let current = root;
  for (const segment of segments) {
    if (current == null || typeof current !== 'object' || !hasOwn(current, segment)) {
      return { ok: false, value: undefined };
    }
    current = current[segment];
  }
  return { ok: true, value: current };
};

const parsePath = (token) => {
  const parts = String(token).split('.').filter(Boolean);
  if (!parts.length) return null;
  if (parts[0] === 'body') return { root: 'body', segments: parts.slice(1) };
  if (parts.length === 1 && (parts[0] === 'status' || parts[0] === 'time')) {
    return { root: parts[0], segments: [] };
  }
  return null;
};

const parseValue = (raw) => {
  const text = raw.trim();
  if (text === 'true') return { ok: true, value: true };
  if (text === 'false') return { ok: true, value: false };
  if (text === 'null') return { ok: true, value: null };
  if (/^-?\d+(\.\d+)?$/.test(text)) return { ok: true, value: Number(text) };
  const quoted = text.match(/^"(.*)"$/) || text.match(/^'(.*)'$/);
  if (quoted) {
    return {
      ok: true,
      value: quoted[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\'/g, "'"),
    };
  }
  return { ok: false };
};

const valueAt = (response, path) => {
  if (path.root === 'status') return { ok: true, value: response.status };
  if (path.root === 'time') return { ok: true, value: response.time };
  return readPath(response.body, path.segments);
};

const parseLine = (text) => {
  let match = text.match(/^status\s*(=|==|!=)\s*(.+)$/i);
  if (match) {
    const value = parseValue(match[2]);
    if (!value.ok || typeof value.value !== 'number') return { error: 'status expects a number' };
    return { kind: 'status', op: match[1] === '!=' ? '!=' : '=', value: value.value, source: text };
  }

  match = text.match(/^time\s*(<=|>=|<|>)\s*(.+)$/i);
  if (match) {
    const value = parseValue(match[2]);
    if (!value.ok || typeof value.value !== 'number') return { error: 'time expects a number' };
    return { kind: 'time', op: match[1], value: value.value, source: text };
  }

  match = text.match(/^save\s+(\S+)\s+as\s+([A-Za-z_][\w]*)$/i);
  if (match) {
    const path = parsePath(match[1]);
    if (!path) return { error: 'save expects status, time or body.field' };
    return { kind: 'save', path, name: match[2], source: text };
  }

  match = text.match(/^(\S+)\s+exists$/i);
  if (match) {
    const path = parsePath(match[1]);
    if (!path || path.root !== 'body') return { error: 'exists expects a body field, for example body.id exists' };
    return { kind: 'exists', path, source: text };
  }

  match = text.match(/^(\S+)\s+includes\s+(.+)$/i);
  if (match) {
    const path = parsePath(match[1]);
    const value = parseValue(match[2]);
    if (!path || path.root !== 'body' || !value.ok) {
      return { error: 'includes expects a body field and a quoted text, for example body.title includes "task"' };
    }
    return { kind: 'includes', path, value: value.value, source: text };
  }

  match = text.match(/^(\S+)\s*(=|==|!=)\s*(.+)$/);
  if (match) {
    const path = parsePath(match[1]);
    const value = parseValue(match[3]);
    if (!path || path.root !== 'body' || !value.ok) {
      return { error: `unknown check. Use ${LINE_HINT}` };
    }
    return { kind: 'equal', path, op: match[2] === '!=' ? '!=' : '=', value: value.value, source: text };
  }

  return { error: `unknown check. Use ${LINE_HINT}` };
};

export const lintShortScript = (code) => {
  const errors = [];
  let checks = 0;
  String(code || '').split(/\r?\n/).forEach((raw, index) => {
    const text = stripTrailingComment(raw).trim();
    if (!text || text.startsWith('#') || text.startsWith('//')) return;
    const check = parseLine(text);
    if (check.error) errors.push(`Line ${index + 1}: ${check.error}`);
    else checks += 1;
  });
  return { errors, checks };
};

export const runShortScript = (code, pm) => {
  const lines = String(code || '').split(/\r?\n/);
  lines.forEach((raw, index) => {
    const text = stripTrailingComment(raw).trim();
    if (!text || text.startsWith('#') || text.startsWith('//')) return;
    const check = parseLine(text);
    const lineNo = index + 1;
    if (check.error) {
      pm.test(`Line ${lineNo}`, () => {
        throw new Error(check.error);
      });
      return;
    }

    pm.test(check.source, () => {
      if (check.kind === 'status') {
        const actual = pm.response.status;
        if (check.op === '!=' ? actual === check.value : actual !== check.value) {
          throw new Error(check.op === '!='
            ? `Status is ${actual}, expected it not to be ${check.value}`
            : `Status is ${actual}, expected ${check.value}`);
        }
        return;
      }
      if (check.kind === 'time') {
        const actual = pm.response.time;
        const ok = check.op === '<' ? actual < check.value
          : check.op === '>' ? actual > check.value
            : check.op === '<=' ? actual <= check.value
              : actual >= check.value;
        if (!ok) throw new Error(`Time is ${actual} ms, expected ${check.op} ${check.value}`);
        return;
      }

      const found = valueAt(pm.response, check.path);
      if (check.kind === 'exists') {
        if (!found.ok) throw new Error(`Expected ${text.replace(/\s+exists$/, '')} to exist`);
        return;
      }
      if (!found.ok) throw new Error(`Field ${check.path.root}${check.path.segments.map((part) => `.${part}`).join('')} is missing`);
      if (check.kind === 'save') {
        pm.environment.set(check.name, found.value);
        return;
      }
      if (check.kind === 'includes') {
        const haystack = typeof found.value === 'string' ? found.value : JSON.stringify(found.value);
        if (!haystack.includes(String(check.value))) {
          throw new Error(`Expected ${JSON.stringify(found.value)} to include ${JSON.stringify(check.value)}`);
        }
        return;
      }
      const same = found.value === check.value;
      if (check.op === '!=' ? same : !same) {
        throw new Error(check.op === '!='
          ? `Value is ${JSON.stringify(found.value)}, expected it not to be ${JSON.stringify(check.value)}`
          : `Value is ${JSON.stringify(found.value)}, expected ${JSON.stringify(check.value)}`);
      }
    });
  });
};
