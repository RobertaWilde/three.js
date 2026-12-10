const GeometryValidationStatus = Object.freeze( {

	COMPLETE: 'complete',
	MISSING_NORMAL: 'missing-normal',
	MISSING_UV: 'missing-uv',
	LENGTH_MISMATCH: 'length-mismatch',
	INVALID: 'invalid'

} );

const GeometryValidationCode = Object.freeze( {

	COMPLETE: 'GEOMETRY_ATTRIBUTES_COMPLETE',
	MISSING_POSITION: 'GEOMETRY_MISSING_POSITION',
	MISSING_NORMAL: 'GEOMETRY_MISSING_NORMAL',
	MISSING_UV: 'GEOMETRY_MISSING_UV',
	MISSING_ATTRIBUTE: 'GEOMETRY_MISSING_ATTRIBUTE',
	LENGTH_MISMATCH: 'GEOMETRY_ATTRIBUTE_LENGTH_MISMATCH',
	INVALID_DESCRIPTOR: 'GEOMETRY_INVALID_ATTRIBUTE_DESCRIPTOR',
	VALIDATION_FAILED: 'GEOMETRY_ATTRIBUTE_VALIDATION_FAILED'

} );

const DEFAULT_REQUIRED_ATTRIBUTES = Object.freeze( [ 'position', 'normal', 'uv' ] );

const DEFAULT_EXPECTED_ITEM_SIZES = Object.freeze( {
	position: 3,
	normal: 3,
	uv: 2
} );

const DEFAULT_MAX_REPORTED_ISSUES = 32;
const HARD_MAX_REPORTED_ISSUES = 64;
const MAX_ATTRIBUTE_ITEM_SIZE = 64;
const MAX_DISPLAY_NAME_LENGTH = 64;
const MAX_REQUIRED_ATTRIBUTES = 16;

const DEFAULT_RESULT_LIMITS = Object.freeze( {
	maxReportedIssues: DEFAULT_MAX_REPORTED_ISSUES,
	hardMaxReportedIssues: HARD_MAX_REPORTED_ISSUES
} );

const INVALID_DESCRIPTOR_INFO = Object.freeze( {
	valid: false,
	count: null,
	itemSize: null,
	length: null,
	kind: 'invalid'
} );

/**
 * Error thrown by {@link GeometryAttributeValidator#assertValid} and loading
 * integrations when a geometry fails attribute validation.
 */
class GeometryAttributeValidationError extends Error {

	/**
	 * Constructs a validation error.
	 *
	 * @param {GeometryAttributeValidationResult} result - The failed validation result.
	 */
	constructor( result ) {

		super( `THREE.GeometryAttributeValidator: ${ result.message }` );

		this.name = 'GeometryAttributeValidationError';

		/**
		 * The structured validation result.
		 *
		 * @type {GeometryAttributeValidationResult}
		 */
		this.result = result;

		/**
		 * The stable machine-readable failure code.
		 *
		 * @type {string}
		 */
		this.code = result.code;

		if ( Error.captureStackTrace !== undefined ) {

			Error.captureStackTrace( this, GeometryAttributeValidationError );

		}

	}

}

function isSafeNonNegativeInteger( value ) {

	return typeof value === 'number' && Number.isSafeInteger( value ) && value >= 0;

}

function isSafePositiveInteger( value ) {

	return typeof value === 'number' && Number.isSafeInteger( value ) && value > 0;

}

function boundedInteger( value, fallback, minimum, maximum ) {

	if ( typeof value !== 'number' || ! Number.isSafeInteger( value ) ) return fallback;

	if ( value < minimum ) return minimum;
	if ( value > maximum ) return maximum;

	return value;

}

function safeRead( target, key ) {

	try {

		return { ok: true, value: target[ key ] };

	} catch ( error ) {

		return { ok: false, value: undefined };

	}

}

function displayAttributeName( name ) {

	if ( typeof name !== 'string' ) return String( name );

	if ( name.length <= MAX_DISPLAY_NAME_LENGTH ) return name;

	return `${ name.slice( 0, MAX_DISPLAY_NAME_LENGTH ) }…`;

}

function safeErrorMessage( error ) {

	try {

		if ( error instanceof Error && typeof error.message === 'string' ) return error.message;
		return String( error );

	} catch ( error ) {

		return 'Unknown validation failure';

	}

}

function normalizeOptions( options ) {

	if ( options === undefined || options === null ) {

		return Object.freeze( {
			positionAttribute: 'position',
			requiredAttributes: DEFAULT_REQUIRED_ATTRIBUTES,
			expectedItemSizes: DEFAULT_EXPECTED_ITEM_SIZES,
			maxIssues: DEFAULT_MAX_REPORTED_ISSUES,
			onIssue: null,
			enforceKnownItemSizes: true,
			validateAllAttributes: true,
			limits: DEFAULT_RESULT_LIMITS
		} );

	}

	if ( typeof options === 'function' ) options = { onIssue: options };

	if ( typeof options !== 'object' ) {

		return normalizeOptions( null );

	}

	const positionAttribute = typeof options.positionAttribute === 'string' && options.positionAttribute.length > 0 ?
		options.positionAttribute :
		'position';

	let requiredAttributes = DEFAULT_REQUIRED_ATTRIBUTES;

	if ( Array.isArray( options.requiredAttributes ) ) {

		requiredAttributes = [];

		for ( const name of options.requiredAttributes ) {

			if ( typeof name === 'string' && name.length > 0 && requiredAttributes.length < MAX_REQUIRED_ATTRIBUTES ) {

				requiredAttributes.push( name );

			}

		}

		Object.freeze( requiredAttributes );

	} else if ( positionAttribute !== 'position' ) {

		requiredAttributes = Object.freeze( [ positionAttribute, 'normal', 'uv' ] );

	}

	let expectedItemSizes = DEFAULT_EXPECTED_ITEM_SIZES;

	if ( options.expectedItemSizes !== undefined && typeof options.expectedItemSizes === 'object' && options.expectedItemSizes !== null ) {

		expectedItemSizes = Object.freeze( { ...DEFAULT_EXPECTED_ITEM_SIZES, ...options.expectedItemSizes } );

	} else if ( options.enforceKnownItemSizes === false ) {

		expectedItemSizes = Object.freeze( {} );

	}

	const onIssue = typeof options.onIssue === 'function' ? options.onIssue : null;
	const maxIssues = boundedInteger( options.maxIssues, DEFAULT_MAX_REPORTED_ISSUES, 1, HARD_MAX_REPORTED_ISSUES );

	return Object.freeze( {
		positionAttribute,
		requiredAttributes,
		expectedItemSizes,
		maxIssues,
		onIssue,
		enforceKnownItemSizes: options.enforceKnownItemSizes !== false,
		validateAllAttributes: options.validateAllAttributes !== false,
		limits: Object.freeze( {
			maxReportedIssues: maxIssues,
			hardMaxReportedIssues: HARD_MAX_REPORTED_ISSUES
		} )
	} );

}

function readArrayLength( array ) {

	if ( array === null || typeof array !== 'object' ) return null;

	let isArrayView = false;

	try {

		isArrayView = ArrayBuffer.isView( array );

	} catch ( error ) {

		isArrayView = false;

	}

	if ( isArrayView && array instanceof DataView ) return null;

	const lengthAccess = safeRead( array, 'length' );

	if ( ! lengthAccess.ok || ! isSafeNonNegativeInteger( lengthAccess.value ) ) return null;

	return lengthAccess.value;

}

function createIssue( code, attribute, message, details ) {

	const issue = {
		code,
		attribute,
		message
	};

	if ( details !== undefined && details !== null ) Object.assign( issue, details );

	return issue;

}

/**
 * Validates the attribute descriptors and vertex-count relationships of a
 * {@link BufferGeometry}.
 *
 * The check reads metadata only. It never traverses or copies attribute
 * values, so its cost is independent of the number of vertices. The validator
 * is stateless and safe to use from multiple loading workers.
 */
class GeometryAttributeValidator {

	/**
	 * Constructs a reusable validator.
	 *
	 * @param {GeometryAttributeValidatorOptions} [options] - Validation policy and diagnostic limits.
	 */
	constructor( options ) {

		/**
		 * Frozen validation policy.
		 *
		 * @type {GeometryAttributeValidatorOptions}
		 * @readonly
		 */
		this.options = normalizeOptions( options );

	}

	/**
	 * Validates a geometry without throwing for an invalid geometry.
	 *
	 * @param {BufferGeometry|Object} geometry - The loaded geometry or a geometry-like attribute map.
	 * @return {GeometryAttributeValidationResult} The structured validation result.
	 */
	validate( geometry ) {

		return validateGeometryWithConfig( geometry, this.options );

	}

	/**
	 * Validates a geometry and throws a {@link GeometryAttributeValidationError}
	 * when the result is not valid.
	 *
	 * @param {BufferGeometry|Object} geometry - The loaded geometry or a geometry-like attribute map.
	 * @return {GeometryAttributeValidationResult} The successful validation result.
	 * @throws {GeometryAttributeValidationError} When validation rejects the geometry.
	 */
	assertValid( geometry ) {

		const result = this.validate( geometry );

		if ( ! result.valid ) throw new GeometryAttributeValidationError( result );

		return result;

	}

}

const defaultGeometryAttributeValidator = new GeometryAttributeValidator();

function inspectAttribute( name, attribute, config, emitIssue ) {

	const displayName = displayAttributeName( name );

	if ( attribute === null || typeof attribute !== 'object' ) {

		emitIssue( createIssue(
			GeometryValidationCode.INVALID_DESCRIPTOR,
			name,
			`Geometry attribute "${ displayName }" descriptor must be an object.`
		) );

		return INVALID_DESCRIPTOR_INFO;

	}

	const interleavedFlag = safeRead( attribute, 'isInterleavedBufferAttribute' );

	if ( interleavedFlag.ok && interleavedFlag.value === true ) {

		const dataAccess = safeRead( attribute, 'data' );
		const data = dataAccess.value;

		if ( ! dataAccess.ok || data === null || typeof data !== 'object' ) {

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`Interleaved geometry attribute "${ displayName }" has no valid shared buffer.`
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		const itemSizeAccess = safeRead( attribute, 'itemSize' );
		const itemSize = itemSizeAccess.value;

		const offsetAccess = safeRead( attribute, 'offset' );
		const offset = offsetAccess.value;

		const strideAccess = safeRead( data, 'stride' );
		const stride = strideAccess.value;

		const arrayAccess = safeRead( data, 'array' );
		const arrayLength = readArrayLength( arrayAccess.value );

		if ( ! itemSizeAccess.ok || ! isSafePositiveInteger( itemSize ) || itemSize > MAX_ATTRIBUTE_ITEM_SIZE ||
			! offsetAccess.ok || ! isSafeNonNegativeInteger( offset ) ||
			! strideAccess.ok || ! isSafePositiveInteger( stride ) ||
			arrayLength === null ) {

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`Interleaved geometry attribute "${ displayName }" has an invalid item size, offset, stride, or buffer length.`,
				{ itemSize, offset, stride, arrayLength }
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		if ( offset > stride - itemSize ) {

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`Interleaved geometry attribute "${ displayName }" extends outside its stride.`,
				{ itemSize, offset, stride }
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		const count = arrayLength / stride;

		if ( ! Number.isInteger( count ) ) {

			emitIssue( createIssue(
				GeometryValidationCode.LENGTH_MISMATCH,
				name,
				`Interleaved geometry attribute "${ displayName }" buffer length is not a multiple of its stride.`,
				{ actualLength: arrayLength, stride, actualCount: count }
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		const declaredCountAccess = safeRead( attribute, 'count' );

		if ( declaredCountAccess.ok && declaredCountAccess.value !== undefined && declaredCountAccess.value !== count ) {

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`Interleaved geometry attribute "${ displayName }" declares a count inconsistent with its buffer layout.`,
				{ declaredCount: declaredCountAccess.value, actualCount: count }
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		const expectedItemSize = config.expectedItemSizes[ name ];

		if ( config.enforceKnownItemSizes && expectedItemSize !== undefined && itemSize !== expectedItemSize ) {

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`Geometry attribute "${ displayName }" must have itemSize ${ expectedItemSize }, received ${ itemSize }.`,
				{ expectedItemSize, actualItemSize: itemSize }
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		return { valid: true, count, itemSize, length: arrayLength, kind: 'interleaved' };

	}

	const glFlag = safeRead( attribute, 'isGLBufferAttribute' );

	if ( glFlag.ok && glFlag.value === true ) {

		const itemSizeAccess = safeRead( attribute, 'itemSize' );
		const itemSize = itemSizeAccess.value;
		const countAccess = safeRead( attribute, 'count' );
		const count = countAccess.value;

		if ( ! itemSizeAccess.ok || ! isSafePositiveInteger( itemSize ) || itemSize > MAX_ATTRIBUTE_ITEM_SIZE ||
			! countAccess.ok || ! isSafeNonNegativeInteger( count ) ) {

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`GL buffer attribute "${ displayName }" has an invalid item size or count.`,
				{ itemSize, count }
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		const expectedItemSize = config.expectedItemSizes[ name ];

		if ( config.enforceKnownItemSizes && expectedItemSize !== undefined && itemSize !== expectedItemSize ) {

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`Geometry attribute "${ displayName }" must have itemSize ${ expectedItemSize }, received ${ itemSize }.`,
				{ expectedItemSize, actualItemSize: itemSize }
			) );

			return INVALID_DESCRIPTOR_INFO;

		}

		return { valid: true, count, itemSize, length: null, kind: 'gl' };

	}

	const itemSizeAccess = safeRead( attribute, 'itemSize' );
	const itemSize = itemSizeAccess.value;

	if ( ! itemSizeAccess.ok || ! isSafePositiveInteger( itemSize ) || itemSize > MAX_ATTRIBUTE_ITEM_SIZE ) {

		emitIssue( createIssue(
			GeometryValidationCode.INVALID_DESCRIPTOR,
			name,
			`Geometry attribute "${ displayName }" has an invalid itemSize.`,
			{ itemSize }
		) );

		return INVALID_DESCRIPTOR_INFO;

	}

	const arrayAccess = safeRead( attribute, 'array' );

	if ( ! arrayAccess.ok ) {

		emitIssue( createIssue(
			GeometryValidationCode.INVALID_DESCRIPTOR,
			name,
			`Geometry attribute "${ displayName }" array descriptor is inaccessible.`
		) );

		return INVALID_DESCRIPTOR_INFO;

	}

	const arrayLength = readArrayLength( arrayAccess.value );

	if ( arrayLength === null ) {

		const countAccess = safeRead( attribute, 'count' );
		const declaredCount = countAccess.value;

		if ( countAccess.ok && isSafeNonNegativeInteger( declaredCount ) ) {

			const expectedItemSize = config.expectedItemSizes[ name ];

			if ( config.enforceKnownItemSizes && expectedItemSize !== undefined && itemSize !== expectedItemSize ) {

				emitIssue( createIssue(
					GeometryValidationCode.INVALID_DESCRIPTOR,
					name,
					`Geometry attribute "${ displayName }" must have itemSize ${ expectedItemSize }, received ${ itemSize }.`,
					{ expectedItemSize, actualItemSize: itemSize }
				) );

				return INVALID_DESCRIPTOR_INFO;

			}

			return { valid: true, count: declaredCount, itemSize, length: null, kind: 'declared-count' };

		}

		emitIssue( createIssue(
			GeometryValidationCode.INVALID_DESCRIPTOR,
			name,
			`Geometry attribute "${ displayName }" has no readable typed array or valid count.`
		) );

		return INVALID_DESCRIPTOR_INFO;

	}

	const count = arrayLength / itemSize;

	if ( ! Number.isInteger( count ) ) {

		emitIssue( createIssue(
			GeometryValidationCode.LENGTH_MISMATCH,
			name,
			`Geometry attribute "${ displayName }" array length is not divisible by itemSize.`,
			{ actualLength: arrayLength, expectedItemSize: itemSize, actualCount: count }
		) );

		return INVALID_DESCRIPTOR_INFO;

	}

	const declaredCountAccess = safeRead( attribute, 'count' );

	if ( declaredCountAccess.ok && declaredCountAccess.value !== undefined && declaredCountAccess.value !== count ) {

		emitIssue( createIssue(
			GeometryValidationCode.INVALID_DESCRIPTOR,
			name,
			`Geometry attribute "${ displayName }" declares a count inconsistent with its array length and itemSize.`,
			{ declaredCount: declaredCountAccess.value, actualCount: count }
		) );

		return INVALID_DESCRIPTOR_INFO;

	}

	const expectedItemSize = config.expectedItemSizes[ name ];

	if ( config.enforceKnownItemSizes && expectedItemSize !== undefined && itemSize !== expectedItemSize ) {

		emitIssue( createIssue(
			GeometryValidationCode.INVALID_DESCRIPTOR,
			name,
			`Geometry attribute "${ displayName }" must have itemSize ${ expectedItemSize }, received ${ itemSize }.`,
			{ expectedItemSize, actualItemSize: itemSize }
		) );

		return INVALID_DESCRIPTOR_INFO;

	}

	return { valid: true, count, itemSize, length: arrayLength, kind: 'buffer' };

}

function buildResult( state ) {

	const {
		valid, status, code, message, vertexCount, checkedAttributeCount,
		issues, issueCount, truncated, config
	} = state;

	return {
		valid,
		ok: valid,
		status,
		classification: status,
		type: status,
		code,
		reasonCode: code,
		message,
		vertexCount,
		checkedAttributeCount,
		issueCount,
		issues,
		truncated,
		requiredAttributes: config.requiredAttributes,
		limits: config.limits
	};

}

function validateGeometryAttributesInternal( geometry, config ) {

	if ( geometry === null || typeof geometry !== 'object' ) {

		const issue = createIssue(
			GeometryValidationCode.VALIDATION_FAILED,
			null,
			'Geometry must be an object with an attributes map.'
		);

		return buildResult( {
			valid: false,
			status: GeometryValidationStatus.INVALID,
			code: GeometryValidationCode.VALIDATION_FAILED,
			message: issue.message,
			vertexCount: null,
			checkedAttributeCount: 0,
			issues: [ issue ],
			issueCount: 1,
			truncated: false,
			config
		} );

	}

	const attributesAccess = safeRead( geometry, 'attributes' );
	const attributeMap = attributesAccess.value;

	if ( ! attributesAccess.ok || attributeMap === null || typeof attributeMap !== 'object' ) {

		const issue = createIssue(
			GeometryValidationCode.VALIDATION_FAILED,
			null,
			'Geometry does not expose a readable attributes map.'
		);

		return buildResult( {
			valid: false,
			status: GeometryValidationStatus.INVALID,
			code: GeometryValidationCode.VALIDATION_FAILED,
			message: issue.message,
			vertexCount: null,
			checkedAttributeCount: 0,
			issues: [ issue ],
			issueCount: 1,
			truncated: false,
			config
		} );

	}

	const issues = [];
	let issueCount = 0;
	let truncated = false;
	let checkedAttributeCount = 0;
	let descriptorFailure = false;
	let lengthMismatch = false;
	let missingNormal = false;
	let missingUV = false;
	let missingOtherRequired = false;

	const emitIssue = ( issue ) => {

		issueCount ++;

		if ( issues.length < config.maxIssues ) {

			issues.push( issue );

		} else {

			truncated = true;

		}

		if ( config.onIssue !== null ) {

			try {

				config.onIssue( issue );

			} catch ( error ) {

				// A diagnostic observer must not turn validation into a crash.

			}

		}

	};

	const positionName = config.positionAttribute;
	const positionAccess = safeRead( attributeMap, positionName );
	const positionAttribute = positionAccess.value;
	let vertexCount = null;

	if ( ! positionAccess.ok || positionAttribute === undefined || positionAttribute === null ) {

		descriptorFailure = true;

		emitIssue( createIssue(
			GeometryValidationCode.MISSING_POSITION,
			positionName,
			`Required geometry attribute "${ displayAttributeName( positionName ) }" is missing.`,
			{ required: true }
		) );

	} else {

		checkedAttributeCount ++;
		const positionInfo = inspectAttribute( positionName, positionAttribute, config, emitIssue );

		if ( ! positionInfo.valid ) {

			descriptorFailure = true;

		} else if ( vertexCount === null ) {

			vertexCount = positionInfo.count;

		}

	}

	const presentAttributes = Object.create( null );

	for ( const name in attributeMap ) {

		if ( ! Object.prototype.hasOwnProperty.call( attributeMap, name ) ) continue;
		if ( name === positionName ) continue;

		presentAttributes[ name ] = true;
		checkedAttributeCount ++;

		let attribute;

		try {

			attribute = attributeMap[ name ];

		} catch ( error ) {

			descriptorFailure = true;

			emitIssue( createIssue(
				GeometryValidationCode.INVALID_DESCRIPTOR,
				name,
				`Geometry attribute "${ displayAttributeName( name ) }" could not be read.`
			) );

			continue;

		}

		const info = inspectAttribute( name, attribute, config, emitIssue );

		if ( ! info.valid ) {

			descriptorFailure = true;
			continue;

		}

		if ( config.validateAllAttributes && vertexCount !== null && info.count !== vertexCount ) {

			lengthMismatch = true;

			emitIssue( createIssue(
				GeometryValidationCode.LENGTH_MISMATCH,
				name,
				`Geometry attribute "${ displayAttributeName( name ) }" has ${ info.count } vertices but position has ${ vertexCount }.`,
				{
					expectedCount: vertexCount,
					actualCount: info.count,
					expectedItemSize: config.expectedItemSizes[ name ] ?? null,
					actualItemSize: info.itemSize
				}
			) );

		}

	}

	for ( const requiredName of config.requiredAttributes ) {

		if ( requiredName === positionName ) continue;
		if ( presentAttributes[ requiredName ] === true ) continue;

		if ( requiredName === 'normal' ) missingNormal = true;
		else if ( requiredName === 'uv' ) missingUV = true;
		else missingOtherRequired = true;

		const code = requiredName === 'normal' ? GeometryValidationCode.MISSING_NORMAL :
			requiredName === 'uv' ? GeometryValidationCode.MISSING_UV :
				GeometryValidationCode.MISSING_ATTRIBUTE;

		emitIssue( createIssue(
			code,
			requiredName,
			`Required geometry attribute "${ displayAttributeName( requiredName ) }" is missing.`,
			{ required: true, expectedCount: vertexCount }
		) );

	}

	let status = GeometryValidationStatus.COMPLETE;
	let code = GeometryValidationCode.COMPLETE;
	let message = 'Geometry attributes are complete and have matching vertex counts.';

	if ( descriptorFailure ) {

		status = GeometryValidationStatus.INVALID;
		code = issues.length > 0 ? issues[ 0 ].code : GeometryValidationCode.VALIDATION_FAILED;
		message = 'Geometry attribute descriptors are invalid or inaccessible.';

	} else if ( lengthMismatch ) {

		status = GeometryValidationStatus.LENGTH_MISMATCH;
		code = GeometryValidationCode.LENGTH_MISMATCH;
		message = 'One or more geometry attributes have a vertex count different from position.';

	} else if ( missingNormal ) {

		status = GeometryValidationStatus.MISSING_NORMAL;
		code = GeometryValidationCode.MISSING_NORMAL;
		message = 'Geometry is missing the required normal attribute.';

	} else if ( missingUV ) {

		status = GeometryValidationStatus.MISSING_UV;
		code = GeometryValidationCode.MISSING_UV;
		message = 'Geometry is missing the required UV attribute.';

	} else if ( missingOtherRequired ) {

		status = GeometryValidationStatus.INVALID;
		code = GeometryValidationCode.MISSING_ATTRIBUTE;
		message = 'A configured required geometry attribute is missing.';

	}

	return buildResult( {
		valid: issueCount === 0,
		status,
		code,
		message,
		vertexCount,
		checkedAttributeCount,
		issues,
		issueCount,
		truncated,
		config
	} );

}

/**
 * Validates a geometry with the default mesh-loading policy: position, normal,
 * and UV are required, and every attribute must match the position count.
 *
 * @param {BufferGeometry|Object} geometry - The loaded geometry or a geometry-like object.
 * @param {GeometryAttributeValidatorOptions|Function} [options] - Options or an issue observer callback.
 * @return {GeometryAttributeValidationResult} The structured validation result.
 */
function validateGeometryAttributes( geometry, options ) {

	const config = normalizeOptions( options );

	return validateGeometryWithConfig( geometry, config );

}

function validateGeometryWithConfig( geometry, config ) {

	try {

		return validateGeometryAttributesInternal( geometry, config );

	} catch ( error ) {

		return createValidationFailureResult( error, config );

	}

}

function createValidationFailureResult( error, config ) {

	const issue = createIssue(
		GeometryValidationCode.VALIDATION_FAILED,
		null,
		`Geometry attribute validation failed safely: ${ safeErrorMessage( error ) }`
	);

	return buildResult( {
		valid: false,
		status: GeometryValidationStatus.INVALID,
		code: GeometryValidationCode.VALIDATION_FAILED,
		message: issue.message,
		vertexCount: null,
		checkedAttributeCount: 0,
		issues: [ issue ],
		issueCount: 1,
		truncated: false,
		config
	} );

}

/**
 * Validates a geometry and throws {@link GeometryAttributeValidationError} when
 * validation rejects it.
 *
 * @param {BufferGeometry|Object} geometry - The loaded geometry or a geometry-like object.
 * @param {GeometryAttributeValidatorOptions|Function} [options] - Options or an issue observer callback.
 * @return {GeometryAttributeValidationResult} The successful validation result.
 * @throws {GeometryAttributeValidationError} When validation rejects the geometry.
 */
function assertValidGeometryAttributes( geometry, options ) {

	const result = validateGeometryAttributes( geometry, options );

	if ( ! result.valid ) throw new GeometryAttributeValidationError( result );

	return result;

}

/**
 * Validates a geometry and returns it unchanged when accepted. This is the
 * convenience entry point for loading pipelines that use a validate-or-reject
 * control flow.
 *
 * @param {BufferGeometry|Object} geometry - The loaded geometry or a geometry-like object.
 * @param {GeometryAttributeValidatorOptions|Function} [options] - Options or an issue observer callback.
 * @return {BufferGeometry|Object} The accepted geometry.
 * @throws {GeometryAttributeValidationError} When validation rejects the geometry.
 */
function validateGeometryForLoading( geometry, options ) {

	assertValidGeometryAttributes( geometry, options );
	return geometry;

}

export {
	GeometryValidationStatus,
	GeometryValidationCode,
	GeometryAttributeValidationError,
	GeometryAttributeValidator,
	defaultGeometryAttributeValidator as geometryAttributeValidator,
	validateGeometryAttributes,
	assertValidGeometryAttributes,
	validateGeometryForLoading
};

/**
 * @typedef {Object} GeometryAttributeValidatorOptions
 * @property {string} [positionAttribute='position'] - Name of the count anchor attribute.
 * @property {Array<string>} [requiredAttributes=['position','normal','uv']] - Attributes that must exist.
 * @property {Object<string, number>} [expectedItemSizes] - Expected component sizes for known attribute names.
 * @property {number} [maxIssues=32] - Maximum diagnostics retained in the result; the hard cap is 64.
 * @property {Function} [onIssue] - Synchronous observer for every rejected issue, including truncated ones.
 * @property {boolean} [enforceKnownItemSizes=true] - Whether to enforce position=3, normal=3, and uv=2.
 * @property {boolean} [validateAllAttributes=true] - Whether to compare every attribute count with position.
 */

/**
 * @typedef {Object} GeometryAttributeValidationIssue
 * @property {string} code - Stable machine-readable issue code.
 * @property {string|null} attribute - Attribute name, when applicable.
 * @property {string} message - Human-readable diagnostic message.
 * @property {number} [expectedCount] - Expected attribute item count.
 * @property {number} [actualCount] - Observed attribute item count.
 * @property {number} [expectedLength] - Expected scalar array length.
 * @property {number} [actualLength] - Observed scalar array length.
 */

/**
 * @typedef {Object} GeometryAttributeValidationResult
 * @property {boolean} valid - Whether all required checks passed.
 * @property {string} status - One of the {@link GeometryValidationStatus} values.
 * @property {string} classification - Alias of `status`.
 * @property {string} type - Alias of `status`.
 * @property {string} code - Stable result code.
 * @property {string} message - Human-readable summary.
 * @property {number|null} vertexCount - Vertex count derived from the position attribute.
 * @property {number} checkedAttributeCount - Number of attribute descriptors inspected.
 * @property {number} issueCount - Total number of issues observed.
 * @property {Array<GeometryAttributeValidationIssue>} issues - Retained issues, bounded by `maxIssues`.
 * @property {boolean} truncated - Whether additional issues were omitted from `issues`.
 * @property {Array<string>} requiredAttributes - Required attribute names used for the check.
 */
