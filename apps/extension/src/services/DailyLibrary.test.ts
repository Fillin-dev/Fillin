import { beforeEach, expect, it } from 'vitest';
import { SnippetService } from './SnippetService';
import { InMemoryRepository } from '../storage/InMemoryRepository';

let repository: InMemoryRepository, service: SnippetService;
beforeEach(() => {
  repository = new InMemoryRepository();
  service = new SnippetService(repository);
});
it('creates an independent template duplicate only on save and rejects concurrent trigger collisions', async () => {
  const source = await service.createSnippet(
    '/reply',
    'Hi {{name}}{{cursor}}',
    false,
    ['work'],
    { templateVersion: 1 },
  );
  const copy = await service.duplicateSnippet(source, {
    ...source,
    trigger: '/reply-copy',
  });
  expect(copy).toMatchObject({
    content: source.content,
    templateVersion: 1,
    tags: ['work'],
  });
  expect(copy.id).not.toBe(source.id);
  const results = await Promise.allSettled([
    service.duplicateSnippet(source, { ...source, trigger: '/again' }),
    service.duplicateSnippet(source, { ...source, trigger: '/again' }),
  ]);
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  await service.updateSnippet(
    copy.id,
    { content: 'Different' },
    copy.updatedAt,
  );
  expect(
    (await service.getSnippets()).find((snippet) => snippet.id === source.id),
  ).toEqual(source);
});
it('requires a source change decision and permits an explicitly captured text draft', async () => {
  const source = await service.createSnippet('/reply', 'Original');
  await service.updateSnippet(
    source.id,
    { content: 'Newer' },
    source.updatedAt,
  );
  await expect(
    service.duplicateSnippet(source, { ...source, trigger: '/copy' }),
  ).rejects.toThrow('source changed');
  const copy = await service.duplicateSnippet(
    source,
    { ...source, trigger: '/copy' },
    true,
  );
  expect(copy.content).toBe('Original');
  expect(
    (await service.getSnippets()).find((snippet) => snippet.id === source.id)
      ?.content,
  ).toBe('Newer');
});
it('serializes pins across clients, preserves content revisions, and leaves duplicates unpinned', async () => {
  const one = await service.createSnippet('/one', 'First'),
    two = await service.createSnippet('/two', 'Second');
  const other = new SnippetService(repository);
  await Promise.all([
    service.setPinned(one.id, true),
    other.setPinned(two.id, true),
  ]);
  expect(Object.keys(await service.getPins())).toHaveLength(2);
  expect(await service.getSnippets()).toEqual([one, two]);
  const copy = await service.duplicateSnippet(one, {
    ...one,
    trigger: '/copy',
  });
  expect(Object.hasOwn(await service.getPins(), copy.id)).toBe(false);
  await service.setPinned(one.id, false);
  expect(Object.keys(await service.getPins())).toEqual([two.id]);
});
it('failed pin writes preserve saved state and removed records cannot be pinned', async () => {
  const source = await service.createSnippet('/one', 'First');
  await service.setPinned(source.id, true);
  repository.shouldFail = true;
  await expect(service.setPinned(source.id, false)).rejects.toThrow();
  repository.shouldFail = false;
  expect(Object.hasOwn(await service.getPins(), source.id)).toBe(true);
  await service.deleteSnippet(source.id);
  await expect(service.setPinned(source.id, true)).rejects.toThrow('removed');
});

it('does not falsely report a pin for an unsupported legacy object key', async () => {
  await repository.save([{ id: '__proto__', trigger: '/legacy', content: 'Saved', createdAt: 1, updatedAt: 1 }]);
  await expect(service.setPinned('__proto__', true)).rejects.toThrow('Duplicate this legacy snippet');
  expect(await service.getPins()).toEqual({});
  expect((await service.getSnippets())[0].content).toBe('Saved');
});
