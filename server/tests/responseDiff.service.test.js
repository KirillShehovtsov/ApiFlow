import { diffResponses } from '../src/services/responseDiff.service.js';

describe('diffResponses', () => {
  test('reports identical responses', () => {
    const response = { status: 200, durationMs: 10, headers: { 'content-type': 'application/json' }, body: { ok: true } };
    const diff = diffResponses(response, { ...response, headers: { 'Content-Type': 'application/json' } });
    expect(diff.identical).toBe(true);
    expect(diff.changes).toEqual([]);
  });

  test('finds status, header and nested body changes', () => {
    const diff = diffResponses(
      { status: 200, durationMs: 20, headers: { 'x-id': '1' }, body: { user: { name: 'Ann' }, tags: ['a'] } },
      { status: 201, durationMs: 35, headers: { 'x-id': '2', 'x-new': 'yes' }, body: { user: { name: 'Bob' }, tags: ['a', 'b'] } },
    );

    expect(diff.identical).toBe(false);
    expect(diff.statusChanged).toBe(true);
    expect(diff.durationDeltaMs).toBe(15);
    expect(diff.changes).toEqual(expect.arrayContaining([
      { path: 'status', kind: 'changed', left: 200, right: 201 },
      { path: 'headers.x-id', kind: 'changed', left: '1', right: '2' },
      { path: 'headers.x-new', kind: 'added', left: null, right: 'yes' },
      { path: 'body.user.name', kind: 'changed', left: 'Ann', right: 'Bob' },
      { path: 'body.tags[1]', kind: 'added', left: null, right: 'b' },
    ]));
  });
});
