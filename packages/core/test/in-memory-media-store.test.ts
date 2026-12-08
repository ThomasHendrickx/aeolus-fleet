import { createInMemoryMediaStore } from './support/in-memory-media-store.js';
import { describeMediaStore } from './support/media-store-contract.js';

describeMediaStore('the in-memory media store', () => Promise.resolve(createInMemoryMediaStore()));
