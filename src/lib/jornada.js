// La sede de jornada es confirmada en el servidor para cuentas reales; nunca cambia el perfil ni el estado POS compartido.
import {fechaVenezuela} from './corteDelivery.js';
export const SESSION_KEY='keiko-jornada-v52';
export const esAdministrador=u=>!!u?.active&&['owner','admin','manager'].includes(u.role);
export const sedesAutorizadas=(u,branches=[])=>u?.active?branches.filter(b=>b.active===true):[];
export function validarJornada(u,branches,mode,branchId=null){
 if(!u?.active)throw Error('Cuenta inactiva.');
 if(mode!=='worker'&&mode!=='admin')throw Error('Selecciona una modalidad de acceso.');
 if(mode==='admin'&&!esAdministrador(u))throw Error('Esta cuenta no tiene acceso administrativo.');
 if(mode==='worker'||branchId!==null){
  if(!sedesAutorizadas(u,branches).some(b=>b.id===branchId))throw Error('Selecciona una sede activa autorizada para tu cuenta.');
 }
 return {userId:u.id,mode,branchId,day:fechaVenezuela()};
}
export function jornadaVigente(u,branches,jornada){
 if(!jornada||jornada.userId!==u?.id||jornada.day!==fechaVenezuela())return null;
 try{return validarJornada(u,branches,jornada.mode,jornada.branchId);}catch{return null;}
}
export const PANELES_SEDE=['ventas','caja','mesas','cocina','delivery','mis-delivery','empleados','consumos','nomina','vales','divisas'];
export function conSede(db,jornada){return {...db,settings:{...db.settings,activeBranchId:jornada?.branchId??null}};}
