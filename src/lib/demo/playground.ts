import { parseSeql, findSeqlMatches } from '../index.ts';
import { parseLog, type LogEvent } from './log.ts';

export const examples = [
	{ name: 'Sequence', query: 'A C' },
	{ name: 'Exclude B between A and C', query: 'A !B C' },
	{ name: 'Either C or D', query: 'A (C || D)' },
	{ name: 'One or more Bs', query: 'A B+ C' },
	{ name: 'Optional B', query: 'A B? C' },
	{ name: 'Filter by cost', query: 'B[cost>="7.5"]' },
	{ name: 'Same resource', query: 'A[resource=$1] B[resource=$1]' },
	{ name: 'Cost increases by two', query: 'A[cost=$1] B[cost=$1+2]' }
];

export interface DisplayTrace {
	id: string;
	events: Pick<LogEvent, 'position' | 'activity'>[];
}

export interface TraceMatches {
	positions: string[][];
	selected: Set<string>;
}

export interface DemoRequest {
	query: string;
	log?: { csv: string; publishTraces: boolean };
}

export type DemoUpdate =
	| { type: 'traces'; traces: DisplayTrace[] }
	| { type: 'matches'; matches: Map<string, TraceMatches> | undefined }
	| { type: 'error'; field: 'csv' | 'query'; error: string };

/** Each worker owns a parsed log. Subsequent queries publish only match annotations. */
export function createLogEvaluator() {
	let log: Map<string, LogEvent[]> | undefined;
	let csvError = '';
	return (request: DemoRequest, publish: (update: DemoUpdate) => void) => {
		if (request.log) {
			try {
				log = parseLog(request.log.csv);
			} catch (error) {
				log = undefined;
				csvError = (error as Error).message;
			}
		}
		if (!log) {
			publish({ type: 'error', field: 'csv', error: csvError });
			return;
		}
		if (request.log?.publishTraces) {
			publish({ type: 'traces', traces: Array.from(log, ([id, events]) => ({
				id, events: events.map(({ position, activity }) => ({ position, activity }))
			})) });
		}

		if (!request.query.trim()) {
			publish({ type: 'matches', matches: undefined });
			return;
		}
		try {
			const pattern = parseSeql(request.query);
			const matches = new Map<string, TraceMatches>();
			for (const [id, events] of log) {
				const indices = findSeqlMatches(pattern, events);
				if (!indices.length) continue;
				const positions = indices.map(match => match.map(i => events[i].position));
				matches.set(id, { positions, selected: new Set(positions.flat()) });
			}
			publish({ type: 'matches', matches });
		} catch (error) {
			publish({ type: 'error', field: 'query', error: (error as Error).message });
		}
	};
}
