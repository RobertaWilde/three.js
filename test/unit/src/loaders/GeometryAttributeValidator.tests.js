import {
	GeometryValidationStatus,
	GeometryAttributeValidationError,
	GeometryAttributeValidator,
	validateGeometryAttributes,
	assertValidGeometryAttributes,
	validateGeometryForLoading
} from '../../../../src/loaders/GeometryAttributeValidator.js';

import { BufferGeometry } from '../../../../src/core/BufferGeometry.js';
import { BufferAttribute } from '../../../../src/core/BufferAttribute.js';
import { InterleavedBuffer } from '../../../../src/core/InterleavedBuffer.js';
import { InterleavedBufferAttribute } from '../../../../src/core/InterleavedBufferAttribute.js';
import { BufferGeometryLoader } from '../../../../src/loaders/BufferGeometryLoader.js';
import { LoadingManager } from '../../../../src/loaders/LoadingManager.js';

function createMeshGeometry( vertexCount = 3 ) {

	const geometry = new BufferGeometry();

	geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( vertexCount * 3 ), 3 ) );
	geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( vertexCount * 3 ), 3 ) );
	geometry.setAttribute( 'uv', new BufferAttribute( new Float32Array( vertexCount * 2 ), 2 ) );

	return geometry;

}

function createClassifiedGeometry( kind ) {

	const geometry = createMeshGeometry( 4 );

	if ( kind === GeometryValidationStatus.MISSING_NORMAL ) {

		geometry.deleteAttribute( 'normal' );

	} else if ( kind === GeometryValidationStatus.MISSING_UV ) {

		geometry.deleteAttribute( 'uv' );

	} else if ( kind === GeometryValidationStatus.LENGTH_MISMATCH ) {

		geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( 3 * 3 ), 3 ) );

	}

	return geometry;

}

QUnit.module( 'Loaders', () => {

	QUnit.module( 'GeometryAttributeValidator', () => {

		QUnit.test( 'classifies complete, missing normal, missing UV, and length mismatch', ( assert ) => {

			const cases = [
				[ GeometryValidationStatus.COMPLETE, createMeshGeometry() ],
				[ GeometryValidationStatus.MISSING_NORMAL, createClassifiedGeometry( GeometryValidationStatus.MISSING_NORMAL ) ],
				[ GeometryValidationStatus.MISSING_UV, createClassifiedGeometry( GeometryValidationStatus.MISSING_UV ) ],
				[ GeometryValidationStatus.LENGTH_MISMATCH, createClassifiedGeometry( GeometryValidationStatus.LENGTH_MISMATCH ) ]
			];

			for ( const [ expectedStatus, geometry ] of cases ) {

				const result = validateGeometryAttributes( geometry );

				assert.strictEqual( result.status, expectedStatus, `status is ${ expectedStatus }` );
				assert.strictEqual( result.classification, expectedStatus, 'classification alias matches status' );
				assert.strictEqual( result.type, expectedStatus, 'type alias matches status' );
				assert.strictEqual( result.valid, expectedStatus === GeometryValidationStatus.COMPLETE, 'valid flag matches classification' );

			}

			const complete = validateGeometryAttributes( createMeshGeometry() );
			assert.strictEqual( complete.vertexCount, 3, 'derives the position vertex count' );
			assert.strictEqual( complete.issueCount, 0, 'complete geometry has no issues' );
			assert.deepEqual( complete.issues, [], 'complete geometry retains no issues' );

			const missingNormal = validateGeometryAttributes( createClassifiedGeometry( GeometryValidationStatus.MISSING_NORMAL ) );
			assert.strictEqual( missingNormal.code, 'GEOMETRY_MISSING_NORMAL', 'missing normal code is stable' );
			assert.strictEqual( missingNormal.issues[ 0 ].attribute, 'normal', 'missing normal issue names the attribute' );

			const missingUV = validateGeometryAttributes( createClassifiedGeometry( GeometryValidationStatus.MISSING_UV ) );
			assert.strictEqual( missingUV.code, 'GEOMETRY_MISSING_UV', 'missing UV code is stable' );
			assert.strictEqual( missingUV.issues[ 0 ].attribute, 'uv', 'missing UV issue names the attribute' );

			const mismatch = validateGeometryAttributes( createClassifiedGeometry( GeometryValidationStatus.LENGTH_MISMATCH ) );
			assert.strictEqual( mismatch.code, 'GEOMETRY_ATTRIBUTE_LENGTH_MISMATCH', 'length mismatch code is stable' );
			assert.strictEqual( mismatch.issues[ 0 ].expectedCount, 4, 'reports expected count' );
			assert.strictEqual( mismatch.issues[ 0 ].actualCount, 3, 'reports actual count' );

		} );

		QUnit.test( 'supports reusable validator instances and throwing assertions', ( assert ) => {

			const validator = new GeometryAttributeValidator();

			assert.ok( validator.validate( createMeshGeometry() ).valid, 'reusable validator accepts complete geometry' );
			assert.ok( validator.assertValid( createMeshGeometry() ).valid, 'assertValid returns the result' );

			const completeGeometry = createMeshGeometry();
			assert.strictEqual(
				validateGeometryForLoading( completeGeometry ),
				completeGeometry,
				'loading helper returns the same accepted geometry'
			);

			const invalid = createClassifiedGeometry( GeometryValidationStatus.MISSING_NORMAL );

			assert.throws(
				() => validator.assertValid( invalid ),
				GeometryAttributeValidationError,
				'assertValid throws the typed validation error'
			);

			assert.throws(
				() => assertValidGeometryAttributes( createClassifiedGeometry( GeometryValidationStatus.LENGTH_MISMATCH ) ),
				GeometryAttributeValidationError,
				'functional assertion throws the typed validation error'
			);

			try {

				assertValidGeometryAttributes( invalid );

			} catch ( error ) {

				assert.ok( error instanceof GeometryAttributeValidationError, 'caught error is typed' );
				assert.strictEqual( error.result.status, GeometryValidationStatus.MISSING_NORMAL, 'error carries the result' );

			}

		} );

		QUnit.test( 'supports loading policies and synchronous issue observers', ( assert ) => {

			const positionOnly = new BufferGeometry();
			positionOnly.setAttribute( 'position', new BufferAttribute( new Float32Array( 6 ), 3 ) );

			assert.strictEqual( validateGeometryAttributes( positionOnly ).status, GeometryValidationStatus.MISSING_NORMAL, 'default mesh policy requires normals' );

			const pointResult = validateGeometryAttributes( positionOnly, {
				requiredAttributes: [ 'position' ],
				enforceKnownItemSizes: false
			} );

			assert.ok( pointResult.valid, 'point-cloud policy can require position only' );

			const customAnchor = new BufferGeometry();
			customAnchor.setAttribute( 'positions', new BufferAttribute( new Float32Array( 6 ), 3 ) );
			customAnchor.setAttribute( 'normal', new BufferAttribute( new Float32Array( 6 ), 3 ) );
			customAnchor.setAttribute( 'uv', new BufferAttribute( new Float32Array( 4 ), 2 ) );

			const customAnchorResult = validateGeometryAttributes( customAnchor, {
				positionAttribute: 'positions'
			} );

			assert.ok( customAnchorResult.valid, 'custom position anchor aligns default required attributes' );
			assert.strictEqual( customAnchorResult.vertexCount, 2, 'custom anchor count is used' );

			const geometry = createMeshGeometry( 2 );
			const observedCodes = [];

			for ( let i = 0; i < 80; i ++ ) {

				geometry.setAttribute( `custom_mismatch_${ i }`, new BufferAttribute( new Float32Array( 3 ), 3 ) );

			}

			const result = validateGeometryAttributes( geometry, {
				maxIssues: 4,
				onIssue: ( issue ) => observedCodes.push( issue.code )
			} );

			assert.strictEqual( result.issueCount, 80, 'counts every mismatch' );
			assert.strictEqual( result.issues.length, 4, 'retains only the configured diagnostic limit' );
			assert.ok( result.truncated, 'marks truncated diagnostics' );
			assert.strictEqual( observedCodes.length, 80, 'observer receives every issue' );
			assert.ok( result.issues.every( ( issue ) => issue.code === 'GEOMETRY_ATTRIBUTE_LENGTH_MISMATCH' ), 'retained issues are mismatch diagnostics' );

			const hardCapped = validateGeometryAttributes( geometry, { maxIssues: 1000 } );
			assert.strictEqual( hardCapped.issues.length, 64, 'the retained issue cap has a hard upper bound' );
			assert.ok( hardCapped.truncated, 'hard cap still marks truncation' );

		} );

		QUnit.test( 'validates packed interleaved attributes without copying data', ( assert ) => {

			const packed = new Float32Array( 3 * 8 );
			const interleavedBuffer = new InterleavedBuffer( packed, 8 );
			const geometry = new BufferGeometry();

			geometry.setAttribute( 'position', new InterleavedBufferAttribute( interleavedBuffer, 3, 0 ) );
			geometry.setAttribute( 'normal', new InterleavedBufferAttribute( interleavedBuffer, 3, 3 ) );
			geometry.setAttribute( 'uv', new InterleavedBufferAttribute( interleavedBuffer, 2, 6 ) );

			const result = validateGeometryAttributes( geometry );

			assert.ok( result.valid, `packed interleaved layout is valid: ${ result.message }` );
			assert.strictEqual( result.vertexCount, 3, 'derives interleaved vertex count from stride' );
			assert.strictEqual( result.checkedAttributeCount, 3, 'inspects all interleaved attributes' );

			const malformed = new BufferGeometry();
			const badBuffer = new InterleavedBuffer( new Float32Array( 8 ), 4 );
			malformed.setAttribute( 'position', new InterleavedBufferAttribute( badBuffer, 3, 0 ) );
			malformed.setAttribute( 'normal', new InterleavedBufferAttribute( badBuffer, 3, 2 ) );
			malformed.setAttribute( 'uv', new InterleavedBufferAttribute( badBuffer, 2, 0 ) );

			const malformedResult = validateGeometryAttributes( malformed );
			assert.strictEqual( malformedResult.status, GeometryValidationStatus.INVALID, 'rejects attribute outside stride' );
			assert.ok( malformedResult.issues.some( ( issue ) => issue.attribute === 'normal' ), 'reports the malformed interleaved attribute' );

			const source = new Float32Array( 9 );
			const accessedProperties = [];
			const trackedArray = new Proxy( source, {
				get( target, property ) {

					accessedProperties.push( String( property ) );
					return Reflect.get( target, property );

				}
			} );

			const trackedGeometry = {
				attributes: {
					position: { itemSize: 3, array: trackedArray },
					normal: { itemSize: 3, array: new Float32Array( 9 ) },
					uv: { itemSize: 2, array: new Float32Array( 6 ) }
				}
			};

			assert.ok( validateGeometryAttributes( trackedGeometry ).valid, 'metadata-only proxy descriptor validates' );
			assert.ok(
				! accessedProperties.some( ( property ) => /^\d+$/.test( property ) ),
				'validator does not read individual vertex elements'
			);

		} );

		QUnit.test( 'does not crash on forged or hostile descriptors', ( assert ) => {

			const throwingLength = {};
			Object.defineProperty( throwingLength, 'length', {
				get() {

					throw new Error( 'forged length getter' );

				}
			} );

			const throwingItemSize = new Proxy( {}, {
				get( target, property ) {

					if ( property === 'itemSize' ) throw new Error( 'forged itemSize getter' );
					return Reflect.get( target, property );

				}
			} );

			const hostileAttributes = new Proxy( {}, {
				get( target, property ) {

					if ( property === 'position' ) throw new Error( 'forged attributes map' );
					return Reflect.get( target, property );

				}
			} );

			const hostileInputs = [
				null,
				undefined,
				{},
				{ attributes: null },
				{ attributes: {} },
				{ attributes: { position: null, normal: null, uv: null } },
				{ attributes: { position: { itemSize: 0, array: new Float32Array( 9 ) } } },
				{ attributes: { position: { itemSize: - 1, array: new Float32Array( 9 ) } } },
				{ attributes: { position: { itemSize: 1.5, array: new Float32Array( 9 ) } } },
				{ attributes: { position: { itemSize: Number.MAX_SAFE_INTEGER, array: new Float32Array( 9 ) } } },
				{ attributes: { position: { itemSize: 3, array: { length: - 1 } } } },
				{ attributes: { position: { itemSize: 3, array: { length: Infinity } } } },
				{ attributes: { position: { itemSize: 3, array: throwingLength } } },
				{ attributes: { position: throwingItemSize } },
				{ attributes: hostileAttributes },
				{ attributes: { position: { itemSize: 3, array: new Float32Array( 8 ) } } },
				{ attributes: { position: { itemSize: 3, count: 99, array: new Float32Array( 9 ) } } }
			];

			for ( const input of hostileInputs ) {

				let result;

				try {

					result = validateGeometryAttributes( input );

				} catch ( error ) {

					assert.ok( false, `validator threw for ${ String( input ) }: ${ error.message }` );
					continue;

				}

				assert.strictEqual( typeof result.valid, 'boolean', 'always returns a boolean validity flag' );
				assert.strictEqual( typeof result.status, 'string', 'always returns a status' );
				assert.ok( Array.isArray( result.issues ), 'always returns an issues array' );
				assert.ok( ! result.valid, 'hostile or incomplete fixture is rejected' );
				assert.ok( result.issueCount > 0, 'rejection is observable through issues' );

			}

		} );

		QUnit.test( 'checks very large vertex counts using metadata only', ( assert ) => {

			const vertexCount = 1_000_000;
			const geometry = new BufferGeometry();
			geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( vertexCount * 3 ), 3 ) );

			const start = performance.now();
			const result = validateGeometryAttributes( geometry, {
				requiredAttributes: [ 'position' ],
				enforceKnownItemSizes: false
			} );
			const elapsed = performance.now() - start;

			assert.ok( result.valid, 'one-million-vertex position descriptor is valid' );
			assert.strictEqual( result.vertexCount, vertexCount, 'large count is preserved exactly' );
			assert.ok( elapsed < 1000, `metadata check completes quickly (${ elapsed.toFixed( 2 ) } ms)` );

		} );

		QUnit.test( 'BufferGeometryLoader can opt into strict validation while preserving default parsing', ( assert ) => {

			const loader = new BufferGeometryLoader();

			assert.strictEqual( loader.geometryValidation, null, 'validation is disabled by default' );
			assert.strictEqual( loader.setGeometryValidation( {} ), loader, 'setter returns the loader' );

			const complete = createMeshGeometry();
			const parsedComplete = loader.parse( complete.toJSON() );

			assert.ok( parsedComplete.getAttribute( 'position' ), 'complete JSON geometry parses' );
			assert.ok( parsedComplete.getAttribute( 'normal' ), 'complete JSON geometry keeps normal' );
			assert.ok( parsedComplete.getAttribute( 'uv' ), 'complete JSON geometry keeps UV' );

			assert.throws(
				() => loader.parse( createClassifiedGeometry( GeometryValidationStatus.MISSING_NORMAL ).toJSON() ),
				GeometryAttributeValidationError,
				'loader rejects missing normals through the loader error path'
			);

			assert.throws(
				() => loader.parse( createClassifiedGeometry( GeometryValidationStatus.LENGTH_MISMATCH ).toJSON() ),
				GeometryAttributeValidationError,
				'loader rejects length mismatches'
			);

			loader.setGeometryValidation( false );

			const legacyGeometry = new BufferGeometry();
			legacyGeometry.setAttribute( 'attribute', new BufferAttribute( new Float32Array( 6 ), 2 ) );
			const parsedLegacy = loader.parse( legacyGeometry.toJSON() );

			assert.ok( parsedLegacy.getAttribute( 'attribute' ), 'default-compatible parser behavior remains available' );

		} );

		QUnit.test( 'BufferGeometryLoader load reports rejected geometry through error observers', async ( assert ) => {

			const managerErrors = [];
			const manager = new LoadingManager( undefined, undefined, ( url ) => managerErrors.push( url ) );
			const loader = new BufferGeometryLoader( manager ).setGeometryValidation( {} );
			const json = createClassifiedGeometry( GeometryValidationStatus.MISSING_NORMAL ).toJSON();
			const url = 'data:application/json;base64,' + btoa( JSON.stringify( json ) );

			const error = await new Promise( ( resolve, reject ) => {

				const timeout = setTimeout( () => reject( new Error( 'loader validation test timed out' ) ), 10000 );

				loader.load(
					url,
					() => {

						clearTimeout( timeout );
						reject( new Error( 'invalid geometry was passed to onLoad' ) );

					},
					undefined,
					( validationError ) => {

						clearTimeout( timeout );
						resolve( validationError );

					}
				);

			} );

			assert.ok( error instanceof GeometryAttributeValidationError, 'load onError receives the validation error' );
			assert.strictEqual( error.result.status, GeometryValidationStatus.MISSING_NORMAL, 'error result classifies missing normal' );
			assert.strictEqual( managerErrors.length, 1, 'LoadingManager records one item error' );
			assert.ok( managerErrors[ 0 ].startsWith( 'data:application/json' ), 'manager receives the loaded URL' );

		} );

	} );

} );
