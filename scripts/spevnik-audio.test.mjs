// The recordings service is Python; its checks need nothing installed, so they run with the other tests.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

test('spevnik-audio: what the model writes from a recording', () => {
	const r = spawnSync('python3', ['-B', path.join(import.meta.dirname, '..', 'services', 'spevnik-audio', 'test_refine.py')], { encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr || String(r.error));
});
