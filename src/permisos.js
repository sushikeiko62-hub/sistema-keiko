/** PERMISOS POR PANTALLA: en producción se validan también en el servidor. */
export const PANTALLAS = [
 ['principal','Panel principal'], ['ventas','Ventas'], ['caja','Caja'],
 ['menu','Menú de productos'], ['mesas','Mesas y QR'], ['cocina','Cocina'],
 ['delivery','Delivery'], ['sucursal','Inventario'], ['recetas','Recetas'],
 ['empleados','Personal y nómina'], ['consumos','Menú empleados'],
 ['reportes','Reportes'], ['divisas','Compra y venta de dólares'], ['sucursales','Sucursales'], ['usuarios','Usuarios'],
 ['configuraciones','Configuraciones']
];
export const PERMISOS_ROL = {
 owner: PANTALLAS.map(([id])=>id),
 admin: PANTALLAS.filter(([id])=>id!=='divisas').map(([id])=>id),
 cashier: ['ventas','caja','mesas','delivery','consumos'],
 branch: ['sucursal','recetas'],
 kitchen: ['cocina']
};
export function permisoUsuario(user,pagina){
 if(pagina==='estado-pedidos')return true;
 if(!user || !user.active)return false;
 if(user.role==='owner')return true;
 return (user.permissions ?? PERMISOS_ROL[user.role] ?? []).includes(pagina);
}
