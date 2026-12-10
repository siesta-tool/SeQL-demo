import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createLogEvaluator, examples } from '../src/lib/demo/playground.ts';
import { parseLog } from '../src/lib/demo/log.ts';

const header = 'trace_id,position,activity';
const demo = readFileSync(new URL('../src/lib/demo/example.csv', import.meta.url), 'utf8');

function session() {
	const evaluate = createLogEvaluator();
	return (query, csv) => {
		const updates = [];
		evaluate({ query, log: csv === undefined ? undefined : { csv, publishTraces: true } }, update => updates.push(update));
		return updates;
	};
}

test('each example finds its expected traces in the same loaded log', () => {
	const expected = [
		[1, 2, 5], [2], [1, 2, 4, 5], [1, 5], [1, 2, 5], [1, 3, 5], [5], [5]
	];
	assert.equal(examples.length, expected.length);
	const evaluate = session();
	evaluate('', demo);
	for (const [i, example] of examples.entries()) {
		const updates = evaluate(example.query);
		assert.deepEqual(updates.map(update => update.type), ['matches']);
		assert.deepEqual([...updates[0].matches.keys()], expected[i].map(n => 'trace_' + n), example.name);
	}
});

test('out-of-order interleaved rows retain CSV positions for each individual match', () => {
	const csv = [header, 'one,20,B', 'two,1,B', 'one,9,A', 'one,11,X', 'one,7,A'].join('\n');
	const [log, overlay] = session()('A B', csv);
	assert.deepEqual(log.traces.map(trace => trace.id), ['one', 'two']);
	assert.deepEqual(log.traces[0].events.map(event => event.position), ['7', '9', '11', '20']);
	assert.deepEqual(overlay.matches.get('one'), { positions: [['7', '20'], ['9', '20']], selected: new Set(['7', '9', '20']) });
	assert.equal(overlay.matches.has('two'), false);
});

test('BOM, reordered columns, quoted commas, quotes and embedded newlines', () => {
	const csv = '\uFEFFnote,activity,position,trace_id\r\n"say ""hi"",\r\nthen go","Review, approve",42,id\r\n';
	const [, overlay] = session()(String.raw`"Review, approve"[note="say \"hi\",` + '\r\nthen go"]', csv);
	assert.deepEqual(overlay.matches.get('id').positions, [['42']]);
});

test('empty cells remain empty strings and blank records are skipped', () => {
	const csv = '\n' + header + ',owner\n\nt,0,A,\n';
	assert.deepEqual(session()('A[owner=""]', csv)[1].matches.get('t').positions, [['0']]);
});

test('a header-only log has zero traces', () => {
	assert.deepEqual(session()('A', header), [{ type: 'traces', traces: [] }, { type: 'matches', matches: new Map() }]);
});

for (const [csv, message] of [
	['', /header/], ['case,position,activity', /trace_id/],
	[header + ',activity', /unique/], [header + ',', /nonempty/],
	[header + '\nt,0', /2 fields/], [header + '\nt,0,A,B', /4 fields/],
	[header + '\n,0,A', /trace_id/], [header + '\nt,0,', /activity/],
	[header + '\nt,-1,A', /position/], [header + '\nt,1.5,A', /position/],
	[header + '\nt,9007199254740992,A', /position/],
	[header + '\nt,0,A\nt,00,B', /repeats position/],
	[header + '\nt,0,"open', /quoting/], [header + '\nt,0,a"b', /quoting/],
	[header + '\nt,0,"a"x', /quoting/]
]) {
	test('reports malformed CSV ' + JSON.stringify(csv), () => {
		assert.throws(() => parseLog(csv), message);
		assert.equal(session()('A', csv)[0].field, 'csv');
	});
}

test('a new log is published before a pattern error, and recovery updates only the overlay', () => {
	const evaluate = session();
	const [log, error] = evaluate('A ||', demo);
	assert.equal(log.traces.length, 5);
	assert.equal(error.field, 'query');
	assert.match(error.error, /column/);
	assert.deepEqual(evaluate('  '), [{ type: 'matches', matches: undefined }]);
	assert.equal(evaluate('A C')[0].matches.size, 3);
	assert.equal(evaluate('X')[0].matches.size, 0);
});

test('replacing invalid CSV discards the old data and renders new traces even with an invalid query', () => {
	const evaluate = session();
	evaluate('A', demo);
	assert.equal(evaluate('A', 'broken')[0].field, 'csv');
	assert.equal(evaluate('B')[0].field, 'csv');
	const [log, error] = evaluate('A ||', header + '\nnew,7,B');
	assert.deepEqual(log.traces, [{ id: 'new', events: [{ position: '7', activity: 'B' }] }]);
	assert.equal(error.field, 'query');
	assert.deepEqual(evaluate('B')[0].matches.get('new').positions, [['7']]);
});
