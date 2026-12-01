/** Permisos individuales; la autorización definitiva debe validarse en Supabase. */
export const PANTALLAS = [
 ['principal','Panel principal'],['ventas','Ventas'],['caja','Caja'],
 ['menu','Menú de productos'],['mesas','Mesas y QR'],['cocina','Cocina'],
 ['delivery','Delivery'],['sucursal','Inventario'],['recetas','Recetas'],
 ['empleados','Personal y nómina'],['consumos','Menú empleados'],
 ['reportes','Reportes'],['sucursales','Sucursales'],['usuarios','Usuarios'],
 ['configuraciones','Configuraciones']
];
export const PERMISOS_ROL = {owner:PANTALLAS.map(([id])=>id)};
export function permisoUsuario(user,pagina){
 if(pagina==='estado-pedidos')return true;
 if(!user?.active)return false;
 if(user.id==='u-owner' || user.role==='owner')return true;
 return Array.isArray(user.permissions) && user.permissions.includes(pagina);
}
