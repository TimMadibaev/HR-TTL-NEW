function decodeMysqlString(token) {
  const value = token.trim();
  if (/^null$/i.test(value)) return null;
  if (!(value.startsWith("'") && value.endsWith("'"))) return value;
  let result = '';
  for (let index = 1; index < value.length - 1; index += 1) {
    const char = value[index];
    if (char !== '\\') {
      result += char;
      continue;
    }
    index += 1;
    const escaped = value[index];
    result += ({ '0': '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a' })[escaped] ?? escaped ?? '';
  }
  return result;
}

function splitMysqlTuple(tuple) {
  const values = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < tuple.length; index += 1) {
    const char = tuple[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && char === '\\') {
      escaped = true;
      continue;
    }
    if (char === "'") quoted = !quoted;
    if (char === ',' && !quoted) {
      values.push(decodeMysqlString(tuple.slice(start, index)));
      start = index + 1;
    }
  }
  values.push(decodeMysqlString(tuple.slice(start)));
  return values;
}

function parseTuples(valuesSql) {
  const tuples = [];
  let quoted = false;
  let escaped = false;
  let depth = 0;
  let start = -1;
  for (let index = 0; index < valuesSql.length; index += 1) {
    const char = valuesSql[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && char === '\\') {
      escaped = true;
      continue;
    }
    if (char === "'") {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (char === '(') {
      if (depth === 0) start = index + 1;
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth < 0) throw new Error('Malformed INSERT tuple');
      if (depth === 0 && start >= 0) tuples.push(valuesSql.slice(start, index));
    }
  }
  if (quoted || depth !== 0) throw new Error('Unterminated INSERT values');
  return tuples;
}

export function parseMysqlTableInserts(sql, tableName) {
  const escapedTable = tableName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(`INSERT\\s+INTO\\s+\`${escapedTable}\`\\s*\\(([^)]*)\\)\\s*VALUES\\s*([\\s\\S]*?);`, 'gi');
  const rows = [];
  let match;
  while ((match = expression.exec(sql)) !== null) {
    const columns = [...match[1].matchAll(/`([^`]+)`/g)].map((item) => item[1]);
    if (columns.length === 0) throw new Error(`INSERT for ${tableName} has no column list`);
    for (const tuple of parseTuples(match[2])) {
      const values = splitMysqlTuple(tuple);
      if (values.length !== columns.length) {
        throw new Error(`INSERT for ${tableName} has ${values.length} values for ${columns.length} columns`);
      }
      rows.push(Object.fromEntries(columns.map((column, index) => [column, values[index]])));
    }
  }
  if (rows.length === 0) throw new Error(`No INSERT rows found for ${tableName}`);
  return rows;
}

