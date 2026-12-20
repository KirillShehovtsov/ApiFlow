// Тело запроса хранится текстом как его ввёл пользователь.
// Раньше строка дополнительно оборачивалась в JSON.stringify,
// поэтому при чтении старых записей снимаем один лишний слой кавычек.

export const decodeStoredBody = (stored) => {
  if (stored == null || stored === '') return null;
  try {
    const parsed = JSON.parse(stored);
    if (typeof parsed === 'string') return parsed;
    return stored;
  } catch {
    return stored;
  }
};

export const encodeStoredBody = (body) => {
  if (body == null || body === '') return null;
  if (typeof body === 'string') return body;
  return JSON.stringify(body);
};
