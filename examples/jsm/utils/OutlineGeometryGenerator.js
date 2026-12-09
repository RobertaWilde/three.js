import { BufferAttribute, BufferGeometry } from 'three';

// multipliers of the spatial hash of a position, large primes spread the slots of an open addressing table
const HASH_X = 73856093;
const HASH_Y = 19349663;
const HASH_Z = 83492791;

/**
 * Generates outline geometry for the inverted hull technique: the mesh, extruded along its outline
 * normals, with its triangle winding flipped so that a front side material only shows where the hull
 * reaches past the mesh.
 *
 * The vertices of the source are welded by their positions before the outline normals are computed,
 * so the outline is one connected shell even where the source splits its vertices, e.g. at the hard
 * edges of a cube, where extruding the split vertex normals would open gaps. The outline normal of a
 * welded vertex is the normalized sum of the normals of its faces, each weighed by the angle of the
 * face at the vertex, so the direction does not depend on how the faces are triangulated and
 * degenerate faces vanish instead of corrupting the result.
 *
 * ```js
 * const generator = new OutlineGeometryGenerator();
 *
 * const outlineGeometry = generator.generate( mesh.geometry, { thickness: 0.02 } );
 * if ( outlineGeometry !== null ) {
 *
 * 	const outline = new THREE.Mesh( outlineGeometry, outlineMaterial ); // a front side material
 * 	scene.add( outline );
 *
 * }
 * ```
 *
 * The generator keeps no state between calls: one instance can be shared, and calls can run on
 * workers concurrently, always producing the same output for the same input. The buffers of a call
 * are bounded by `maxVertices` and `maxIndices`, no matter the size of the source; a source past the
 * bounds, or with an invalid position attribute or index, is rejected observably with `null`.
 *
 * @three_import import { OutlineGeometryGenerator } from 'three/addons/utils/OutlineGeometryGenerator.js';
 */
class OutlineGeometryGenerator {

	/**
	 * Constructs a new outline geometry generator.
	 *
	 * @param {Object} [parameters] - The generation bounds.
	 * @param {number} [parameters.maxVertices=1048576] - The maximum number of vertices of the source.
	 * @param {number} [parameters.maxIndices=6291456] - The maximum number of indices of the source.
	 */
	constructor( parameters = {} ) {

		/**
		 * The maximum number of vertices of the source, bounding every buffer of a call.
		 *
		 * @type {number}
		 */
		this.maxVertices = parameters.maxVertices !== undefined ? parameters.maxVertices : 1048576;

		/**
		 * The maximum number of indices of the source, bounding the index buffer of a call.
		 *
		 * @type {number}
		 */
		this.maxIndices = parameters.maxIndices !== undefined ? parameters.maxIndices : 6 * this.maxVertices;

	}

	/**
	 * Generates the outline geometry of a source geometry. Returns `null` when the source is rejected:
	 * when it is not a buffer geometry, has no position attribute, has a non finite or out of range
	 * position or index, or exceeds the bounds of the generator. A valid source without any usable
	 * triangle, e.g. an empty or fully degenerate one, is not rejected but returns an empty geometry.
	 *
	 * @param {BufferGeometry} source - The source geometry. Only its position attribute and its index are read.
	 * @param {Object} [parameters] - The generation parameters.
	 * @param {number} [parameters.thickness=1] - The thickness of the outline, in the units of the source.
	 * @param {?function(string)} [parameters.onReject=null] - Called with the reason when the source is rejected.
	 * @return {?BufferGeometry} The outline geometry, with flipped winding, or `null` when rejected.
	 */
	generate( source, parameters = {} ) {

		const thickness = parameters.thickness !== undefined ? parameters.thickness : 1;
		const onReject = parameters.onReject !== undefined ? parameters.onReject : null;

		const reject = ( reason ) => {

			if ( onReject !== null ) {

				onReject( reason );

			}

			return null;

		};

		if ( source === null || source === undefined || source.isBufferGeometry !== true ) {

			return reject( 'OutlineGeometryGenerator: The source is not a BufferGeometry.' );

		}

		const position = source.getAttribute( 'position' );

		if ( position === undefined ) {

			return reject( 'OutlineGeometryGenerator: The source geometry has no position attribute.' );

		}

		const count = position.count;

		if ( count > this.maxVertices ) {

			return reject( 'OutlineGeometryGenerator: The source geometry exceeds maxVertices.' );

		}

		const sourceIndex = source.getIndex();
		const indexCount = sourceIndex !== null ? sourceIndex.count : count;

		if ( indexCount > this.maxIndices ) {

			return reject( 'OutlineGeometryGenerator: The source geometry exceeds maxIndices.' );

		}

		if ( count === 0 || indexCount < 3 ) {

			return createEmptyGeometry();

		}

		// weld the vertices by their exact positions: the splits of a hard edge share one outline
		// normal, so the hull stays closed at corners of any angle. The table stores the welded index
		// plus one, zero marks an empty slot. All entries are probed before the bounds are reached,
		// since the table is at least twice the vertex count

		let hashSize = 2;
		while ( hashSize < count * 2 ) hashSize *= 2;

		const hashTable = new Int32Array( hashSize );
		const remap = new Int32Array( count );
		const positions = new Float32Array( count * 3 );

		let vertexCount = 0;

		for ( let i = 0; i < count; i ++ ) {

			const x = position.getX( i );
			const y = position.getY( i );
			const z = position.getZ( i );

			if ( ! Number.isFinite( x ) || ! Number.isFinite( y ) || ! Number.isFinite( z ) ) {

				return reject( 'OutlineGeometryGenerator: The source geometry has a non finite vertex.' );

			}

			let slot = ( x * HASH_X ^ y * HASH_Y ^ z * HASH_Z ) & ( hashSize - 1 );
			let id = - 1;

			while ( true ) {

				const entry = hashTable[ slot ];

				if ( entry === 0 ) {

					break;

				}

				const candidate = ( entry - 1 ) * 3;

				if ( positions[ candidate ] === x && positions[ candidate + 1 ] === y && positions[ candidate + 2 ] === z ) {

					id = entry - 1;
					break;

				}

				slot = ( slot + 1 ) & ( hashSize - 1 );

			}

			if ( id === - 1 ) {

				id = vertexCount ++;

				const offset = id * 3;
				positions[ offset ] = x;
				positions[ offset + 1 ] = y;
				positions[ offset + 2 ] = z;

				hashTable[ slot ] = id + 1;

			}

			remap[ i ] = id;

		}

		// accumulate the normals of the faces on their welded vertices, weighed by the angle of the
		// face at each vertex, and write the flipped index. Degenerate triangles, e.g. a zero area
		// face or one collapsed by the weld, contribute nothing

		const triangleCount = Math.floor( indexCount / 3 );
		const normals = new Float32Array( vertexCount * 3 );
		const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array;
		const indices = new IndexArray( triangleCount * 3 );

		for ( let i = 0; i < triangleCount; i ++ ) {

			const i0 = sourceIndex !== null ? sourceIndex.getX( i * 3 ) : i * 3;
			const i1 = sourceIndex !== null ? sourceIndex.getX( i * 3 + 1 ) : i * 3 + 1;
			const i2 = sourceIndex !== null ? sourceIndex.getX( i * 3 + 2 ) : i * 3 + 2;

			if ( i0 < 0 || i0 >= count || i1 < 0 || i1 >= count || i2 < 0 || i2 >= count ) {

				return reject( 'OutlineGeometryGenerator: The source geometry has an index out of range.' );

			}

			const a = remap[ i0 ];
			const b = remap[ i1 ];
			const c = remap[ i2 ];

			indices[ i * 3 ] = a;
			indices[ i * 3 + 1 ] = c;
			indices[ i * 3 + 2 ] = b;

			if ( a === b || b === c || a === c ) {

				continue;

			}

			const ao = a * 3;
			const bo = b * 3;
			const co = c * 3;

			const abx = positions[ bo ] - positions[ ao ];
			const aby = positions[ bo + 1 ] - positions[ ao + 1 ];
			const abz = positions[ bo + 2 ] - positions[ ao + 2 ];
			const acx = positions[ co ] - positions[ ao ];
			const acy = positions[ co + 1 ] - positions[ ao + 1 ];
			const acz = positions[ co + 2 ] - positions[ ao + 2 ];

			const nx = aby * acz - abz * acy;
			const ny = abz * acx - abx * acz;
			const nz = abx * acy - aby * acx;

			const lengthSquared = nx * nx + ny * ny + nz * nz;

			if ( ! ( lengthSquared > 0 ) ) {

				continue;

			}

			// the angle of the face at a vertex is the atan2 of the cross and the dot of its edges,
			// and the cross has the same length at every vertex

			const bcx = acx - abx;
			const bcy = acy - aby;
			const bcz = acz - abz;

			const length = Math.sqrt( lengthSquared );
			const invLength = 1 / length;

			const dotA = abx * acx + aby * acy + abz * acz;
			const dotB = abx * abx + aby * aby + abz * abz - dotA;
			const dotC = acx * bcx + acy * bcy + acz * bcz;

			const weightA = Math.atan2( length, dotA ) * invLength;
			const weightB = Math.atan2( length, dotB ) * invLength;
			const weightC = Math.atan2( length, dotC ) * invLength;

			normals[ ao ] += nx * weightA;
			normals[ ao + 1 ] += ny * weightA;
			normals[ ao + 2 ] += nz * weightA;
			normals[ bo ] += nx * weightB;
			normals[ bo + 1 ] += ny * weightB;
			normals[ bo + 2 ] += nz * weightB;
			normals[ co ] += nx * weightC;
			normals[ co + 1 ] += ny * weightC;
			normals[ co + 2 ] += nz * weightC;

		}

		// extrude the welded positions along their normalized outline normals. A vertex without any
		// usable face keeps a zero normal and is not extruded, which closes its sliver instead of
		// opening a gap

		const outlinePositions = new Float32Array( vertexCount * 3 );
		const outlineNormals = new Float32Array( vertexCount * 3 );

		for ( let i = 0; i < vertexCount; i ++ ) {

			const offset = i * 3;

			let nx = normals[ offset ];
			let ny = normals[ offset + 1 ];
			let nz = normals[ offset + 2 ];

			const length = Math.sqrt( nx * nx + ny * ny + nz * nz );

			if ( length > 0 ) {

				nx /= length;
				ny /= length;
				nz /= length;

			}

			outlinePositions[ offset ] = positions[ offset ] + nx * thickness;
			outlinePositions[ offset + 1 ] = positions[ offset + 1 ] + ny * thickness;
			outlinePositions[ offset + 2 ] = positions[ offset + 2 ] + nz * thickness;

			outlineNormals[ offset ] = - nx;
			outlineNormals[ offset + 1 ] = - ny;
			outlineNormals[ offset + 2 ] = - nz;

		}

		const geometry = new BufferGeometry();
		geometry.setAttribute( 'position', new BufferAttribute( outlinePositions, 3 ) );
		geometry.setAttribute( 'normal', new BufferAttribute( outlineNormals, 3 ) );
		geometry.setIndex( new BufferAttribute( indices, 1 ) );

		return geometry;

	}

}

/**
 * Returns an empty outline geometry, the result of a valid source without any usable triangle.
 *
 * @private
 * @return {BufferGeometry} The empty geometry.
 */
function createEmptyGeometry() {

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( 0 ), 3 ) );
	geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( 0 ), 3 ) );
	geometry.setIndex( new BufferAttribute( new Uint16Array( 0 ), 1 ) );

	return geometry;

}

export { OutlineGeometryGenerator };
