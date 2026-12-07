// Server-side account provisioning policy. Never trust a client's role or permission list.
export const canCreateUser = actor => !!actor?.active && (actor.role==='owner'||(actor.role==='manager'&&Array.isArray(actor.permissions)&&actor.permissions.includes('usuarios')));
export function authorizeUserCreation(actor,role,permissions){
 if(!canCreateUser(actor))return false;
 if(!['manager','cashier','branch','kitchen','delivery'].includes(role)||!Array.isArray(permissions))return false;
 if(actor.role==='owner')return true;
 // Creating further administrators and delegating user administration/technical access stays with the owner.
 if(role==='manager')return false;
 return permissions.every(p=>typeof p==='string'&&!['usuarios','tecnico','respaldos'].includes(p)&&actor.permissions.includes(p));
}
