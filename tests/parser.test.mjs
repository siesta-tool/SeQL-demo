import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSeql, SeqlSyntaxError } from '#lib';

test('postfix quantification, concatenation and alternation bind in that order', () => {
	const activity = (label) => ({ kind: 'activity', label, constraints: [] });
	assert.deepEqual(parseSeql('A B*(C||^D) || E'), {
		kind: 'choice',
		alternatives: [
			{ kind: 'sequence', elements: [
				activity('A'),
				{ kind: 'repeat', quantifier: '*', body: activity('B') },
				{ kind: 'choice', alternatives: [activity('C'), { kind: 'forbid', body: activity('D') }] }
			] },
			activity('E')
		]
	});
});

test('attribute AST preserves operators, variable names and explicit zero offsets', () => {
	assert.deepEqual(parseSeql('A[x=$012,y!=$12 - 0,z="hi"]').constraints, [
		{ name: 'x', operator: '=', value: { kind: 'variable', name: '12' } },
		{ name: 'y', operator: '!=', value: { kind: 'variable', name: '12', offset: '-0' } },
		{ name: 'z', operator: '=', value: { kind: 'literal', text: 'hi' } }
	]);
});

test('negated annotations remain available for inspection', () => {
	const ast = parseSeql('!X[who="bob"] C');
	assert.equal(ast.elements[0].body.constraints[0].value.text, 'bob');
});

for (const source of [
	'', '   ', '||', 'A ||', '|| A', 'A || || B', '()', 'A ( ) B', '(A', 'A)', 'A | B',
	'A & B', '123', '$1', 'A.B', "'A'", 'A / B', 'A{2}', 'A # comment', '"unclosed',
	'"dangling\\', 'A["x"="y"]', 'A[]', 'A[x]', 'A[x=]', 'A[x== "x"]', 'A[x <> "x"]',
	'A[x=10]', 'A[x=true]', 'A[x=bare]', 'A[x="4"+1]', 'A[x="x",]', 'A[,x="x"]',
	'A[x="x" y="y"]', 'A[x="x"', 'A[x="x"][y="y"]', '(A B)[x="x"]', 'A[x=$]',
	'A[x=$-1]', 'A[x=$ 1]', 'A[x=$1+]', 'A[x=$1+-2]', 'A[x=$1-1.5]', 'A[x=$1+2+3]',
	'*A', 'A++', 'A?*', '!!A', '!^A', 'A !', '!A', '!(A||B)', 'A || !B',
	'(!A || B) (!C || D)', 'A[x>$1] B[y=$1]', 'A[x=$1+0]', 'A[x=$1-0]',
	'(A[x=$1] || B) C[y>=$1]', 'A[x=$1] || B[x!=$1]', '!X[x=$1] B[y<$1]'
]) {
	test('rejects ' + JSON.stringify(source), () => {
		assert.throws(() => parseSeql(source), SeqlSyntaxError);
	});
}

test('reports the source location of a malformed token and an invalid binding', () => {
	for (const [source, offset, line, column] of [['A\n  | B', 4, 2, 3], ['A\nB[x>$1]', 6, 2, 5]]) {
		assert.throws(() => parseSeql(source), (error) =>
			error instanceof SyntaxError && error.offset === offset && error.line === line && error.column === column
		);
	}
});
