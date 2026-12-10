import { parentPort, workerData } from 'node:worker_threads';

import { BufferGeometry } from '../../src/core/BufferGeometry.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
import { validateGeometryAttributes } from '../../src/loaders/GeometryAttributeValidator.js';

const { workerId, iterations, vertexCount, sharedBuffer } = workerData;

function createGeometry() {

	const geometry = new BufferGeometry();

	if ( sharedBuffer !== null ) {

		geometry.setAttribute( 'position', new BufferAttribute(
			new Float32Array( sharedBuffer, 0, vertexCount * 3 ), 3
		) );
		geometry.setAttribute( 'normal', new BufferAttribute(
			new Float32Array( sharedBuffer, vertexCount * 3 * 4, vertexCount * 3 ), 3
		) );
		geometry.setAttribute( 'uv', new BufferAttribute(
			new Float32Array( sharedBuffer, vertexCount * 6 * 4, vertexCount * 2 ), 2
		) );

	} else {

		geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( vertexCount * 3 ), 3 ) );
		geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( vertexCount * 3 ), 3 ) );
		geometry.setAttribute( 'uv', new BufferAttribute( new Float32Array( vertexCount * 2 ), 2 ) );

	}

	return geometry;

}

const geometry = createGeometry();

for ( let iteration = 0; iteration < iterations; iteration ++ ) {

	const result = validateGeometryAttributes( geometry );

	if ( ! result.valid || result.status !== 'complete' ) {

		throw new Error( `Geometry validator worker ${ workerId } failed at iteration ${ iteration }: ${ result.message }` );

	}

}

parentPort.postMessage( { workerId, iterations, vertexCount, ok: true } );
