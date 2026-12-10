# SeQL101

The TypeScript library parses SeQL patterns and matches them against JavaScript event sequences. Run the tests with `npm test` on Node.js 24.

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

Both matchers accept a pattern string or the AST returned by `parseSeql`. Each call searches one iterable in iteration order. Matches can skip events and overlap. `findSeqlMatches` returns distinct zero-based position lists in lexicographic order. Repetitions can yield exponentially many lists. Use `matchesSeql` when you only need to know whether a trace matches.

By default, the activity label comes from `event.activity` and annotations read own properties of the event. For nested data or different field names, pass accessors as the third argument.

```ts
matchesSeql('A[amount>="100"]', [{ type: 'A', data: { amount: 125 } }], {
	activity: event => event.type,
	attribute: (event, name) => Reflect.get(event.data, name)
});
```

An absent or `undefined` attribute fails every constraint, including a binding or `!=`. Numeric comparisons accept finite numbers, bigints, and decimal strings. Integral strings and integer offsets retain bigint precision. Fractional and scientific notation use JavaScript number precision. Other values compare by strict equality or lexicographically by their string representations.

The matcher evaluates the AST directly over the supplied events. It supports `?`, repeated groups and nested exclusions. Each match must select at least one event. As in the paper’s reference implementation, an annotation on a forbidden activity is retained in the AST and the exclusion checks the label alone. Parse errors throw `SeqlSyntaxError` with a zero-based source offset and one-based line and column. The grammar and matching rules are in the SeQL paper, kept locally in `spec/`.

## Creating a project

If you're seeing this, you've probably already done this step. Congrats!

```sh
# create a new project
npx sv create my-app
```

To recreate this project with the same configuration:

```sh
# recreate this project
npx sv@1.9.0 create --template minimal --types ts --add devtools="plugins:rolldown,vite,vitest" sveltekit-adapter="adapter:auto" ai-tools="ide:cursor,claude-code,vscode+delivery:plugin+tools:mcp,svelte-code-writer,svelte-core-bestpractices,svelte-file-editor+mcpSetup:local+agentsMd:yes+optInSkills:none" --install npm .
```

## Adding features

Add features to your project with `sv add`:

```sh
npx sv add
```

For example, to add Tailwind CSS:

```sh
npx sv add tailwindcss
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```sh
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.
