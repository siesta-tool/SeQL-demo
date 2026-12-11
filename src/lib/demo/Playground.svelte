<script lang="ts">
	import { onMount } from 'svelte';
	import '@fontsource/roboto/latin-400.css';
	import '@fontsource/roboto/latin-500.css';
	import '@fontsource/roboto/latin-700.css';
	import '@fontsource/material-icons-outlined/400.css';
	import defaultLog from '#lib/demo/example.csv?raw';
	import { examples, type DemoRequest, type DemoUpdate, type DisplayTrace, type TraceMatches } from '#lib/demo/playground.ts';

	let { material2 = false }: { material2?: boolean } = $props();

	let csv = $state(defaultLog);
	let query = $state(examples[0].query);
	let fileError = $state('');
	let fileRevision = 0;

	let traces = $state.raw<DisplayTrace[]>();
	let matches = $state.raw<Map<string, TraceMatches>>();
	let queryError = $state('');
	let csvError = $state('');
	let busy = $state(false);
	let displayedCsv: string | undefined;
	let worker: Worker | undefined;

	function evaluate(logChanged = false) {
		// Interrupt an unfinished search. An idle worker can reuse its parsed log.
		if (busy) {
			worker?.terminate();
			worker = undefined;
		}
		const loadLog = logChanged || !worker;
		const job = worker ??= new Worker(new URL('./match.worker.ts', import.meta.url), { type: 'module' });
		busy = true;

		job.onmessage = ({ data }: MessageEvent<DemoUpdate>) => {
			if (worker !== job) return;
			if (data.type === 'traces') {
				traces = data.traces;
				displayedCsv = csv;
				matches = undefined;
				csvError = '';
				return;
			}

			busy = false;
			matches = data.type === 'matches' ? data.matches : undefined;
			queryError = data.type === 'error' && data.field === 'query' ? data.error : '';
			csvError = data.type === 'error' && data.field === 'csv' ? data.error : '';
			if (csvError) {
				traces = [];
				displayedCsv = undefined;
			}
		};
		job.onerror = () => {
			if (worker !== job) return;
			job.terminate();
			worker = undefined;
			busy = false;
			matches = undefined;
			if (displayedCsv === csv) {
				queryError = 'Could not evaluate this query.';
			} else {
				csvError = 'Could not read the CSV log.';
				traces = [];
				displayedCsv = undefined;
			}
		};

		const request: DemoRequest = { query };
		if (loadLog) request.log = { csv, publishTraces: csv !== displayedCsv };
		job.postMessage(request);
	}

	onMount(() => {
		evaluate();
		return () => worker?.terminate();
	});

	function setQuery(text: string) {
		query = text;
		evaluate();
	}

	function setLog(text: string) {
		fileRevision++;
		fileError = '';
		csv = text;
		evaluate(true);
	}

	async function openFile(input: HTMLInputElement) {
		const file = input.files?.[0];
		if (!file) return;
		input.value = '';
		const revision = ++fileRevision;
		try {
			const text = await file.text();
			if (revision === fileRevision) setLog(text);
		} catch {
			if (revision === fileRevision) fileError = `Could not read ${file.name}.`;
		}
	}
</script>

<svelte:head>
	<title>Query playground · SeQL101</title>
	<meta name="theme-color" content={material2 ? '#6200ee' : '#302544'} />
</svelte:head>

{#snippet icon(name: string)}
	<span class="icon" aria-hidden="true">{name}</span>
{/snippet}

<div class={material2 ? 'material2' : undefined}>
	<header class="app-bar">
		<div class="bar-content">
			<a class="brand" href="#main" aria-label="SeQL101 playground">
				<span class="brand-mark">{@render icon('account_tree')}</span>
				<span>SeQL<span class="brand-number">101</span></span>
			</a>
			{#if import.meta.env.LANGUAGE_SPEC_URL}
				<a class="reference" href={import.meta.env.LANGUAGE_SPEC_URL} target="_blank" rel="noreferrer">
					{@render icon('menu_book')} Language spec {@render icon('north_east')}
				</a>
			{/if}
		</div>
	</header>

	<main id="main">
		<div class="intro">
			<h1>Query playground</h1>
			<p>Edit a SeQL pattern or CSV log to see where each trace matches.</p>
		</div>

		<div class="editors">
			<section class="card editor-card" aria-labelledby="query-heading">
				<div class="card-heading">
					<span class="tile">{@render icon('code')}</span>
					<h2 id="query-heading"><label for="query">Query editor</label></h2>
				</div>
				<div class="query-surface">
					<textarea id="query" rows="3" spellcheck="false" autocapitalize="off"
						placeholder="Enter a SeQL pattern" value={query} oninput={(event) => setQuery(event.currentTarget.value)}
						aria-invalid={!!queryError}
						aria-describedby="query-error"></textarea>
				</div>
				<div class="error" id="query-error" aria-live="polite">
					{queryError}
				</div>
				<div class="select-field">
					<label for="example">Example query</label>
					<select id="example" value={examples.some(item => item.query === query) ? query : ''}
						onchange={(event) => setQuery(event.currentTarget.value)}>
						<option value="" disabled>Custom query</option>
						{#each examples as example (example.query)}
							<option value={example.query}>{example.name}</option>
						{/each}
					</select>
					{@render icon('arrow_drop_down')}
				</div>
			</section>

			<section class="card editor-card" aria-labelledby="log-heading">
				<div class="card-heading">
					<span class="tile">{@render icon('table_chart')}</span>
					<h2 id="log-heading"><label for="log">CSV event log</label></h2>
				</div>
				<textarea id="log" rows="4" wrap="off" spellcheck="false" autocapitalize="off"
					value={csv} oninput={(event) => setLog(event.currentTarget.value)}
					aria-invalid={!!csvError}
					aria-describedby="log-format log-error"></textarea>
				<p class="hint" id="log-format">Include <code>trace_id</code>, <code>position</code>, and <code>activity</code>.</p>
				<div class="actions">
					<label class="upload" for="file">
						{@render icon('file_upload')} Open CSV
						<input id="file" type="file" accept=".csv,text/csv" onchange={(event) => openFile(event.currentTarget)} />
					</label>
					<button class="restore" onclick={() => setLog(defaultLog)}>
						{@render icon('restore')} Restore example
					</button>
				</div>
				<div class="error" id="log-error" aria-live="polite">
					{#if fileError}{fileError}{/if}
					{csvError}
				</div>
			</section>
		</div>

		<section class="card results" aria-labelledby="results-heading">
			<div class="results-bar">
				<div class="card-heading">
					<span class="tile">{@render icon('timeline')}</span>
					<div>
						<h2 id="results-heading">Traces</h2>
						<p class="summary" aria-live="polite">
							{#if csvError}Fix the CSV log to see its traces.
							{:else if !traces}Reading the log…
							{:else if matches && traces.length}<strong>{matches.size} of {traces.length}</strong> traces match
							{:else if traces.length}{traces.length} {traces.length === 1 ? 'trace' : 'traces'}
							{:else}The log has a header and no events.
							{/if}
						</p>
					</div>
				</div>
				{#if traces?.length}
					<div class="legend"><span class="swatch"></span> Matched event</div>
				{/if}
			</div>
			{#if traces?.length}
				<div class="table-wrap">
					<table aria-labelledby="results-heading" aria-busy={busy}>
						<thead><tr><th scope="col">Trace</th><th scope="col">Events by position</th><th scope="col">Matching positions</th></tr></thead>
						<tbody>
							{#each traces as trace (trace.id)}
								{@const hit = matches?.get(trace.id)}
								<tr>
									<th scope="row"><span class="trace-name">{@render icon('route')}{trace.id}</span></th>
									<td><div class="chain">
										{#each trace.events as event, i (event.position)}
											{@const matched = hit?.selected.has(event.position)}
											<span class="step">
												{#if i > 0}{@render icon('arrow_right_alt')}{/if}
												<span class={['event', { matched }]}
													role={matched ? 'mark' : undefined}><small>{event.position}</small>{event.activity}</span>
											</span>
										{/each}
									</div></td>
									<td><div class="positions">
										{#each hit?.positions ?? [] as positions (positions.join(','))}
											<code>[{positions.join(', ')}]</code>
										{:else}
											<span class="no-match">{matches ? 'No match' : '—'}</span>
										{/each}
									</div></td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>
	</main>
</div>

<style>
	:global(*) { box-sizing: border-box; }
	:global(body) {
		margin: 0;
		background: #f7f6fa;
		color: #211e28;
		font-family: Roboto, Arial, sans-serif;
	}
	:global(:focus-visible) { outline: 3px solid #7960b2; outline-offset: 3px; }
	.icon {
		display: inline-block;
		font: normal 20px/1 'Material Icons Outlined';
		font-feature-settings: 'liga';
		text-transform: none;
		letter-spacing: normal;
		white-space: nowrap;
		direction: ltr;
		-webkit-font-smoothing: antialiased;
	}
	.app-bar { background: #302544; color: white; }
	.bar-content, main { width: min(1240px, calc(100% - 80px)); margin-inline: auto; }
	.bar-content { min-height: 64px; display: flex; align-items: center; justify-content: space-between; }
	.brand, .reference, .upload, .restore, .card-heading, .trace-name, .legend {
		display: inline-flex; align-items: center;
	}
	.brand { gap: 12px; font-size: 23px; font-weight: 700; letter-spacing: -.8px; color: inherit; text-decoration: none; }
	.brand-number { color: #d3baff; font-weight: 400; }
	.brand-mark, .tile { display: grid; place-items: center; border-radius: 10px; }
	.brand-mark { width: 35px; height: 35px; color: #382854; background: #d6befa; }
	.reference { display: none; min-height: 40px; gap: 9px; padding: 0 12px; border-radius: 20px; color: #f5eefc; text-decoration: none; font-size: 14px; font-weight: 500; }
	.reference:hover { background: #483a5e; }
	.reference .icon:last-child { font-size: 15px; }
	main { --primary: #65508d; --outline: #dedbe4; --muted: #625e6b; padding-block: 36px 48px; }
	.results-bar { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
	.intro { margin-bottom: 26px; }
	h1, h2, p { margin: 0; }
	h1 { font-size: clamp(32px, 3.1vw, 44px); font-weight: 500; line-height: 1.16; letter-spacing: -1.6px; }
	.intro p { margin-top: 8px; font-size: 15px; line-height: 1.5; color: var(--muted); }
	.editors { display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr); gap: 20px; }
	.card { background: white; border: 1px solid var(--outline); border-radius: 16px; box-shadow: 0 2px 6px #3025440a, 0 1px 2px #30254408; }
	.editor-card { min-width: 0; padding: 20px 24px; display: flex; flex-direction: column; }
	.card-heading { gap: 12px; }
	.editor-card .card-heading { margin-bottom: 16px; }
	.tile { height: 36px; width: 36px; flex-shrink: 0; background: #eee8f8; color: var(--primary); }
	h2 { font-size: 20px; font-weight: 500; letter-spacing: -.45px; line-height: 1.3; }
	textarea, code, .event, .trace-name { font-family: 'IBM Plex Mono', ui-monospace, 'DejaVu Sans Mono', monospace; }
	textarea { width: 100%; display: block; resize: vertical; border-radius: 8px; }
	textarea:focus-visible { outline: 2px solid #866bb9; outline-offset: 1px; }
	#query {
		padding: 14px 16px; min-height: 87px; border: 1px solid #3b304c;
		background: #30293c; color: #f2e3ff; font-size: 17px; line-height: 1.55; caret-color: #dfc5ff;
	}
	#query::placeholder { color: #c2b9cb; }
	#log { padding: 9px 12px; border: 1px solid #dbd7e2; color: #484353; background: #fbfafd; font-size: 12px; line-height: 1.55; }
	.select-field { position: relative; margin-top: auto; padding-top: 18px; }
	.select-field label { position: absolute; top: 11px; left: 10px; background: #fff; padding-inline: 5px; font-size: 12px; color: var(--muted); }
	select { width: 100%; height: 44px; padding: 0 38px 0 14px; border: 1px solid #9a92a4; border-radius: 6px; appearance: none; color: #302939; background: #fff; font: inherit; font-size: 14px; cursor: pointer; }
	.select-field .icon { position: absolute; right: 12px; bottom: 12px; pointer-events: none; color: var(--muted); }
	.hint { color: var(--muted); font-size: 12px; line-height: 1.5; margin-top: 7px; }
	.hint code { font-size: 11px; }
	.actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
	.upload, .restore { position: relative; gap: 7px; min-height: 38px; padding: 0 15px; border: 0; border-radius: 22px; cursor: pointer; font: 500 14px/1 Roboto, Arial, sans-serif; }
	.upload { color: white; background: var(--primary); overflow: hidden; }
	.upload:hover { background: #543c7d; }
	.upload:focus-within { outline: 3px solid #7960b2; outline-offset: 3px; }
	.upload input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
	.restore { color: var(--primary); background: transparent; }
	.restore:hover { background: #f2edf8; }
	.actions .icon { font-size: 18px; }
	.error { color: #a32727; font-size: 13px; line-height: 1.5; }
	.error:not(:empty) { margin-top: 8px; }
	[aria-invalid='true'] { border-color: #b3261e !important; }
	.results { margin-top: 22px; overflow: hidden; }
	.results-bar { padding: 18px 24px; }
	.summary { font-size: 13px; color: var(--muted); margin-top: 3px; }
	.summary strong { font-weight: 500; color: #3d3845; }
	.legend { gap: 7px; font-size: 12px; color: var(--muted); }
	.swatch { width: 11px; height: 11px; border: 1px solid #88b8a1; border-radius: 3px; background: #daf0e3; }
	.table-wrap { overflow-x: auto; }
	table { width: 100%; border-collapse: collapse; text-align: left; }
	thead { background: #f6f4f9; }
	th, td { padding: 12px 20px; border-top: 1px solid #ebe8ef; }
	th:first-child { padding-left: 24px; }
	thead th { font-size: 12px; line-height: 1.4; font-weight: 500; color: var(--muted); }
	tbody th { width: 21%; }
	td:last-child { width: 26%; }
	.trace-name { gap: 9px; font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
	.trace-name .icon { font-size: 17px; color: #8a8197; }
	.chain, .positions { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
	.step { display: inline-flex; align-items: center; gap: 5px; }
	.step .icon { color: #ada7b6; font-size: 16px; }
	.event { display: inline-flex; align-items: center; gap: 7px; padding: 4px 8px; border-radius: 6px; border: 1px solid #e0dce5; font-size: 13px; background: #f5f3f7; color: #4a4553; overflow-wrap: anywhere; }
	.event small { font-size: 10px; color: #696473; border-right: 1px solid #d6d1dc; padding-right: 6px; }
	.event.matched { color: #20553f; background: #e0f2e7; border-color: #b4d7c2; }
	.matched small { color: #3c674e; border-color: #b1d0bc; }
	.positions code { font-size: 12px; background: #f2edf8; color: #58417a; border-radius: 5px; padding: 4px 7px; }
	.no-match { font-size: 13px; color: #726d7b; }
	/* Material 2 shares the layout and uses its own surface, type and control treatments. */
	.material2 {
		min-height: 100vh;
		background: #fafafa;
		color: #212121;
	}
	.material2 main { --primary: #6200ee; --muted: #616161; }
	.material2 .app-bar {
		position: relative;
		background: #6200ee;
		box-shadow: 0 2px 4px -1px #0003, 0 4px 5px #00000024, 0 1px 10px #0000001f;
	}
	.material2 .brand { font-size: 20px; font-weight: 500; letter-spacing: .15px; }
	.material2 .brand-mark, .material2 .tile { border-radius: 4px; background: transparent; }
	.material2 .brand-mark, .material2 .brand-number { color: white; }
	.material2 .tile .icon { font-size: 24px; }
	.material2 h1 { font-size: 34px; font-weight: 400; letter-spacing: .25px; }
	.material2 h2 { letter-spacing: .15px; }
	.material2 .card {
		border: 0;
		border-radius: 4px;
		box-shadow: 0 2px 1px -1px #0003, 0 1px 1px #00000024, 0 1px 3px #0000001f;
	}
	.material2 textarea, .material2 select { border-radius: 4px; }
	.material2 #log { background: white; color: #333; border-color: #9e9e9e; }
	.material2 select { height: 56px; border-color: #757575; }
	.material2 .select-field .icon { bottom: 18px; }
	.material2 .upload, .material2 .restore, .material2 .reference {
		min-height: 36px;
		border-radius: 4px;
		text-transform: uppercase;
		font-size: 14px;
		font-weight: 500;
		letter-spacing: 1.25px;
	}
	.material2 .upload { box-shadow: 0 2px 2px #0003, 0 1px 5px #0000001f; }
	.material2 .upload:hover { background: #721cf0; }
	.material2 .upload:active { background: #5100c7; }
	.material2 .restore:hover { background: #6200ee0d; }
	.material2 .reference:hover { background: #ffffff24; }
	.material2 thead { background: white; }
	.material2 thead th { height: 56px; }
	.material2 th, .material2 td { border-color: #e0e0e0; }
	.material2 .event { background: #eee; border-color: transparent; border-radius: 16px; }
	.material2 .event.matched { background: #c8e6c9; color: #1b5e20; }
	.material2 .swatch { background: #c8e6c9; border-color: #81b885; }
	.material2 .positions code { background: #f3edfc; border-radius: 4px; }
	.material2 :focus-visible { outline-color: #6200ee; }
	.material2 .reference:focus-visible, .material2 .brand:focus-visible { outline-color: white; }
	@media (max-width: 600px) {
		.material2 .bar-content { min-height: 56px; }
	}
	@media (max-width: 800px) {
		.bar-content, main { width: calc(100% - 36px); }
		.editors { grid-template-columns: 1fr; gap: 16px; }
		.editor-card { padding: 18px; }
		.select-field { margin-top: 4px; }
	}
	@media (max-width: 600px) {
		main { padding-top: 24px; }
		.intro { margin-bottom: 18px; }
		.results-bar { padding: 16px; flex-wrap: wrap; gap: 10px; }
		.results { margin-top: 16px; }
		th, td { padding: 10px; }
		th:first-child { padding-left: 12px; }
		.trace-name .icon { display: none; }
		.chain { min-width: 110px; }
		.reference { padding-right: 0; }
	}
</style>
