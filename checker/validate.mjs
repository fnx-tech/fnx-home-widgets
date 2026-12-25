const typeOf = (value) => {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return Number.isInteger(value) ? 'integer' : typeof value;
};

const typeMatches = (want, value) => {
  const got = typeOf(value);
  return want === got || (want === 'number' && got === 'integer');
};

const join = (path, key) => (path ? `${path}.${key}` : String(key));

/** Checks a value against the subset of JSON Schema that widget.schema.json uses. Errors are { path, kind } with kind missing, unknown or invalid. */
export function validate(value, schema, path = '', errors = []) {
  if (schema.type && !typeMatches(schema.type, value)) {
    errors.push({ path, kind: 'invalid' });
    return errors;
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push({ path, kind: 'invalid' });
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push({ path, kind: 'invalid' });
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push({ path, kind: 'invalid' });
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({ path, kind: 'invalid' });
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({ path, kind: 'invalid' });
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push({ path, kind: 'invalid' });
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({ path, kind: 'invalid' });
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) errors.push({ path, kind: 'invalid' });
    if (schema.items) {
      for (const [index, item] of value.entries()) validate(item, schema.items, `${path}[${index}]`, errors);
    }
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push({ path: join(path, key), kind: 'missing' });
    }
    for (const key of Object.keys(value)) {
      const child = Object.hasOwn(schema.properties ?? {}, key) ? schema.properties[key] : undefined;
      if (child) validate(value[key], child, join(path, key), errors);
      else if (schema.additionalProperties === false) errors.push({ path: join(path, key), kind: 'unknown' });
    }
  }
  return errors;
}
