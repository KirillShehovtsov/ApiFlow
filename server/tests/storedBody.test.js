import { decodeStoredBody, encodeStoredBody } from '../src/utils/storedBody.js';

describe('stored body', () => {
  test('keeps a raw JSON body as text', () => {
    expect(encodeStoredBody('{"name":"Ann"}')).toBe('{"name":"Ann"}');
    expect(decodeStoredBody('{"name":"Ann"}')).toBe('{"name":"Ann"}');
  });

  test('unwraps a previously double-encoded string', () => {
    const legacy = JSON.stringify('{"name":"Ann"}');
    expect(decodeStoredBody(legacy)).toBe('{"name":"Ann"}');
  });

  test('stores objects as JSON text', () => {
    expect(encodeStoredBody({ name: 'Ann' })).toBe('{"name":"Ann"}');
  });
});
