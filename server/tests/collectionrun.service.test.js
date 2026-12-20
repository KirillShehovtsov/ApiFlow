import { jest } from '@jest/globals';

const mockPrisma = {
  collection: { findFirst: jest.fn() },
  collectionRun: { create: jest.fn() },
};

const executeRequest = jest.fn();
const runTestScript = jest.fn();

jest.unstable_mockModule('../src/config/db.js', () => ({
  default: mockPrisma,
}));

jest.unstable_mockModule('../src/services/proxy.service.js', () => ({
  executeRequest,
}));

jest.unstable_mockModule('../src/services/testscript.service.js', () => ({
  run: runTestScript,
  runScheduled: jest.fn(),
}));

const { runCollection } = await import('../src/services/collectionrun.service.js');

describe('runCollection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('runs saved requests and their scripts, then stores the report', async () => {
    mockPrisma.collection.findFirst.mockResolvedValue({
      id: 3,
      name: 'Users',
      userId: 1,
      requests: [
        {
          id: 8,
          name: 'Create user',
          method: 'POST',
          url: 'https://api.example.com/users',
          headers: '{"Content-Type":"application/json"}',
          queryParams: '{}',
          body: '{"name":"Ann"}',
          testScripts: [{ id: 4, name: 'Status is 201', code: 'pm.test("ok", () => {})' }],
        },
      ],
    });
    executeRequest.mockResolvedValue({
      status: 201,
      body: { id: 1 },
      headers: {},
      durationMs: 18,
    });
    runTestScript.mockResolvedValue({
      runId: 9,
      status: 'passed',
      results: [{ assertion: 'Status is 201', passed: true, message: null }],
    });
    mockPrisma.collectionRun.create.mockImplementation(async ({ data }) => ({
      id: 15,
      createdAt: new Date('2026-11-27T08:00:00.000Z'),
      ...data,
    }));

    const report = await runCollection(3, 1, { environmentId: 2 });

    expect(executeRequest).toHaveBeenCalledWith(1, expect.objectContaining({
      method: 'POST',
      url: 'https://api.example.com/users',
      body: '{"name":"Ann"}',
      environmentId: 2,
    }));
    expect(runTestScript).toHaveBeenCalledWith(
      4,
      1,
      expect.objectContaining({ status: 201 }),
      { environmentId: 2 },
    );
    expect(report.status).toBe('passed');
    expect(report.summary).toMatchObject({
      totalRequests: 1,
      passedScripts: 1,
      passedAssertions: 1,
    });
    expect(mockPrisma.collectionRun.create).toHaveBeenCalled();
  });

  test('returns 404 when the collection belongs to another user', async () => {
    mockPrisma.collection.findFirst.mockResolvedValue(null);
    await expect(runCollection(9, 1, {})).rejects.toMatchObject({ status: 404 });
  });
});
