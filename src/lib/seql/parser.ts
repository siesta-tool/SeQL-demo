export type Operator = '=' | '!=' | '<' | '<=' | '>' | '>=';
export type Value =
	| { kind: 'literal'; text: string }
	| { kind: 'variable'; name: string; offset?: string };
export interface Constraint {
	name: string;
	operator: Operator;
	value: Value;
}
export interface Activity {
	kind: 'activity';
	label: string;
	constraints: Constraint[];
}
export type Pattern =
	| Activity
	| { kind: 'sequence'; elements: Pattern[] }
	| { kind: 'choice'; alternatives: Pattern[] }
	| { kind: 'repeat'; quantifier: '+' | '*' | '?'; body: Pattern }
	| { kind: 'forbid'; body: Pattern };

export class SeqlSyntaxError extends SyntaxError {
	readonly offset: number;
	readonly line: number;
	readonly column: number;

	constructor(source: string, offset: number, message: string) {
		const lines = source.slice(0, offset).split(/\r\n|[\r\n]/);
		const line = lines.length;
		const column = lines[line - 1].length + 1;
		super(`${message} at line ${line}, column ${column}`);
		this.name = 'SeqlSyntaxError';
		this.offset = offset;
		this.line = line;
		this.column = column;
	}
}

type TokenKind = 'label' | 'string' | 'variable' | 'integer' | 'symbol' | 'end';
interface Token {
	kind: TokenKind;
	text: string;
	start: number;
}

function* tokenize(source: string): Generator<Token> {
	const tokens = /\s+|[A-Za-z_][A-Za-z0-9_:\\]*|"(?:[^"\\]|\\[\s\S])*"|\$[0-9]+|[0-9]+|\|\||!=|<=|>=|[()[\],=<>!*+?^-]/gy;
	while (tokens.lastIndex < source.length) {
		const start = tokens.lastIndex;
		const match = tokens.exec(source);
		if (!match) {
			throw new SeqlSyntaxError(source, start, source[start] === '"' ? 'Unterminated string' : 'Unexpected character');
		}
		const text = match[0];
		if (/\s/.test(text[0])) continue;
		if (text[0] === '"') {
			yield { kind: 'string', text: text.slice(1, -1).replace(/\\([\s\S])/g, '$1'), start };
		} else if (/^[A-Za-z_]/.test(text)) {
			yield { kind: 'label', text: text.replace(/\\([:\\])/g, '$1'), start };
		} else if (text[0] === '$') {
			yield { kind: 'variable', text: text.slice(1).replace(/^0+(?=\d)/, ''), start };
		} else {
			yield { kind: /^[0-9]/.test(text) ? 'integer' : 'symbol', text, start };
		}
	}
	yield { kind: 'end', text: '', start: source.length };
}

const comparisons = new Set<string>(['=', '!=', '<', '<=', '>', '>=']);

/** Parse Listing 1 and check bindings in written order on every OR branch. */
export function parseSeql(source: string): Pattern {
	const tokens = tokenize(source);
	let token: Token = tokens.next().value!;
	const variableOffsets = new Map<Value, number>();

	function fail(message: string, position = token.start): never {
		throw new SeqlSyntaxError(source, position, message);
	}
	function advance(): Token {
		const current = token;
		token = tokens.next().value!;
		return current;
	}
	function at(symbol: string): boolean {
		return token.kind === 'symbol' && token.text === symbol;
	}
	function take(symbol: string): boolean {
		if (!at(symbol)) return false;
		advance();
		return true;
	}
	function expect(symbol: string) {
		if (!take(symbol)) fail(`Expected '${symbol}'`);
	}
	function constraint(): Constraint {
		if (token.kind !== 'label') fail('Expected attribute name');
		const name = advance().text;
		const comparison = advance();
		if (comparison.kind !== 'symbol' || !comparisons.has(comparison.text)) {
			fail('Expected comparison operator', comparison.start);
		}
		const operator = comparison.text as Operator;
		const rhs = advance();
		if (rhs.kind === 'string') return { name, operator, value: { kind: 'literal', text: rhs.text } };
		if (rhs.kind !== 'variable') fail('Expected quoted literal or variable', rhs.start);
		const value: Value = { kind: 'variable', name: rhs.text };
		variableOffsets.set(value, rhs.start);
		if (at('+') || at('-')) {
			const sign = advance().text;
			const amount = advance();
			if (amount.kind !== 'integer') fail('Expected unsigned integer offset', amount.start);
			value.offset = sign + amount.text;
		}
		return { name, operator, value };
	}
	function element(): Pattern {
		const forbidden = take('!') || take('^');
		let body: Pattern;
		if (take('(')) {
			body = choice();
			expect(')');
		} else {
			if (token.kind !== 'label' && token.kind !== 'string') fail('Expected activity or group');
			const label = advance().text;
			const constraints: Constraint[] = [];
			if (take('[')) {
				do { constraints.push(constraint()); } while (take(','));
				expect(']');
			}
			body = { kind: 'activity', label, constraints };
		}
		if (forbidden) body = { kind: 'forbid', body };
		if (at('*') || at('+') || at('?')) {
			const quantifier = advance().text as '*' | '+' | '?';
			body = { kind: 'repeat', body, quantifier };
		}
		return body;
	}
	function sequence(): Pattern {
		const elements = [element()];
		while (token.kind !== 'end' && !at('||') && !at(')')) elements.push(element());
		return elements.length === 1 ? elements[0] : { kind: 'sequence', elements };
	}
	function choice(): Pattern {
		const alternatives = [sequence()];
		while (take('||')) alternatives.push(sequence());
		return alternatives.length === 1 ? alternatives[0] : { kind: 'choice', alternatives };
	}

	// A choice exports only bindings guaranteed by every alternative. Quantifiers
	// are syntactically present here. Omitted bindings are resolved during matching.
	function validate(node: Pattern, bound: Set<string>): boolean {
		switch (node.kind) {
			case 'activity':
				for (const { operator, value } of node.constraints) {
					if (value.kind !== 'variable' || bound.has(value.name)) continue;
					if (operator !== '=' || value.offset !== undefined) {
						fail(`Variable $${value.name} compared before binding`, variableOffsets.get(value));
					}
					bound.add(value.name);
				}
				return true;
			case 'forbid':
				return false;
			case 'repeat':
				return validate(node.body, bound);
			case 'sequence': {
				let anchored = false;
				for (const child of node.elements) {
					if (validate(child, bound)) anchored = true;
				}
				return anchored;
			}
			case 'choice': {
				const branches = node.alternatives.map(child => {
					const names = new Set(bound);
					return { names, anchored: validate(child, names) };
				});
				for (const name of branches[0].names) {
					if (branches.every(branch => branch.names.has(name))) bound.add(name);
				}
				return branches.every(branch => branch.anchored);
			}
		}
	}

	const pattern = choice();
	if (token.kind !== 'end') fail('Unexpected token');
	if (!validate(pattern, new Set())) fail('Every branch needs a positive activity');
	return pattern;
}
