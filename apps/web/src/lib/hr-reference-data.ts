import type { OrganizationNode } from '@ttl-hr/contracts';

export type OrganizationPositionOption={id:string;name:string;departmentId:string;departmentName:string};

export function organizationPositionOptions(nodes:OrganizationNode[]):OrganizationPositionOption[] {
  const visit=(items:OrganizationNode[],department:{id:string;name:string}|null):OrganizationPositionOption[]=>items.flatMap((node)=>{
    if(node.effectiveStatus!=='active')return [];
    if(node.kind==='position'){
      const owner=department??{id:'leadership',name:'Руководство'};
      return [{id:node.id,name:node.name,departmentId:owner.id,departmentName:owner.name},...visit(node.children,department)];
    }
    return visit(node.children,{id:node.id,name:node.name});
  });
  return visit(nodes,null);
}

export function organizationDepartments(options:OrganizationPositionOption[]):Array<{id:string;name:string}> {
  return [...new Map(options.map((option)=>[option.departmentId,{id:option.departmentId,name:option.departmentName}])).values()]
    .sort((left,right)=>left.name.localeCompare(right.name,'ru'));
}
