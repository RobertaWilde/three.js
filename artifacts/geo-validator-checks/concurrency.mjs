import { Worker } from 'node:worker_threads';
import assert from 'node:assert/strict';

const workerCount = 4;
const iterations = Number( process.env.GEO_CONCURRENCY_ITERATIONS || 20000 );
const vertexCount = Number( process.env.GEO_CONCURRENCY_VERTICES || 200000 );
const useShared = process.env.GEO_CONCURRENCY_SHARED !== '0';
const sharedBuffer = useShared ? new SharedArrayBuffer( vertexCount * 8 * 4 ) : null;
const workers = [];
const messages = [];
const started = performance.now();

for ( let workerId = 0; workerId < workerCount; workerId ++ ) {
	const worker = new Worker( new URL( './worker.mjs', import.meta.url ), {
		workerData: { workerId, iterations, vertexCount, sharedBuffer }
	} );
	workers.push( worker );
	worker.on( 'message', message => messages.push( message ) );
	worker.on( 'error', error => { throw error; } );
	worker.on( 'exit', code => { if ( code !== 0 ) throw new Error( `worker ${ workerId } exited ${ code }` ); } );
}

await Promise.all( workers.map( worker => new Promise( ( resolve, reject ) => {
	worker.once( 'exit', resolve );
	worker.once( 'error', reject );
} ) ) );

const elapsed = performance.now() - started;
assert.equal( messages.length, workerCount, 'each worker reports completion' );
for ( const message of messages ) assert.deepEqual( message, { workerId: message.workerId, iterations, vertexCount, ok: true } );
console.log( JSON.stringify( { workerCount, iterationsPerWorker: iterations, vertexCount, sharedArrayBuffer: useShared, totalChecks: workerCount * iterations, elapsedMs: Number( elapsed.toFixed( 2 ) ), result: 'PASS' } ) );
