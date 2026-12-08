/** PERMISOS POR PANTALLA: en producción se validan también en el servidor. */
export const PANTALLAS = [
 ['principal','Panel principal'], ['ventas','Ventas'], ['caja','Caja'],
 ['menu','Menú de productos'], ['mesas','Mesas y QR'], ['cocina','Cocina'],
 ['delivery','Delivery'], ['sucursal','Inventario'], ['recetas','Recetas'],
 ['comandas','Historial de comandas'], ['empleados','Personal y asistencia'], ['consumos','Menú empleados'],
 ['reportes','Reportes'], ['divisas','Compra y venta de dólares'], ['sucursales','Sucursales'], ['usuarios','Usuarios'],
 ['gastos','Gastos y compras'], ['nomina','Nómina semanal de empleados'], ['vales','Vales y adelantos'], ['configuraciones','Configuraciones'], ['tecnico','Panel técnico privado']
];
export const PERMISOS_ESPECIALES = [
 ['sales_discount','Autorizar descuentos de venta'],['sales_cancel','Autorizar anulaciones'],['sales_edit','Autorizar cambios de comandas'],
 ['delivery_reassign','Reasignar pedidos'],['delivery_settle','Liquidar carreras']
];
export const PANELES_DUENO=['respaldos'];
export const PERMISOS_CONFIGURABLES=[...PANTALLAS,...PERMISOS_ESPECIALES];
export const PERMISOS_ROL = {
 owner: PANTALLAS.map(([id])=>id),
 admin: PANTALLAS.filter(([id])=>!['divisas','tecnico','gastos','nomina','vales'].includes(id)).map(([id])=>id),
 cashier: ['ventas','caja','mesas','delivery','consumos'],
 branch: ['sucursal','recetas'],
 kitchen: ['cocina']
};
export function permisoUsuario(user,pagina){
 if(pagina==='estado-pedidos')return true;
 if(!user || !user.active)return false;
 // El acceso técnico no se deriva de ser dueño o administrador.
 if(user.role==='delivery')return pagina==='mis-delivery';
 if(pagina==='mis-delivery'||pagina==='proveedores')return false;
 if(PANELES_DUENO.includes(pagina))return user.role==='owner';
 if(pagina==='cuentas-por-pagar')return user.role==='owner'||(user.permissions||[]).includes('gastos');
 if(pagina==='comandas')return user.role==='owner'||(user.permissions??PERMISOS_ROL[user.role]??[]).some(v=>v==='comandas'||v==='ventas'||v==='cocina');
 if(pagina==='nomina')return user.role==='owner'||(user.permissions??PERMISOS_ROL[user.role]??[]).some(v=>v==='nomina'||v==='empleados');
 if(pagina==='tecnico')return user.role==='admin'&&(user.permissions||[]).includes('tecnico');
 if(user.role==='owner')return true;
 return (user.permissions ?? PERMISOS_ROL[user.role] ?? []).includes(pagina);
}
