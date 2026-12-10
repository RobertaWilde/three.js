import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';

const workerCount = Number( process.env.GEO_CONCURRENCY_WORKERS || 4 );
const iterations = Number( process.env.GEO_CONCURRENCY_ITERATIONS || 20000 );
const vertexCount = Number( process.env.GEO_CONCURRENCY_VERTICES || 200000 );
const useSharedArrayBuffer = process.env.GEO_CONCURRENCY_SHARED !== '0';
const sharedBuffer = useSharedArrayBuffer ? new SharedArrayBuffer( vertexCount * 8 * 4 ) : null;
const startedAt = performance.now();

function runWorker( workerId ) {

	const worker = new Worker( new URL( './geometry-attribute-validator.worker.js', import.meta.url ), {
		workerData: { workerId, iterations, vertexCount, sharedBuffer }
	} );

	return new Promise( ( resolve, reject ) => {

		worker.once( 'message', ( message ) => resolve( message ) );
		worker.once( 'error', reject );
		worker.once( 'exit', ( code ) => {

			if ( code !== 0 ) reject( new Error( `Validator worker ${ workerId } exited with code ${ code }` ) );

		} );

	} );

}

const messages = await Promise.all(
	Array.from( { length: workerCount }, ( _, workerId ) => runWorker( workerId ) )
);

const elapsedMs = performance.now() - startedAt;

assert.equal( messages.length, workerCount, 'every worker reports completion' );

for ( const message of messages ) {

	assert.deepEqual( message, { workerId: message.workerId, iterations, vertexCount, ok: true } );

}

console.log( JSON.stringify( {
	workerCount,
	iterationsPerWorker: iterations,
	vertexCount,
	sharedArrayBuffer: useSharedArrayBuffer,
	totalChecks: workerCount * iterations,
	elapsedMs: Number( elapsedMs.toFixed( 2 ) ),
	result: 'PASS'
} ) );
