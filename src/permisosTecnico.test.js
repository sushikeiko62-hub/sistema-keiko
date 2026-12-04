import test from 'node:test';
import assert from 'node:assert/strict';
import {permisoUsuario,PERMISOS_ROL} from './permisos.js';
test('panel técnico solo para administrador activo con permiso explícito',()=>{
 const base={role:'admin',active:true};
 assert.equal(permisoUsuario({...base,permissions:['tecnico']},'tecnico'),true);
 for(const actor of [null,base,{...base,active:false,permissions:['tecnico']},{role:'owner',active:true},{role:'cashier',active:true,permissions:['tecnico']}])assert.equal(permisoUsuario(actor,'tecnico'),false);
 assert.equal(PERMISOS_ROL.admin.includes('tecnico'),false);
});
test('permiso técnico no concede acceso a otros módulos',()=>{
 const tech={role:'admin',active:true,permissions:['tecnico']};
 for(const page of ['ventas','caja','usuarios','divisas','empleados'])assert.equal(permisoUsuario(tech,page),false);
});
