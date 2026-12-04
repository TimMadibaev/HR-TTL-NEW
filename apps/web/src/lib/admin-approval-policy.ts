export async function getAdminApprovalPolicy(): Promise<boolean> {
  const response = await fetch('/api/v1/admin-approval-policy',{credentials:'same-origin',cache:'no-store'});
  if (!response.ok) throw new Error('Не удалось загрузить настройку согласования.');
  const data = await response.json() as {enabled:boolean};
  return data.enabled;
}

export async function setAdminApprovalPolicy(enabled:boolean,csrfToken:string): Promise<boolean> {
  const response = await fetch('/api/v1/admin-approval-policy',{method:'PATCH',credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({enabled})});
  if (!response.ok) throw new Error('Не удалось сохранить настройку согласования.');
  const data = await response.json() as {enabled:boolean};
  return data.enabled;
}
