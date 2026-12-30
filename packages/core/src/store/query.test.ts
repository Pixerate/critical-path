import { describe, it, expect } from 'vitest';
import {
  CriticalPathEngine,
  InMemoryStore,
  SQLiteStore,
  FirebaseStore,
  InMemoryFirestoreMock,
  ValidationError,
  createRolePolicy,
  MAX_PAGE_SIZE,
  type Comment,
  type StorageAdapter,
  type Task
} from '../index.js';

const stores: Array<[string, () => StorageAdapter]> = [
  ['InMemoryStore', () => new InMemoryStore()],
  ['SQLiteStore', () => new SQLiteStore({ filename: ':memory:' })],
  ['FirebaseStore', () => new FirebaseStore({ db: new InMemoryFirestoreMock() })]
];

describe.each(stores)('task and activity queries (%s)', (_name, makeStore) => {
  async function setup() {
    const engine = new CriticalPathEngine({ store: makeStore() });
    const project = await engine.createProject({ name: 'Query' });
    const other = await engine.createProject({ name: 'Other' });
    const sprint = await engine.createIteration({ projectId: project.id, name: 'S1', status: 'active' });
    const parent = await engine.createTask({ projectId: project.id, title: 'Parent', status: 'in_progress', priority: 'high', assigneeId: 'ana' });
    const child = await engine.createTask({ projectId: project.id, title: 'Child', parentId: parent.id, status: 'todo', priority: 'low', iterationId: sprint.id });
    const shared = await engine.createTask({
      projectId: project.id,
      title: 'Shared',
      status: 'done',
      priority: 'high',
      assignees: [{ id: 'ana', type: 'user' }, { id: 'ben', type: 'user' }]
    });
    const elsewhere = await engine.createTask({ projectId: other.id, title: 'Elsewhere', assigneeId: 'ana' });
    return { engine, project, other, sprint, parent, child, shared, elsewhere };
  }
  const titles = (tasks: Task[]) => tasks.map((t) => t.title).sort();

  it('filters by status, priority, assignee (including assignees), iteration and parent', async () => {
    const { engine, project, sprint, parent } = await setup();
    const q = (query: object) => engine.queryTasks({ projectId: project.id, ...query }).then((p) => titles(p.items));

    expect(await q({ status: ['todo', 'done'] })).toEqual(['Child', 'Shared']);
    expect(await q({ priority: ['high'] })).toEqual(['Parent', 'Shared']);
    expect(await q({ assigneeId: 'ana' })).toEqual(['Parent', 'Shared']);
    expect(await q({ assigneeId: 'ben' })).toEqual(['Shared']);
    expect(await q({ iterationId: sprint.id })).toEqual(['Child']);
    expect(await q({ parentId: parent.id })).toEqual(['Child']);
    expect(await q({ parentId: null })).toEqual(['Parent', 'Shared']);
    expect(titles((await engine.queryTasks({ assigneeId: 'ana' })).items)).toEqual(['Elsewhere', 'Parent', 'Shared']);
  });

  it('filters by ids, keys, isBlocked, and updatedSince before paging', async () => {
    const { engine, project, parent, child, shared } = await setup();
    await engine.updateTask(parent.id, { key: 'QRY-1', isBlocked: true, blockedReason: 'Waiting' });
    await engine.updateTask(child.id, { key: 'QRY-2', isBlocked: false });
    await engine.updateTask(shared.id, { key: 'QRY-3', isBlocked: true, blockedReason: 'Review' });

    const q = (query: object) => engine.queryTasks({ projectId: project.id, ...query });

    expect(titles((await q({ ids: [parent.id, shared.id] })).items)).toEqual(['Parent', 'Shared']);
    expect(titles((await q({ keys: ['QRY-2', 'QRY-3'] })).items)).toEqual(['Child', 'Shared']);
    expect(titles((await q({ isBlocked: true })).items)).toEqual(['Parent', 'Shared']);
    expect(titles((await q({ isBlocked: false })).items)).toEqual(['Child']);

    // updatedSince: set a timestamp after Child was updated or test inclusive/future cutoff
    const allTasks = (await q({})).items;
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    expect((await q({ updatedSince: futureIso })).items).toEqual([]);
    const earliestUpdated = allTasks.map((t) => t.updatedAt).sort()[0];
    expect((await q({ updatedSince: earliestUpdated })).items).toHaveLength(3);

    // Paging applies after filtering: limit 1 returns 1 blocked task and a nextCursor to the 2nd
    const page1 = await q({ isBlocked: true, limit: 1 });
    expect(page1.items).toHaveLength(1);
    expect(page1.nextCursor).toBeDefined();
    const page2 = await q({ isBlocked: true, limit: 1, cursor: page1.nextCursor });
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeUndefined();
    expect(titles([...page1.items, ...page2.items])).toEqual(['Parent', 'Shared']);
  });

  it('pages through every task exactly once, oldest first', async () => {
    const { engine, project } = await setup();
    for (let i = 0; i < 12; i++) await engine.createTask({ projectId: project.id, title: `Bulk ${i}` });

    const seen: Task[] = [];
    let cursor: string | undefined;
    do {
      const page = await engine.queryTasks({ projectId: project.id, limit: 5, cursor });
      expect(page.items.length).toBeLessThanOrEqual(5);
      seen.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);

    expect(seen).toHaveLength(15);
    expect(new Set(seen.map((t) => t.id)).size).toBe(15);
    const keys = seen.map((t) => `${t.createdAt}|${t.id}`);
    expect([...keys].sort()).toEqual(keys);
  });

  it('pages the activity feed newest first', async () => {
    const { engine, project } = await setup();
    const all = (await engine.queryActivities({ projectId: project.id, limit: MAX_PAGE_SIZE })).items;
    expect(all.length).toBeGreaterThan(3);
    const keys = all.map((a) => `${a.createdAt}|${a.id}`);
    expect([...keys].sort().reverse()).toEqual(keys);

    const first = await engine.queryActivities({ projectId: project.id, limit: 2 });
    const second = await engine.queryActivities({ projectId: project.id, limit: 2, cursor: first.nextCursor });
    expect([...first.items, ...second.items].map((a) => a.id)).toEqual(all.slice(0, 4).map((a) => a.id));
  });

  it('pages a task\'s comments oldest first', async () => {
    const { engine, parent, shared } = await setup();
    for (let i = 0; i < 7; i++) await engine.addComment({ taskId: parent.id, content: `Note ${i}` });
    await engine.addComment({ taskId: shared.id, content: 'Elsewhere' });

    const seen: Comment[] = [];
    let cursor: string | undefined;
    do {
      const page = await engine.queryComments({ taskId: parent.id, limit: 3, cursor });
      expect(page.items.length).toBeLessThanOrEqual(3);
      seen.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);

    expect(seen.map((c) => c.content).sort()).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `Note ${i}`));
    const keys = seen.map((c) => `${c.createdAt}|${c.id}`);
    expect([...keys].sort()).toEqual(keys);
    await expect(engine.queryComments({ taskId: parent.id, cursor: 'nope' })).rejects.toThrow(ValidationError);
  });

  it('rejects malformed cursors and clamps page sizes', async () => {
    const { engine, project } = await setup();
    await expect(engine.queryTasks({ projectId: project.id, cursor: 'not-a-cursor' })).rejects.toThrow(ValidationError);
    expect((await engine.queryTasks({ projectId: project.id, limit: 0 })).items).toHaveLength(1);
    expect((await engine.queryTasks({ projectId: project.id, limit: 10_000 })).items).toHaveLength(3);
  });
});

describe('query authorization', () => {
  it('limits cross-project queries and activity feeds to readable projects', async () => {
    const engine = new CriticalPathEngine({ authorize: createRolePolicy() });
    const mine = await engine.createProject({ name: 'Mine', members: [{ userId: 'ana', role: 'viewer' }] });
    const secret = await engine.createProject({ name: 'Secret' });
    await engine.createTask({ projectId: mine.id, title: 'Visible' });
    await engine.createTask({ projectId: secret.id, title: 'Hidden' });
    const ana = engine.withActor({ userId: 'ana' });

    expect((await ana.queryTasks()).items.map((t) => t.title)).toEqual(['Visible']);
    expect((await ana.queryTasks({ projectId: secret.id })).items).toEqual([]);
    expect((await ana.queryTasks({ projectIds: [mine.id, secret.id] })).items.map((t) => t.title)).toEqual(['Visible']);
    const feed = (await ana.queryActivities()).items;
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.every((a) => a.projectId === mine.id)).toBe(true);

    const hidden = (await engine.queryTasks({ projectId: secret.id })).items[0];
    await engine.addComment({ taskId: hidden.id, content: 'Private' });
    expect((await ana.queryComments({ taskId: hidden.id })).items).toEqual([]);
  });
});
