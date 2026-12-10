import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSeql, findSeqlMatches, matchesSeql } from '#lib';

const events = (...labels) => labels.map(activity => ({ activity }));
const row = (activity, fields) => ({ activity, ...fields });

// Run each example through both public evaluation paths and re-use its parsed AST.
function example(name, source, trace, expected) {
	test(name, () => {
		const ast = parseSeql(source);
		assert.deepEqual(findSeqlMatches(ast, trace), expected);
		assert.equal(matchesSeql(source, trace), expected.length > 0);
	});
}

example('multi-character labels are atomic and case sensitive', 'AB', events('A', 'B', 'ab', 'AB'), [[3]]);
example('quoted, escaped, qualified and underscore labels', String.raw`"Submit Application" Review\:complete _v2`,
	events('Submit Application', 'Review:complete', '_v2'), [[0, 1, 2]]);
example('a quoted operator is an activity label', '"||"[field="x"]',
	[row('||', {field: 'x'})], [[0]]);
example('escaped quotes, backslashes, arbitrary escapes, and empty literals', String.raw`"a\"b\\c\!"[a:b=""]`,
	[row('a"b\\c!', {'a:b': ''})], [[0]]);
example('empty quoted activity', '""', events(''), [[0]]);
example('whitespace around every token', ' \n(A\t [x = "a b" ] ) + ', [row('A', {x: 'a b'})], [[0]]);
example('ordered subsequences allow intervening events and overlaps', 'A B', events('A', 'A', 'X', 'B', 'B'),
	[[0, 3], [0, 4], [1, 3], [1, 4]]);
example('one event cannot fill two positions', 'A A', events('A'), []);
example('wrong order', 'A B', events('B', 'A'), []);
example('independent nested alternatives', '(A||B)(C||D)', events('B', 'D'), [[0, 1]]);
example('duplicate branches produce one position list', '(A||A) B', events('A', 'B'), [[0, 1]]);
example('star takes zero or several nonconsecutive events', 'A B* C', events('A', 'B', 'X', 'B', 'C'),
	[[0, 1, 3, 4], [0, 1, 4], [0, 3, 4], [0, 4]]);
example('optional takes at most one event', 'A B? C', events('A', 'B', 'B', 'C'), [[0, 1, 3], [0, 2, 3], [0, 3]]);
example('plus requires a positive iteration', 'A B+ C', events('A', 'C'), []);
example('quantification repeats the whole sequence', '(L M)+', events('L', 'M', 'L', 'M'),
	[[0, 1], [0, 1, 2, 3], [0, 3], [2, 3]]);
example('repeated choice can change alternatives', '(A||B)+', events('A', 'B'), [[0], [0, 1], [1]]);
example('all-optional patterns need an actual anchor', 'A? B*', events('C'), []);
example('no match on empty input', '(A?)*', [], []);
example('nullable nested repeats terminate and deduplicate', '((A?)*)+', events('A', 'A'), [[0], [0, 1], [1]]);

example('forbidden gap excludes its endpoints and only its own interval', 'A !A !X C D',
	events('A', 'A', 'C', 'X', 'D'), [[1, 2, 4]]);
example('later source can rescue a match', 'A ^X C', events('A', 'X', 'A', 'C'), [[2, 3]]);
example('union of negated alternatives and sequences', 'A !((X Y)||Z) C',
	events('A', 'Y', 'C', 'A', 'C'), [[3, 4]]);
example('negated endpoint label is allowed at endpoint', 'A !B B', events('A', 'B', 'B'), [[0, 1]]);
example('a leading exclusion checks the prefix before the first selected B', '!A B+', events('B', 'A', 'B'), [[0], [0, 2]]);
example('a trailing exclusion checks the entire suffix', 'A B !X', events('A', 'B', 'X', 'B'), [[0, 3]]);
example('skipped elements merge their two gaps', 'A !X B? !Y C', events('A', 'Y', 'C'), []);
example('leading exclusion survives an omitted star', '!X A* C', events('X', 'C'), []);
example('trailing exclusion survives an omitted option', 'A B? !X', events('A', 'X'), []);
example('only first repeated target bounds its preceding gap', 'A !X B+ C',
	events('A', 'B', 'X', 'B', 'C'), [[0, 1, 3, 4], [0, 1, 4]]);
example('last repeated source bounds its following gap', 'B+ !X C',
	events('B', 'X', 'B', 'C'), [[0, 2, 3], [2, 3]]);
example('exclusion inside repeated sequence applies every iteration', '(A !X B)+',
	events('A', 'B', 'A', 'X', 'B'), [[0, 1]]);
example('quantifying a forbidden activity still forbids its label', 'A !X* C', events('A', 'X', 'C'), []);
example('negated annotations follow the label-only exclusion in section VII', 'A !X[res="bob"] C',
	[row('A'), row('X', {res: 'alice'}), row('C')], []);

for (const [op, value, expected] of [['=', '10.0', true], ['!=', '10.00', false], ['>=', '10', true],
	['<=', '10', true], ['>', '9', true], ['<', '2', false]]) {
	example('numeric comparison ' + op, `A[x${op}"${value}"]`, [row('A', {x: 10})], expected ? [[0]] : []);
}
example('ISO timestamps compare lexicographically', 'A[x<"2024-12-01"]',
	[row('A', {x: '2024-03-01'})], [[0]]);
example('mixed numeric and text order is lexicographic', 'A[x<"abc"]', [row('A', {x: 100})], [[0]]);
example('empty text is distinct from numeric zero', 'A[x="0"]', [row('A', {x: ''})], []);
example('literal comparison honors all constraints', 'A[x="1",y!="bot"]',
	[row('A', {x: 1, y: 'bot'}), row('A', {x: '1.0', y: 'nick'})], [[1]]);
for (const op of ['=', '!=', '<', '<=', '>', '>=']) {
	example('missing attribute fails ' + op, `A[x${op}"x"]`, events('A'), []);
}
example('binding requires a present own property', 'A[toString=$1]', events('A'), []);
example('falsy attributes can bind and compare', 'A[x=$0] B[y=$0]',
	[row('A', {x: false}), row('B', {y: false})], [[0, 1]]);
example('two variables with different use-site names', 'A[x=$1,y=$2] B[x=$2,y=$1]',
	[row('A', {x: 'a', y: 'b'}), row('B', {x: 'b', y: 'a'})], [[0, 1]]);
example('same-event constraints resolve in written order', 'A[x=$1,y>=$1]',
	[row('A', {x: 3, y: 2}), row('A', {x: 3, y: 3})], [[1]]);
example('branches bind independently and failed candidates cannot leak', '(A[x=$1] || B[y=$1]) C[z=$1]',
	[row('A', {x: 'a'}), row('B', {y: 'b'}), row('C', {z: 'b'})], [[1, 2]]);
example('omitted binding yields no match for an unbound comparison', 'A[x=$1]* B[y>$1]', [row('B', {y: 4})], []);
example('next plain equality binds when earlier binding is omitted', 'A[x=$1]? B[y=$1] C[z!=$1]',
	[row('B', {y: 4}), row('C', {z: 3})], [[0, 1]]);
example('positive and negative offsets on numeric strings', 'A[x=$12] B[y=$12+5,z<=$12 - 2]',
	[row('A', {x: '10.0'}), row('B', {y: '15', z: 8})], [[0, 1]]);
example('explicit zero offset still needs numbers', 'A[x=$1] B[y!=$1+0]',
	[row('A', {x: 'red'}), row('B', {y: 'blue'})], []);
example('offset requires numeric use site even for inequality', 'A[x=$1] B[y!=$1-1]',
	[row('A', {x: 4}), row('B', {y: 'abc'})], []);
example('binding inside repetition retains first iteration value', 'A[x=$1]+ B[y=$1]',
	[row('A', {x: 1}), row('A', {x: 2}), row('B', {y: 1})], [[0, 1, 2], [0, 2]]);
example('hospital example combines exclusion, repetition, correlation and choice',
	'Triage[nurse=$1] (!Readmission Lab_Order[nurse=$1]+ Discharge || Discharge)',
	[row('Triage', {nurse: 'n'}), row('Lab_Order', {nurse: 'n'}), row('Readmission'),
	 row('Lab_Order', {nurse: 'm'}), row('Lab_Order', {nurse: 'n'}), row('Discharge')],
	[[0, 1, 4, 5], [0, 1, 5], [0, 5]]);

test('custom object mapping and a single-pass iterable', () => {
	const trace = new Set([{ type: 'A', data: { amount: 20 } }, { type: 'B', data: { limit: 25 } }]);
	const options = { activity: e => e.type, attribute: (e, key) => e.data[key] };
	assert.deepEqual(findSeqlMatches('A[amount=$1] B[limit=$1+5]', trace.values(), options), [[0, 1]]);
});

test('existence can finish at the first irrevocable match', () => {
	function* trace() { yield { activity: 'A' }; throw Error('read beyond the match'); }
	assert.equal(matchesSeql('A', trace()), true);
});

example('an explicit zero offset accepts numeric use sites', 'A[x=$7] B[y=$7+0]',
	[row('A', {x: '2'}), row('B', {y: 2})], [[0, 1]]);
example('integer offsets and variable IDs can exceed the JS safe integer range',
	'A[x=$90071992547409921] B[y=$90071992547409921+9007199254740993]',
	[row('A', {x: 2n}), row('B', {y: '9007199254740995'}), row('B', {y: '9007199254740994'})], [[0, 1]]);
example('decimal and exponent notation participate in numeric ordering', 'A[x>="+1.5e2"]',
	[row('A', {x: '149.99'}), row('A', {x: 150})], [[1]]);
example('literal variable-looking text stays literal', 'A[x="$1+2"]', [row('A', {x: '$1+2'})], [[0]]);
example('a first plain equality after a choice may bind or compare', '(A[x=$1] || B) C[y=$1] D[z=$1]',
	[row('A', {x: 3}), row('B'), row('C', {y: 4}), row('D', {z: 4})], [[1, 2, 3]]);
example('different binding sites in two alternatives', '(A[r=$1] || B[s=$1]) C[t>=$1]',
	[row('A', {r: 5}), row('B', {s: 2}), row('C', {t: 3})], [[1, 2]]);
example('a later occurrence of the same label uses a distinct constraint', 'A[x=$1] A[x=$1]',
	[row('A', {x: 1}), row('A', {x: 2}), row('A', {x: '1.0'})], [[0, 2]]);
example('only events satisfying every repeated use may be selected', 'A[x=$1] B[y>=$1]+ C',
	[row('A', {x: 3}), row('B', {y: 2}), row('B', {y: 3}), row('B', {y: 4}), row('C')],
	[[0, 2, 3, 4], [0, 2, 4], [0, 3, 4]]);
example('distinct but equal-looking JS objects are not identical', 'A[x=$1] B[y=$1]',
	[row('A', {x: {id: 1}}), row('B', {y: {id: 1}})], []);
const shared = Object.freeze({ id: 1 });
example('object attributes can match by identity', 'A[x=$1] B[y=$1]',
	[row('A', {x: shared}), row('B', {y: shared})], [[0, 1]]);
example('null is present, undefined is missing', 'A[x=$1] B[y=$1]',
	[row('A', {x: null}), row('B', {y: undefined}), row('B', {y: null})], [[0, 2]]);
example('only own properties supply event labels', 'A', [Object.create({ activity: 'A' })], []);
example('quantified grouped negation unions nested activity labels', 'A ^(X+ || (Y Z)?)+ B',
	events('A', 'Y', 'B'), []);

test('exhaustively checks two gaps around an optional event on short traces', () => {
	const pattern = parseSeql('A !X B? !Y C');
	const alphabet = ['A', 'B', 'C', 'X', 'Y'];

	// An independent definition by index tuples, including the case where B
	// is absent and both exclusions apply to the same open interval.
	function check(labels) {
		const expected = [];
		for (let a = 0; a < labels.length; a++) {
			if (labels[a] !== 'A') continue;
			for (let c = a + 1; c < labels.length; c++) {
				if (labels[c] !== 'C') continue;
				const gap = labels.slice(a + 1, c);
				if (!gap.includes('X') && !gap.includes('Y')) expected.push([a, c]);
				for (let b = a + 1; b < c; b++) {
					if (labels[b] === 'B' && !labels.slice(a + 1, b).includes('X') &&
						!labels.slice(b + 1, c).includes('Y')) expected.push([a, b, c]);
				}
			}
		}
		const trace = events(...labels);
		assert.deepEqual(new Set(findSeqlMatches(pattern, trace).map(String)), new Set(expected.map(String)), labels.join(' '));
		assert.equal(matchesSeql(pattern, trace), expected.length > 0, labels.join(' '));
		if (labels.length < 5) for (const label of alphabet) check([...labels, label]);
	}
	check([]);
});
