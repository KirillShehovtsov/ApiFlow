const FORMAT = ['json', 'xml'];

const fail = (message, status = 400) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};

export const parseSchemaInput = (schema) => {
  if (schema == null || schema === '') return null;
  if (typeof schema === 'object') return schema;
  if (typeof schema !== 'string') fail('JSON Schema must be an object or a JSON string');
  const trimmed = schema.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    fail('JSON Schema is not valid JSON');
  }
  return null;
};

const includesKeyword = (text, key) => {
  const source = String(text || '');
  if (/^[a-z0-9]{1,3}$/i.test(key)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-zа-яё0-9])${escaped}([^a-zа-яё0-9]|$)`, 'i').test(source);
  }
  return source.toLowerCase().includes(key.toLowerCase());
};

export const sampleForName = (name) => {
  const key = String(name || '').toLowerCase();
  if (!key) return null;
  if (key.includes('email') || key.includes('mail') || key.includes('почт')) return 'user@example.com';
  if (key.includes('phone') || key.includes('tel') || key.includes('телефон')) return '+79990001122';
  if (key.includes('password') || key.includes('парол')) return 'secret';
  if (key.includes('username') || key.includes('логин')) return 'ivan';
  if (key.includes('name') || key.includes('имя') || key.includes('фамил')) return 'Иван Иванов';
  if (key.includes('age') || key.includes('возраст')) return 25;
  if (key.includes('price') || key.includes('цен') || key.includes('стоим') || key.includes('cost')) return 199.9;
  if (key.includes('title') || key.includes('назван') || key.includes('заголов')) return 'Пример';
  if (key.includes('desc') || key.includes('описан')) return 'Описание';
  if (key.includes('address') || key.includes('адрес')) return 'Москва, ул. Пример, 1';
  if (key.includes('status') || key.includes('статус')) return 'active';
  if (key.includes('quantity') || key.includes('qty') || key.includes('count') || key.includes('количеств')) return 1;
  if (key === 'id' || key.endsWith('id')) return 1;
  return null;
};

const coerce = (sample, type) => {
  if (type === 'integer') return Number.isInteger(sample) ? sample : 1;
  if (type === 'number') return typeof sample === 'number' ? sample : 1.5;
  if (type === 'boolean') return typeof sample === 'boolean' ? sample : true;
  if (type === 'string') return sample == null ? 'value' : String(sample);
  return sample ?? 'value';
};

const schemaType = (schema) => {
  if (!schema || typeof schema !== 'object') return undefined;
  if (Array.isArray(schema.type)) return schema.type.find((item) => item !== 'null');
  return schema.type;
};

export const exampleFromSchema = (schema, description = '', propertyName = '') => {
  if (!schema || typeof schema !== 'object') return sampleForName(propertyName) ?? 'value';
  if (schema.const !== undefined) return schema.const;
  if (schema.example !== undefined) return schema.example;
  if (Array.isArray(schema.examples) && schema.examples.length) return schema.examples[0];
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];

  const branch = schema.anyOf || schema.oneOf || schema.allOf;
  if (Array.isArray(branch) && branch.length) {
    return exampleFromSchema(branch[0], description, propertyName);
  }

  const type = schemaType(schema);
  if (type === 'object' || schema.properties) {
    const properties = schema.properties || {};
    const result = {};
    for (const [key, prop] of Object.entries(properties)) {
      result[key] = exampleFromSchema(prop, description, key);
    }
    return result;
  }

  if (type === 'array' || schema.items) {
    const item = exampleFromSchema(schema.items || {}, description, propertyName);
    const count = Number.isInteger(schema.minItems) && schema.minItems > 1 ? schema.minItems : 1;
    return Array.from({ length: count }, () => item);
  }

  const hinted = sampleForName(propertyName) ?? sampleForName(schema.title);
  if (type === 'string') {
    if (schema.format === 'email') return 'user@example.com';
    if (schema.format === 'date-time') return new Date().toISOString();
    if (schema.format === 'date') return new Date().toISOString().slice(0, 10);
    if (schema.format === 'uuid') return '00000000-0000-4000-8000-000000000001';
    if (schema.format === 'uri' || schema.format === 'url') return 'https://example.com';
    if (hinted != null) return coerce(hinted, 'string');
    if (schema.description) return String(schema.description);
    return 'value';
  }
  if (type === 'integer' || type === 'number' || type === 'boolean') {
    return coerce(hinted, type);
  }
  if (hinted != null) return hinted;
  return null;
};

const FIELD_RULES = [
  { keys: ['email', 'e-mail', 'почт'], field: 'email' },
  { keys: ['телефон', 'phone'], field: 'phone' },
  { keys: ['логин', 'username'], field: 'username' },
  { keys: ['имя', 'имени', 'именем', 'name', 'фамил'], field: 'name' },
  { keys: ['возраст', 'age'], field: 'age' },
  { keys: ['цена', 'ценой', 'цену', 'цене', 'price', 'стоимость'], field: 'price' },
  { keys: ['название', 'title', 'заголов'], field: 'title' },
  { keys: ['описание', 'description'], field: 'description' },
  { keys: ['адрес', 'address'], field: 'address' },
  { keys: ['статус', 'status'], field: 'status' },
  { keys: ['количество', 'quantity'], field: 'quantity' },
  { keys: ['id', 'идентификатор'], field: 'id' },
];

export const inferFromDescription = (description) => {
  const text = String(description || '').trim();
  const fields = {};

  for (const rule of FIELD_RULES) {
    if (rule.keys.some((key) => includesKeyword(text, key))) {
      fields[rule.field] = rule.field === 'description' ? text : sampleForName(rule.field);
    }
  }

  const listed = text.match(/(?:полями|полей|fields?|свойствами)\s+([a-zA-Zа-яА-ЯёЁ0-9_,\s-]+)/i);
  if (listed) {
    listed[1].split(/[, ]+/).map((part) => part.trim()).filter(Boolean).forEach((name) => {
      if (fields[name] === undefined) fields[name] = sampleForName(name) ?? 'value';
    });
  }

  if (!Object.keys(fields).length) {
    fields.title = text.slice(0, 120) || 'example';
  }

  const asArray = /массив|список|несколько|array|list of/i.test(text);
  return asArray ? [fields] : fields;
};

const xmlTag = (name) => {
  const clean = String(name || '').replace(/[^a-zA-Z0-9_-]/g, '') || 'field';
  return /^[0-9]/.test(clean) ? `n${clean}` : clean;
};

const escapeXml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

const singular = (name) => (name.endsWith('s') && name.length > 1 ? name.slice(0, -1) : `${name}Item`);

const xmlNode = (name, value) => {
  const tag = xmlTag(name);
  if (Array.isArray(value)) {
    return value.map((item) => xmlNode(singular(tag), item)).join('');
  }
  if (value && typeof value === 'object') {
    const inner = Object.entries(value).map(([key, item]) => xmlNode(key, item)).join('');
    return `<${tag}>${inner}</${tag}>`;
  }
  return `<${tag}>${escapeXml(value)}</${tag}>`;
};

export const toXml = (value, root = 'request') => (
  `<?xml version="1.0" encoding="UTF-8"?>\n${xmlNode(root, value)}`
);

const renderBody = (value, format) => (
  format === 'xml' ? toXml(value) : JSON.stringify(value, null, 2)
);

const stripFences = (text) => String(text || '')
  .trim()
  .replace(/^```(?:json|xml)?\s*/i, '')
  .replace(/\s*```$/i, '')
  .trim();

const normalizeModelOutput = (text, format) => {
  const cleaned = stripFences(text);
  if (!cleaned) fail('Model returned an empty body', 502);
  if (format === 'json') {
    const parsed = JSON.parse(cleaned);
    return JSON.stringify(parsed, null, 2);
  }
  if (!cleaned.includes('<')) fail('Model did not return XML', 502);
  return cleaned;
};

const callModel = async ({ format, description, schema }) => {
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
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: 'You generate an HTTP request body and nothing else. Do not wrap the answer in markdown. If format is json, return one JSON value. If format is xml, return one XML document. Follow the JSON Schema when it is provided. Use the text description to choose realistic values.',
        },
        {
          role: 'user',
          content: `Format: ${format}\nDescription: ${description || 'none'}\nJSON Schema: ${schema ? JSON.stringify(schema) : 'none'}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    fail(`Model request failed with status ${response.status}`, 502);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  return normalizeModelOutput(content, format);
};

/**
 * Собирает тело запроса в JSON или XML.
 * Если задан AI_API_KEY, текст запрашивается у нейросети (OpenAI-совместимый API).
 * Без ключа тело строится по JSON Schema и текстовому описанию, чтобы функция работала офлайн.
 */
export const generateBody = async ({ format = 'json', description = '', schema } = {}) => {
  const normalizedFormat = String(format || 'json').toLowerCase();
  if (!FORMAT.includes(normalizedFormat)) fail('Format must be json or xml');

  const text = String(description || '').trim().slice(0, 4000);
  const parsedSchema = parseSchemaInput(schema);
  if (!text && !parsedSchema) fail('Provide a description or a JSON Schema');

  const localValue = parsedSchema
    ? exampleFromSchema(parsedSchema, text)
    : inferFromDescription(text);
  const localBody = renderBody(localValue, normalizedFormat);

  if (!process.env.AI_API_KEY) {
    return { body: localBody, format: normalizedFormat, source: 'local' };
  }

  try {
    const body = await callModel({ format: normalizedFormat, description: text, schema: parsedSchema });
    return { body, format: normalizedFormat, source: 'model' };
  } catch (error) {
    return {
      body: localBody,
      format: normalizedFormat,
      source: 'local',
      warning: error.message || 'Model request failed',
    };
  }
};
