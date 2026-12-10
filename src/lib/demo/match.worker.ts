import { createLogEvaluator, type DemoRequest } from './playground.ts';

const evaluate = createLogEvaluator();
self.onmessage = (event: MessageEvent<DemoRequest>) => {
	evaluate(event.data, update => self.postMessage(update));
};
