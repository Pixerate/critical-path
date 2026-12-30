import { afterEach, describe, expect, it, vi } from 'vitest';
import { CriticalPathEngine } from './index.js';
import { InMemoryStore } from '../store/index.js';

async function setup(url: string, allowedDownloadHosts?: string[]) {
  const engine = new CriticalPathEngine({
    store: new InMemoryStore(),
    uploads: { allowedDownloadHosts }
  });
  const project = await engine.createProject({ name: 'Launch', key: 'LCH' });
  const task = await engine.createTask({ projectId: project.id, title: 'Design' });
  const { id } = await engine.createAttachment({
    taskId: task.id,
    filename: 'notes.md',
    mimeType: 'text/markdown',
    sizeBytes: 0,
    storageKey: '',
    url
  });
  return { engine, id };
}

describe('reading linked attachments', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['no host is allowed', 'https://files.example.com/a.md', undefined],
    ['the host is not listed', 'https://evil.example.com/a.md', ['files.example.com']],
    ['the link is not https', 'http://files.example.com/a.md', ['files.example.com']],
    ['the link names a port', 'https://files.example.com:8443/a.md', ['files.example.com']],
    ['the host is only a prefix', 'https://files.example.com.evil.test/a.md', ['files.example.com']]
  ])('does not contact the server when %s', async (_case, url, hosts) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { engine, id } = await setup(url, hosts);
    await expect(engine.readAttachmentBytes(id)).rejects.toThrow('link to another site');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads an allowed host without following redirects', async () => {
    const fetchMock = vi.fn(async () => new Response('# Notes'));
    vi.stubGlobal('fetch', fetchMock);
    const { engine, id } = await setup('https://files.example.com/a.md', ['files.example.com']);
    expect(await engine.readAttachmentText(id)).toBe('# Notes');
    expect(fetchMock).toHaveBeenCalledWith(expect.anything(), { redirect: 'error' });
  });

  it('stops downloading once the file passes the size limit', async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(10));
      }
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)));
    const { engine, id } = await setup('https://files.example.com/a.md', ['files.example.com']);
    await expect(engine.readAttachmentBytes(id, { maxBytes: 25 })).rejects.toThrow('larger than the maximum');
    expect(sent).toBeLessThan(10);
  });
});
