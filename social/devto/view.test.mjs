// The review queue view (devto review, queue.md). node --test social/devto/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderQueue } from './view.mjs';

test('a card shows the whole comment, so the question a draft answers is never cut off', () => {
  // Shaped like comment 3mk84: praise first, the question after 600 characters.
  const praise = `This is the clearest explanation of the outbox pattern I have read in a while. ${'Two details landed for me. '.repeat(22)}`;
  const question = 'Your version field for ordering caught my eye too: do you version the whole payload snapshot, or just the aggregate?';
  const comment = `${praise}\n\nI am thinking about this from the Android side.\n${question}`;
  assert.ok(comment.indexOf(question) > 600);
  const md = renderQueue({ items: [{ id: 'k1', commentId: 'k1', articleTitle: 'Outbox', commentUrl: 'https://dev.to/sam/comment/k1', author: 'sam', comment, kind: 'reply', lang: 'en', reply: 'The `version: 1` is a schema version.', status: 'pending', thread: [] }] });
  assert.ok(md.includes(`> ${question}`), 'the question at the end of the comment is in the card');
  assert.ok(md.includes('> I am thinking about this from the Android side.'));
  assert.ok(!md.includes('…'), 'nothing is clipped');
});
