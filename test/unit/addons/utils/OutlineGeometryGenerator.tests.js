import { BoxGeometry, BufferAttribute, BufferGeometry } from 'three';
import { OutlineGeometryGenerator } from '../../../../examples/jsm/utils/OutlineGeometryGenerator.js';

const getPositions = ( geometry ) => geometry.getAttribute( 'position' );

// a quad made of two triangles, with its shared edge split into duplicated vertices like an
// exporter writes a hard edge: positions 1 and 2 coincide, as do 3 and 4
const getSplitQuad = () => {

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( [
		0, 0, 0, 1, 0, 0, 1, 1, 0,
		1, 0, 0, 1, 1, 0, 0, 1, 0
	] ), 3 ) );

	return geometry;

};

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'Utils', () => {

		QUnit.module( 'OutlineGeometryGenerator', () => {

			QUnit.test( 'welds split vertices so corners stay continuous', ( assert ) => {

				const generator = new OutlineGeometryGenerator();

				// a box splits every corner into three vertices, one per face
				const outline = generator.generate( new BoxGeometry( 1, 1, 1 ), { thickness: 0.5 } );

				assert.strictEqual( getPositions( outline ).count, 8, 'the 24 split corners weld into 8 outline vertices' );

				// every corner extrudes along the normalized diagonal of its three face normals
				const positions = getPositions( outline ).array;
				const diagonal = 0.5 / Math.sqrt( 3 );

				for ( let i = 0; i < 8; i ++ ) {

					for ( let c = 0; c < 3; c ++ ) {

						const expected = Math.sign( positions[ i * 3 + c ] ) * ( 0.5 + diagonal );
						assert.closeTo( positions[ i * 3 + c ], expected, 1e-6, 'corner extruded along the diagonal' );

					}

				}

			} );

			QUnit.test( 'extrudes every welded vertex by exactly the thickness', ( assert ) => {

				const generator = new OutlineGeometryGenerator();

				// an acute spike, a right angled quad and an obtuse fan, all tiny
				const scale = 1e-9;
				const outline = generator.generate( new BoxGeometry( scale, scale, scale ), { thickness: 0.25 } );
				const positions = getPositions( outline ).array;

				for ( let i = 0; i < positions.length; i += 3 ) {

					const dx = positions[ i ] - Math.sign( positions[ i ] ) * scale * 0.5;
					const dy = positions[ i + 1 ] - Math.sign( positions[ i + 1 ] ) * scale * 0.5;
					const dz = positions[ i + 2 ] - Math.sign( positions[ i + 2 ] ) * scale * 0.5;
					const offset = Math.sqrt( dx * dx + dy * dy + dz * dz );

					assert.closeTo( offset, 0.25, 1e-6, 'offset length equals the thickness on a tiny mesh' );

				}

			} );

			QUnit.test( 'flips the winding of the source', ( assert ) => {

				const generator = new OutlineGeometryGenerator();
				const outline = generator.generate( getSplitQuad() );

				assert.deepEqual( Array.from( outline.getIndex().array ), [ 0, 2, 1, 1, 3, 2 ], 'triangles are welded and reversed' );

			} );

			QUnit.test( 'forms a closed shell at acute and obtuse corners', ( assert ) => {

				const generator = new OutlineGeometryGenerator();

				// a sliver tetrahedron: two of its dihedral angles are near 0° and two near 180°,
				// written as a triangle soup with every corner split
				const corners = [ [ 1, 0, 0 ], [ - 1, 0, 0 ], [ 0, 0.01, 1 ], [ 0, 0.01, - 1 ] ];
				const faces = [ [ 0, 2, 1 ], [ 0, 1, 3 ], [ 0, 3, 2 ], [ 1, 2, 3 ] ];
				const positions = [];

				for ( const face of faces ) {

					for ( const i of face ) {

						positions.push( ...corners[ i ] );

					}

				}

				const geometry = new BufferGeometry();
				geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( positions ), 3 ) );

				const outline = generator.generate( geometry, { thickness: 0.1 } );

				assert.strictEqual( getPositions( outline ).count, 4, 'the split corners weld into one vertex each' );

				// a shell without gaps shares every edge between exactly two triangles
				const edges = {};
				const index = outline.getIndex().array;

				for ( let i = 0; i < index.length; i += 3 ) {

					for ( let e = 0; e < 3; e ++ ) {

						const a = index[ i + e ];
						const b = index[ i + ( e + 1 ) % 3 ];
						const key = Math.min( a, b ) + '_' + Math.max( a, b );
						edges[ key ] = ( edges[ key ] !== undefined ? edges[ key ] : 0 ) + 1;

					}

				}

				for ( const key in edges ) {

					assert.strictEqual( edges[ key ], 2, 'every edge is shared by two triangles, the shell has no gap' );

				}

			} );

			QUnit.test( 'writes normals opposite to the extrusion', ( assert ) => {

				const generator = new OutlineGeometryGenerator();
				const outline = generator.generate( getSplitQuad(), { thickness: 2 } );
				const normals = outline.getAttribute( 'normal' ).array;

				for ( let i = 0; i < normals.length; i += 3 ) {

					assert.deepEqual( [ normals[ i ], normals[ i + 1 ], normals[ i + 2 ] ], [ 0, 0, - 1 ], 'normal faces away from the hull' );

				}

			} );

			QUnit.test( 'handles degenerate and zero area faces without crashing', ( assert ) => {

				const generator = new OutlineGeometryGenerator();
				const geometry = new BufferGeometry();

				// a collapsed triangle, a zero area line triangle and one usable triangle
				geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( [
					1, 1, 1, 1, 1, 1, 1, 1, 1,
					0, 0, 0, 2, 0, 0, 4, 0, 0,
					0, 0, 0, 1, 0, 0, 0, 1, 0
				] ), 3 ) );

				const outline = generator.generate( geometry, { thickness: 1 } );
				const positions = getPositions( outline ).array;

				assert.ok( outline !== null, 'degenerate faces are not rejected' );

				for ( let i = 0; i < positions.length; i ++ ) {

					assert.ok( Number.isFinite( positions[ i ] ), 'output positions stay finite' );

				}

			} );

			QUnit.test( 'rejects non finite vertices observably', ( assert ) => {

				const generator = new OutlineGeometryGenerator();

				for ( const value of [ NaN, Infinity, - Infinity ] ) {

					const geometry = getSplitQuad();
					getPositions( geometry ).array[ 0 ] = value;

					let reason = null;
					const outline = generator.generate( geometry, { onReject: ( r ) => reason = r } );

					assert.strictEqual( outline, null, `a ${ value } vertex is rejected` );
					assert.ok( typeof reason === 'string' && reason.length > 0, 'the rejection is observable' );

				}

			} );

			QUnit.test( 'rejects invalid sources observably', ( assert ) => {

				const generator = new OutlineGeometryGenerator();

				assert.strictEqual( generator.generate( null ), null, 'null is rejected' );
				assert.strictEqual( generator.generate( new BufferGeometry() ), null, 'a missing position attribute is rejected' );

				const outOfRange = getSplitQuad();
				outOfRange.setIndex( [ 0, 1, 100 ] );
				assert.strictEqual( generator.generate( outOfRange ), null, 'an index out of range is rejected' );

			} );

			QUnit.test( 'bounds the buffers with hard caps', ( assert ) => {

				const generator = new OutlineGeometryGenerator( { maxVertices: 6, maxIndices: 6 } );

				assert.strictEqual( generator.generate( new BoxGeometry( 1, 1, 1 ) ), null, 'a source past maxVertices is rejected' );

				const manyIndices = getSplitQuad();
				manyIndices.setIndex( [ 0, 1, 2, 3, 4, 5, 0, 2, 5 ] );
				assert.strictEqual( generator.generate( manyIndices ), null, 'a source past maxIndices is rejected' );

				const outline = generator.generate( getSplitQuad() );
				assert.ok( outline !== null, 'a source within the caps is generated' );
				assert.ok( getPositions( outline ).count <= 6, 'the output stays within the caps' );

			} );

			QUnit.test( 'returns an empty geometry for empty or triangleless sources', ( assert ) => {

				const generator = new OutlineGeometryGenerator();

				const empty = new BufferGeometry();
				empty.setAttribute( 'position', new BufferAttribute( new Float32Array( 0 ), 3 ) );

				const outline = generator.generate( empty );
				assert.ok( outline !== null, 'an empty source is not rejected' );
				assert.strictEqual( getPositions( outline ).count, 0, 'the outline is empty' );

				const points = new BufferGeometry();
				points.setAttribute( 'position', new BufferAttribute( new Float32Array( [ 0, 0, 0, 1, 1, 1 ] ), 3 ) );
				assert.strictEqual( getPositions( generator.generate( points ) ).count, 0, 'a source without a triangle is empty' );

			} );

			QUnit.test( 'keeps no state between calls', ( assert ) => {

				const generator = new OutlineGeometryGenerator();
				const box = new BoxGeometry( 1, 1, 1 );
				const quad = getSplitQuad();

				// interleaved calls on one shared instance must not interfere, as when many objects
				// are generated concurrently
				const firstBox = generator.generate( box, { thickness: 0.5 } );
				const firstQuad = generator.generate( quad, { thickness: 0.5 } );
				const secondBox = generator.generate( box, { thickness: 0.5 } );
				const secondQuad = generator.generate( quad, { thickness: 0.5 } );

				assert.deepEqual( Array.from( getPositions( secondBox ).array ), Array.from( getPositions( firstBox ).array ), 'repeated generation is deterministic' );
				assert.deepEqual( Array.from( getPositions( secondQuad ).array ), Array.from( getPositions( firstQuad ).array ), 'interleaved generation is deterministic' );
				assert.strictEqual( getPositions( firstBox ).count, 8, 'a later call does not corrupt an earlier result' );

			} );

		} );

	} );

} );
