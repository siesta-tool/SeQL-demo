export type LogEvent = Record<string, string> & { activity: string; position: string; trace_id: string };

export function parseLog(csv: string): Map<string, LogEvent[]> {
	const source = csv.replace(/^\uFEFF/, '');
	// A quoted field may contain delimiters, newlines and doubled quotes.
	// Sticky matching consumes a whole field and its delimiter or fails at that field.
	const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|[\r\n]|$)/gy;
	let header: string[] | undefined;
	let values: string[] = [];
	let record = 1;
	const groups = new Map<string, Map<number, LogEvent>>();

	function addRow() {
		if (!header) {
			header = values.map(value => value.trim());
			if (header.includes('') || new Set(header).size !== header.length) {
				throw new Error('Each CSV column needs a unique, nonempty name.');
			}
			for (const name of ['trace_id', 'position', 'activity']) {
				if (!header.includes(name)) throw new Error(`The CSV header is missing "${name}".`);
			}
			return;
		}
		if (values.length !== header.length) {
			throw new Error(`Record ${record} has ${values.length} fields. Expected ${header.length}.`);
		}
		const event = Object.fromEntries(header.map((name, i) => [name, values[i]])) as LogEvent;
		if (!event.trace_id.trim() || !event.activity.trim()) {
			throw new Error(`Record ${record} needs a trace_id and an activity.`);
		}
		const position = Number(event.position);
		if (!/^\d+$/.test(event.position) || !Number.isSafeInteger(position)) {
			throw new Error(`Record ${record} needs a nonnegative integer position.`);
		}
		let trace = groups.get(event.trace_id);
		if (!trace) {
			trace = new Map();
			groups.set(event.trace_id, trace);
		}
		if (trace.has(position)) throw new Error(`Record ${record} repeats position ${position} in ${event.trace_id}.`);
		trace.set(position, event);
	}

	while (true) {
		const match = field.exec(source);
		if (!match) throw new Error(`Invalid quoting in CSV record ${record}, field ${values.length + 1}.`);
		const [, quoted, plain, delimiter] = match;
		values.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
		if (delimiter === ',') continue;
		if (values.length > 1 || quoted !== undefined || plain !== '') addRow();
		if (delimiter === '') break;
		record++;
		values = [];
	}
	if (!header) throw new Error('Enter a CSV log with a header row.');
	return new Map(Array.from(groups, ([id, trace]) => [
		id, [...trace.values()].sort((a, b) => Number(a.position) - Number(b.position))
	]));
}
