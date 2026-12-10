import { parentPort, workerData } from 'node:worker_threads';
import { validateGeometryAttributes } from '../../src/loaders/GeometryAttributeValidator.js';
import { BufferGeometry } from '../../src/core/BufferGeometry.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';

const { workerId, iterations, vertexCount, sharedBuffer } = workerData;
const bytesPerVertex = (3 + 3 + 2) * 4;
const shared = sharedBuffer === null ? null : new Float32Array( sharedBuffer );

function makeGeometry() {
	if ( shared !== null ) {
		const position = new BufferAttribute( new Float32Array( sharedBuffer, 0, vertexCount * 3 ), 3 );
		const normal = new BufferAttribute( new Float32Array( sharedBuffer, vertexCount * 3 * 4, vertexCount * 3 ), 3 );
		const uv = new BufferAttribute( new Float32Array( sharedBuffer, ( vertexCount * 6 ) * 4, vertexCount * 2 ), 2 );
		const geometry = new BufferGeometry();
		geometry.setAttribute( 'position', position );
		geometry.setAttribute( 'normal', normal );
		geometry.setAttribute( 'uv', uv );
		return geometry;
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( vertexCount * 3 ), 3 ) );
	geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( vertexCount * 3 ), 3 ) );
	geometry.setAttribute( 'uv', new BufferAttribute( new Float32Array( vertexCount * 2 ), 2 ) );
	return geometry;
}

const geometry = makeGeometry();
for ( let i = 0; i < iterations; i ++ ) {
	const result = validateGeometryAttributes( geometry );
	if ( ! result.valid || result.status !== 'complete' ) {
		throw new Error( `worker ${ workerId } validation failed at ${ i }: ${ result.message }` );
	}
}
parentPort.postMessage( { workerId, iterations, vertexCount, ok: true } );
