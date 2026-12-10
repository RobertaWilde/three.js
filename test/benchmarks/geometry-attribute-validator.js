import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

import { BufferGeometry } from '../../src/core/BufferGeometry.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
import { BufferGeometryLoader } from '../../src/loaders/BufferGeometryLoader.js';
import { GeometryAttributeValidator } from '../../src/loaders/GeometryAttributeValidator.js';

const vertexCount = Number( process.env.GEO_VALIDATOR_BENCH_VERTICES || 50000 );
const iterations = Number( process.env.GEO_VALIDATOR_BENCH_ITERATIONS || 100 );
const gateRatio = Number( process.env.GEO_VALIDATOR_BENCH_MAX_RATIO || 1.1 );

function createMeshGeometry( count ) {

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( count * 3 ), 3 ) );
	geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( count * 3 ), 3 ) );
	geometry.setAttribute( 'uv', new BufferAttribute( new Float32Array( count * 2 ), 2 ) );
	return geometry;

}

function median( values ) {

	const sorted = [ ...values ].sort( ( a, b ) => a - b );
	const middle = Math.floor( sorted.length / 2 );
	return sorted.length % 2 === 0 ? ( sorted[ middle - 1 ] + sorted[ middle ] ) / 2 : sorted[ middle ];

}

function measure( callback ) {

	const start = performance.now();
	callback();
	return performance.now() - start;

}

const json = createMeshGeometry( vertexCount ).toJSON();
const legacyLoader = new BufferGeometryLoader();
const validatedLoader = new BufferGeometryLoader().setGeometryValidation( {} );

for ( let i = 0; i < 3; i ++ ) {

	legacyLoader.parse( json );
	validatedLoader.parse( json );

}

const legacySamples = [];
const validatedSamples = [];

for ( let i = 0; i < iterations; i ++ ) {

	if ( i % 2 === 0 ) {

		legacySamples.push( measure( () => legacyLoader.parse( json ) ) );
		validatedSamples.push( measure( () => validatedLoader.parse( json ) ) );

	} else {

		validatedSamples.push( measure( () => validatedLoader.parse( json ) ) );
		legacySamples.push( measure( () => legacyLoader.parse( json ) ) );

	}

}

const legacyMedianMs = median( legacySamples );
const validatedMedianMs = median( validatedSamples );
const parseRatio = validatedMedianMs / legacyMedianMs;

const largeGeometry = createMeshGeometry( 1_000_000 );
const validator = new GeometryAttributeValidator();
assert.ok( validator.validate( largeGeometry ).valid, 'million-vertex benchmark geometry is valid' );

for ( let i = 0; i < 100; i ++ ) validator.validate( largeGeometry );

const metadataSamples = [];
for ( let i = 0; i < 1000; i ++ ) {

	metadataSamples.push( measure( () => validator.validate( largeGeometry ) ) * 1e6 );

}

const metadataMedianNs = median( metadataSamples );

console.log( `geometry_vertices=${ vertexCount }` );
console.log( `parse_iterations=${ iterations }` );
console.log( `legacy_parse_median_ms=${ legacyMedianMs.toFixed( 3 ) }` );
console.log( `validated_parse_median_ms=${ validatedMedianMs.toFixed( 3 ) }` );
console.log( `parse_overhead_ratio=${ parseRatio.toFixed( 4 ) }` );
console.log( `metadata_check_1m_vertices_median_ns=${ metadataMedianNs.toFixed( 1 ) }` );
console.log( `ratio_gate=${ gateRatio.toFixed( 2 ) } result=${ parseRatio <= gateRatio ? 'PASS' : 'FAIL' }` );

assert.ok( parseRatio <= gateRatio, `validation parse overhead ratio ${ parseRatio.toFixed( 4 ) } exceeds ${ gateRatio }` );
