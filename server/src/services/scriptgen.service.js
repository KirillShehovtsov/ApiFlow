import { isJavaScriptScript, lintShortScript } from './testscript.short.js';

const fail = (message, status = 400) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};

const BODY_PATH = /^body\.[A-Za-z_][\w]*(?:\.(?:[A-Za-z_][\w]*|\d+))*$/;

const TIME_OP = [
  [/^(?:не\s+больше|не\s+более|at\s+most|<=)/i, '<='],
  [/^(?:не\s+меньше|не\s+менее|at\s+least|>=)/i, '>='],
  [/^(?:меньше|менее|короче|быстрее|до|under|below|less\s+than|<)/i, '<'],
  [/^(?:больше|более|дольше|медленнее|above|greater|more\s+than|over|>)/i, '>'],
];

const quoteValue = (raw) => {
  const text = String(raw || '').trim().replace(/[.,;]+$/u, '').trim();
  if (!text) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  if (/^(?:true|false|null)$/i.test(text)) return text.toLowerCase();
  const quoted = text.match(/^"((?:\\.|[^"\\])*)"$/) || text.match(/^'((?:\\.|[^'\\])*)'$/);
  const inner = quoted ? quoted[1] : text;
  return `"${inner.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
};

const fieldPath = (raw) => {
  let token = String(raw || '')
    .trim()
    .replace(/[.,;]+$/u, '')
    .replace(/^(?:поле|поля|field|property)\s+/i, '')
    .replace(/^[`"']|[`"']$/g, '')
    .replace(/\s*\.\s*/g, '.')
    .trim();
  if (!token) return null;
  const lower = token.toLowerCase();
  if (['status', 'статус', 'код'].includes(lower)) return 'status';
  if (['time', 'время'].includes(lower)) return 'time';
  if (/^body\./i.test(token)) token = `body.${token.slice(5)}`;
  else token = `body.${token}`;
  if (token === 'body' || !BODY_PATH.test(token)) return null;
  return token;
};

const savePath = (raw) => {
  const named = String(raw || '').trim().toLowerCase();
  if (['status', 'статус', 'код'].includes(named)) return 'status';
  if (['time', 'время'].includes(named)) return 'time';
  return fieldPath(raw);
};

export const splitClauses = (description) => {
  const quotes = [];
  const masked = String(description || '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (match) => {
    quotes.push(match);
    return `\u0000${quotes.length - 1}\u0000`;
  });
  return masked
    .replace(/\s+(?:и|and)\s+/gi, '\n')
    .split(/[\n,;]+/)
    .map((part) => part.replace(/\u0000(\d+)\u0000/g, (_, index) => quotes[Number(index)]).trim())
    .filter(Boolean);
};

const clauseToLine = (clause) => {
  const text = clause.trim();
  if (!text) return null;
  const direct = lintShortScript(text);
  if (direct.checks > 0 && direct.errors.length === 0) return text;

  const save = text.match(/^(?:сохран(?:ить|и|яй)|запомни(?:ть)?|save|store)\s+(.+?)\s+(?:как|в\s+переменн\w*|as|into|to)\s+([A-Za-z_][\w]*)$/i);
  if (save) {
    const path = savePath(save[1]);
    if (path) return `save ${path} as ${save[2]}`;
  }

  const includes = text.match(/^(.+?)\s+(?:содержит|включает|includes|contains)\s+(.+)$/i);
  if (includes) {
    const path = fieldPath(includes[1]);
    const value = quoteValue(includes[2]);
    if (path && value) return `${path} includes ${value}`;
  }

  const exists = text.match(/^(?:есть|существует|присутствует|exists|present)\s+(?:поле\s+|field\s+)?(.+)$/i)
    || text.match(/^(.+?)\s+(?:существует|присутствует|есть|exists|present)$/i);
  if (exists) {
    const path = fieldPath(exists[1]);
    if (path) return `${path} exists`;
  }

  const time = text.match(/^(?:response\s+time|время(?:\s+ответа)?|time|длительность|быстрее|faster)(?![a-zа-яё0-9])\s*(.*)$/i);
  if (time && time[1].trim()) {
    let rest = time[1].trim();
    let op = '<';
    for (const [pattern, symbol] of TIME_OP) {
      const found = rest.match(pattern);
      if (found) {
        op = symbol;
        rest = rest.slice(found[0].length).trim().replace(/^(?:чем|than)\s+/i, '');
        break;
      }
    }
    const number = rest.match(/^(\d+(?:[.,]\d+)?)\s*(м(?:с|иллисек[а-яё]*)|ms|сек[а-яё]*|s(?:ec(?:ond)?s?)?)?$/i);
    if (number) {
      let value = Number(number[1].replace(',', '.'));
      const unit = (number[2] || '').toLowerCase();
      if (/^(?:s|сек)/.test(unit)) value *= 1000;
      if (Number.isFinite(value)) return `time ${op} ${Math.round(value)}`;
    }
  }

  const status = text.match(/^(?:статус(?:\s+код)?|код(?:\s+ответа)?|status(?:\s+code)?|http)(?![a-zа-яё0-9])\s*(?:=|==|:)?\s*(?:должен(?:\s+быть)?|рав(?:ен|но)|equals?|is)?\s*(не|not|!=)?\s*(\d{3})(?![0-9])/i);
  if (status) return status[1] ? `status != ${status[2]}` : `status = ${status[2]}`;

  if (/^(?:успешн\w*\s+ответ|успех|success|ok)$/i.test(text)) return 'status = 200';

  const equal = text.match(/^(.+?)\s*(не\s+рав(?:ен|но)|не\s+equals|!=|рав(?:ен|но)|equals|==|=)\s*(.+)$/i);
  if (equal) {
    const path = fieldPath(equal[1]);
    const value = quoteValue(equal[3]);
    if (path && value) return `${path} ${/не|!=/i.test(equal[2]) ? '!=' : '='} ${value}`;
  }

  return null;
};

export const scriptFromDescription = (description) => {
  const lines = [];
  const skipped = [];
  splitClauses(description).forEach((clause) => {
    const line = clauseToLine(clause);
    const check = line ? lintShortScript(line) : { errors: ['empty'], checks: 0 };
    if (!line || check.errors.length || check.checks === 0) skipped.push(clause);
    else lines.push(line.trim());
  });
  return { lines, skipped };
};

const stripFences = (text) => String(text || '')
  .trim()
  .replace(/^```[\w-]*\s*/i, '')
  .replace(/\s*```$/i, '')
  .trim();

const acceptModelCode = (raw) => {
  const code = stripFences(raw);
  if (!code) fail('Model returned an empty script', 502);
  if (code.length > 8000) fail('Model returned a script that is too long', 502);
  if (isJavaScriptScript(code)) {
    if (!/\bpm\s*\.\s*(?:test|expect|environment)\b/.test(code)) {
      fail('Model returned JavaScript without a pm check', 502);
    }
  } else {
    const lint = lintShortScript(code);
    if (lint.errors.length) fail(lint.errors[0], 502);
    if (!lint.checks) fail('Model returned an empty script', 502);
  }
  return code.endsWith('\n') ? code : `${code}\n`;
};

const callModel = async ({ description, method, url }) => {
  const baseUrl = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.AI_MODEL || 'gpt-4o-mini';
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.AI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content: [
            'You write an ApiFlow test script and nothing else. Do not use markdown.',
            'Prefer one check per line:',
            'status = 200',
            'status != 404',
            'time < 1000',
            'body.field = 1',
            'body.field != "text"',
            'body.field includes "text"',
            'body.field exists',
            'save body.field as name',
            'Quote strings and leave numbers bare. A response field path starts with body.',
            'Use JavaScript with pm.test, pm.expect and pm.environment.set only when the description explicitly asks for JavaScript.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: `Method: ${method || 'unknown'}\nURL: ${url || 'unknown'}\nDescription:\n${description}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) fail(`Model request failed with status ${response.status}`, 502);
  const payload = await response.json();
  return acceptModelCode(payload?.choices?.[0]?.message?.content);
};

const skipWarning = (skipped) => (
  skipped.length ? `Пропущено: ${skipped.slice(0, 3).join('; ')}` : undefined
);

/**
 * Собирает код тест-скрипта по текстовому описанию.
 * С ключом AI_API_KEY код запрашивается у нейросети. Без ключа описание
 * разбирается в короткий синтаксис, чтобы генерация работала офлайн.
 */
export const generateScript = async ({ description = '', method = '', url = '' } = {}) => {
  const text = String(description || '').trim().slice(0, 4000);
  if (!text) fail('Опишите, что должен проверить скрипт');

  const local = scriptFromDescription(text);
  const localCode = local.lines.length ? `${local.lines.join('\n')}\n` : '';

  if (!process.env.AI_API_KEY) {
    if (!localCode) {
      fail('Не удалось разобрать описание. Укажите статус, время или поля ответа.');
    }
    return {
      code: localCode,
      source: 'local',
      ...(skipWarning(local.skipped) && { warning: skipWarning(local.skipped) }),
    };
  }

  try {
    const code = await callModel({
      description: text,
      method: String(method || '').slice(0, 16),
      url: String(url || '').slice(0, 500),
    });
    return { code, source: 'model' };
  } catch (error) {
    if (!localCode) throw error;
    return {
      code: localCode,
      source: 'local',
      fallback: true,
      warning: error.message || 'Model request failed',
    };
  }
};
