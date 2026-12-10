import { parseSeql, type Activity, type Constraint, type Operator, type Pattern } from './parser.ts';

export interface TraceOptions<T extends object> {
	/** Defaults to the event's own "activity" property. */
	activity?: (event: T) => string;
	/** Defaults to the named own property. Return undefined for a missing attribute. */
	attribute?: (event: T, name: string) => unknown;
}

type Step =
	| { kind: 'accept' }
	| { kind: 'split'; next: number[] }
	| { kind: 'event'; activity: Activity; next: number }
	| { kind: 'gap'; labels: Set<string>; next: number };

function collectForbidden(node: Pattern, labels: Set<string>) {
	switch (node.kind) {
		case 'activity': labels.add(node.label); break;
		case 'choice': node.alternatives.forEach(child => collectForbidden(child, labels)); break;
		case 'sequence': node.elements.forEach(child => collectForbidden(child, labels)); break;
		default: collectForbidden(node.body, labels);
	}
}

// Compile the AST to a small nondeterministic automaton. Each subtree leads
// into its continuation, so nested choices share their entire suffix.
function compile(pattern: Pattern) {
	const steps: Step[] = [{ kind: 'accept' }];
	const constraintIds = new Map<Constraint, number>();
	function add(step: Step) {
		return steps.push(step) - 1;
	}
	function build(node: Pattern, next: number): number {
		switch (node.kind) {
			case 'activity':
				for (const c of node.constraints) constraintIds.set(c, constraintIds.size);
				return add({ kind: 'event', activity: node, next });
			case 'forbid': {
				const labels = new Set<string>();
				collectForbidden(node.body, labels);
				return add({ kind: 'gap', labels, next });
			}
			case 'sequence':
				return node.elements.reduceRight((tail, child) => build(child, tail), next);
			case 'choice':
				return add({ kind: 'split', next: node.alternatives.map(child => build(child, next)) });
			case 'repeat': {
				// Section VIII: a postfix on a forbidden marker never relaxes the exclusion.
				if (node.body.kind === 'forbid') return build(node.body, next);
				const exits = [next];
				const split = add({ kind: 'split', next: exits });
				const body = build(node.body, node.quantifier === '?' ? next : split);
				exits.push(body);
				return node.quantifier === '+' ? body : split;
			}
		}
	}
	return { start: build(pattern, 0), steps, constraintIds };
}

function numeric(value: unknown): number | bigint | undefined {
	if (typeof value === 'bigint') return value;
	if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
	if (typeof value !== 'string') return undefined;
	const text = value.trim();
	if (/^[+-]?\d+(?:\.0*)?$/.test(text)) return BigInt(text.split('.')[0]);
	if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return undefined;
	const result = Number(text);
	return Number.isFinite(result) ? result : undefined;
}

function compare(left: unknown, operator: Operator, right: unknown, offset?: string): boolean {
	const a = numeric(left);
	let b = numeric(right);
	if (offset !== undefined) {
		if (a === undefined || b === undefined) return false;
		if (typeof b === 'bigint' || Number.isInteger(b)) b = BigInt(b) + BigInt(offset);
		else b += Number(offset);
	}
	const rhs = b;
	const numbers = a !== undefined && rhs !== undefined;
	if (operator === '=' || operator === '!=') {
		const equal = numbers ? !(a < rhs || a > rhs) : left === right;
		return operator === '=' ? equal : !equal;
	}
	const x = numbers ? a : String(left);
	const y = numbers ? rhs : String(right);
	switch (operator) {
		case '<': return x < y;
		case '<=': return x <= y;
		case '>': return x > y;
		case '>=': return x >= y;
	}
}

function ownProperty(event: object, key: string): unknown {
	return Object.prototype.hasOwnProperty.call(event, key) ? (event as Record<string, unknown>)[key] : undefined;
}

interface Binding {
	value: unknown;
	origin: number;
	position: number;
}
type Bindings = ReadonlyMap<string, Binding>;

function checkConstraints<T extends object>(
	activity: Activity, event: T, position: number, bindings: Bindings,
	ids: Map<Constraint, number>, attribute: (event: T, key: string) => unknown
): Bindings | undefined {
	let result = bindings;
	for (const constraint of activity.constraints) {
		const { name, operator, value } = constraint;
		const actual = attribute(event, name);
		if (actual === undefined) return undefined;
		if (value.kind === 'literal') {
			if (!compare(actual, operator, value.text)) return undefined;
			continue;
		}
		const origin = ids.get(constraint)!;
		const binding = result.get(value.name);
		if (!binding) {
			if (operator !== '=' || value.offset !== undefined) return undefined;
			result = new Map(result).set(value.name, { value: actual, origin, position });
		} else if (origin !== binding.origin && !compare(actual, operator, binding.value, value.offset)) {
			return undefined;
		}
	}
	return result;
}

interface State {
	pc: number;
	bindings: Bindings;
	gaps: number[];
	anchored: boolean;
	positions: number[];
}

function stateKey(state: State) {
	// A binding's source occurrence and trace index identify its value even for
	// JS objects, BigInts and strings containing delimiters.
	const origins = Array.from(state.bindings.values(), b => [b.origin, b.position]);
	return JSON.stringify([state.pc, state.gaps, state.anchored, origins, state.positions]);
}

function* evaluate<T extends object>(
	pattern: string | Pattern, trace: Iterable<T>, options: TraceOptions<T>, capture: boolean
): Generator<number[]> {
	const { start, steps, constraintIds } = compile(typeof pattern === 'string' ? parseSeql(pattern) : pattern);
	const attribute = options.attribute ?? ownProperty;
	const activity = options.activity ?? ((event: T) => ownProperty(event, 'activity'));
	type Frontier = Map<string, State>;

	// Resolve every non-consuming transition before inspecting the next event.
	// Memoisation also terminates epsilon cycles such as (A?)*.
	function expand(seeds: State[]): Frontier {
		const seen = new Set<string>();
		const ready: Frontier = new Map();
		while (seeds.length) {
			const state = seeds.pop()!;
			const key = stateKey(state);
			if (seen.has(key)) continue;
			seen.add(key);
			const step = steps[state.pc];
			switch (step.kind) {
				case 'split':
					for (const pc of step.next) seeds.push({ ...state, pc });
					break;
				case 'gap': {
					const gaps = state.gaps.includes(state.pc) ? state.gaps :
						[...state.gaps, state.pc].sort((a, b) => a - b);
					seeds.push({ ...state, gaps, pc: step.next });
					break;
				}
				default:
					if (step.kind === 'event' || state.anchored) ready.set(key, state);
			}
		}
		return ready;
	}

	let frontier = expand([{ pc: start, bindings: new Map(), gaps: [], anchored: false, positions: [] }]);
	let position = 0;
	for (const event of trace) {
		const label = activity(event);
		const next: Frontier = new Map();
		const consumed: State[] = [];
		for (const [key, state] of frontier) {
			const step = steps[state.pc];
			if (step.kind === 'event' && label === step.activity.label) {
				const bindings = checkConstraints(step.activity, event, position, state.bindings, constraintIds, attribute);
				if (bindings) consumed.push({
					pc: step.next, bindings, gaps: [], anchored: true,
					positions: capture ? [...state.positions, position] : state.positions
				});
			}
			// A forbidden label may be the selected endpoint. It only prevents
			// skipping that event on the way to a later endpoint.
			const forbidden = state.gaps.some(pc => {
				const gap = steps[pc];
				return gap.kind === 'gap' && typeof label === 'string' && gap.labels.has(label);
			});
			if (!forbidden) next.set(key, state);
		}
		for (const [key, state] of expand(consumed)) {
			if (steps[state.pc].kind === 'accept' && state.gaps.length === 0) yield state.positions;
			else next.set(key, state);
		}
		frontier = next;
		if (!frontier.size) return;
		position++;
	}
	for (const state of frontier.values()) {
		if (steps[state.pc].kind === 'accept') yield state.positions;
	}
}

/** Whether any anchored subsequence matches. Can finish before the iterable ends. */
export function matchesSeql<T extends object>(
	pattern: string | Pattern, trace: Iterable<T>, options: TraceOptions<T> = {}
): boolean {
	const results = evaluate(pattern, trace, options, false);
	try {
		return !results.next().done;
	} finally {
		results.return(undefined);
	}
}

/** All distinct matching position lists, sorted lexicographically by zero-based index. */
export function findSeqlMatches<T extends object>(
	pattern: string | Pattern, trace: Iterable<T>, options: TraceOptions<T> = {}
): number[][] {
	const unique = new Map<string, number[]>();
	for (const positions of evaluate(pattern, trace, options, true)) unique.set(positions.join(','), positions);
	return [...unique.values()].sort((a, b) => {
		for (let i = 0; i < Math.min(a.length, b.length); i++) {
			if (a[i] !== b[i]) return a[i] - b[i];
		}
		return a.length - b.length;
	});
}
