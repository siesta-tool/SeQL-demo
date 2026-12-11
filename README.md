# SeQL101
## This library is in BETA


The TypeScript library parses SeQL patterns and matches them against JavaScript event sequences.

```ts
import { parseSeql, findSeqlMatches, matchesSeql } from '#lib';

const query = parseSeql('Triage[nurse=$1] !Readmission Lab_Order[nurse=$1] Discharge');
const trace = [
	{ activity: 'Triage', nurse: 'Jo' },
	{ activity: 'Medication' },
	{ activity: 'Lab_Order', nurse: 'Jo' },
	{ activity: 'Discharge' }
];

matchesSeql(query, trace);     // true
findSeqlMatches(query, trace); // [[0, 2, 3]]
```

