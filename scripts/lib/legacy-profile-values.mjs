export function canonicalMaritalStatus(value) {
  if (value === null) return null;
  const statuses = {
    ms_001: 'married', ms_002: 'single', ms_003: 'divorced',
    status: 'single', status_2: 'married',
  };
  if (!statuses[value]) throw new Error('Legacy profile contains an unknown marital status');
  return statuses[value];
}

export function canonicalWorkCity(value) {
  return value === 'г.Душанбе' ? 'Душанбе' : value;
}

export function canonicalWorkOffice(value) {
  return value === 'Главный офис' ? 'Головной офис' : value;
}
