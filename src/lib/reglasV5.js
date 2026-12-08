// Reglas de dominio V5. Importes en céntimos de la moneda indicada.
// Sin acceso directo a la base: el servidor deberá repetir estas validaciones
// dentro de una transacción y persistir las operaciones con idempotencia.
export const METODOS_V5=Object.freeze(['Punto de venta','Pago móvil','Transferencia','Efectivo Bs','Efectivo USD','Zelle','Zinli']);
export const PERMISOS_V5=Object.freeze({reasignar:'delivery_reassign',gastos:'expenses_manage',adelantos:'employee_advances',liquidar:'delivery_settle',descuento:'sales_discount'});
function requireThat(ok,message){if(!ok)throw new Error(message);}
function cents(n,allowZero=false){requireThat(Number.isSafeInteger(n)&&n>=(allowZero?0:1),'Importe inválido');return n;}
function add(a,b){return cents(a+b,true);}
function actorOk(actor,branch,permission){return !!actor?.active&&(actor.role==='owner'||(actor.branchId===branch&&(actor.permissions||[]).includes(permission)));}
function requireActor(actor,branch,permission){requireThat(actorOk(actor,branch,permission),'Operación no autorizada');}
function payMethod(method){requireThat(METODOS_V5.includes(method),'Método inválido');return method;}
function currency(code){requireThat(['USD','VES'].includes(code),'Moneda inválida');return code;}
function compatible(method,code){payMethod(method);currency(code);requireThat(!(['Efectivo USD','Zelle','Zinli'].includes(method)&&code!=='USD')&&!(['Efectivo Bs','Pago móvil','Punto de venta'].includes(method)&&code!=='VES'),'Moneda no compatible');}
export function calcularDescuento(total,porcentaje,actor,branch){
 cents(total,true);requireThat(Number.isInteger(porcentaje)&&porcentaje>=0&&porcentaje<=100,'Descuento fuera de rango');
 if(porcentaje>0)requireActor(actor,branch,PERMISOS_V5.descuento);
 const descuento=Number((BigInt(total)*BigInt(porcentaje)+50n)/100n);
 return {total,porcentaje,descuento,neto:total-descuento,autorizadoPor:porcentaje?actor.id:null};
}
export function pedidosRepartidor(orders,actor){
 if(!actor?.active||actor.role!=='delivery')return [];
 return orders.filter(o=>o.driverId===actor.id&&o.branchId===actor.branchId);
}
export function reasignarPedido(order,driver,actor){
 requireActor(actor,order.branchId,PERMISOS_V5.reasignar);
 requireThat(['assigned','on_way'].includes(order.status)&&!order.receivedCents,'Pedido no reasignable');
 requireThat(driver?.active&&driver.role==='delivery'&&driver.branchId===order.branchId&&driver.id!==order.driverId,'Repartidor no válido');
 return {...order,driverId:driver.id,status:'assigned',reassignments:[...(order.reassignments||[]),{from:order.driverId,to:driver.id,by:actor.id}]};
}
export function confirmarDivisas(order,actor,shift,amount){
 requireActor(actor,order.branchId,'ventas');
 requireThat(shift?.open&&shift.branchId===order.branchId&&shift.userId===actor.id,'Caja abierta del usuario requerida');
 requireThat(order.status==='delivered','Pedido no entregado');
 const due=cents(order.cashUsdCents,true),received=cents(order.receivedCents||0,true);
 requireThat(cents(amount)<=due-received,'Monto excede saldo pendiente');
 return {order:{...order,receivedCents:add(received,amount)},movement:{orderId:order.id,shiftId:shift.id,branchId:order.branchId,method:'Efectivo USD',currency:'USD',amount,kind:'delivery_cash_receipt',by:actor.id}};
}
export function liquidarCarrera(order,actor){
 requireActor(actor,order.branchId,PERMISOS_V5.liquidar);
 requireThat(order.status==='delivered'&&!order.settled,'Carrera no liquidable');
 requireThat(cents(order.receivedCents||0,true)===cents(order.cashUsdCents||0,true),'Divisas pendientes');
 return {...order,settled:true,settledBy:actor.id};
}
export function registrarGasto(input,actor){
 requireActor(actor,input.branchId,PERMISOS_V5.gastos);
 requireThat(['supplier','purchase','other'].includes(input.type)&&!!input.description?.trim(),'Gasto inválido');
 requireThat(input.type!=='supplier'||!!input.supplierId,'Proveedor obligatorio');
 const total=cents(input.total),paid=cents(input.paid||0,true);currency(input.currency);
 requireThat(paid<=total,'Pago excede total');
 if(paid)compatible(input.method,input.currency);
 return {...input,total,paid,balance:total-paid,status:paid===total?'paid':paid?'partial':'pending',by:actor.id};
}
export function abonarGasto(expense,amount,method,actor){
 requireActor(actor,expense.branchId,PERMISOS_V5.gastos);compatible(method,expense.currency);
 requireThat(cents(amount)<=expense.balance,'Abono excede deuda');
 const paid=add(expense.paid,amount),balance=expense.total-paid;
 return {expense:{...expense,paid,balance,status:balance?'partial':'paid'},movement:{expenseId:expense.id,amount,method,currency:expense.currency,kind:'expense_payment',by:actor.id}};
}
export function registrarAdelanto(input,employee,actor){
 requireActor(actor,employee.branchId,PERMISOS_V5.adelantos);
 requireThat(employee.active&&employee.id===input.employeeId&&employee.branchId===input.branchId,'Empleado inválido');
 const amount=cents(input.amount);compatible(input.method,input.currency);
 return {...input,amount,balance:amount,by:actor.id};
}
export function descontarAdelanto(advance,amount,payroll,actor){
 requireActor(actor,advance.branchId,PERMISOS_V5.adelantos);
 requireThat(payroll.employeeId===advance.employeeId&&payroll.branchId===advance.branchId&&payroll.currency===advance.currency&&!payroll.closed,'Nómina incompatible');
 requireThat(cents(amount)<=advance.balance&&amount<=payroll.net,'Descuento excede saldo');
 return {advance:{...advance,balance:advance.balance-amount},payroll:{...payroll,net:payroll.net-amount},deduction:{advanceId:advance.id,payrollId:payroll.id,amount,by:actor.id}};
}

/** Nómina por periodo: salario y consumos en céntimos Bs.
 * Días programados y ausencias no remuneradas se confirman manualmente.
 * No se deducen permisos remunerados ni ausencias justificadas automáticamente.
 */
export function calcularNomina({salario,consumos=0,adelantos=0,diasProgramados,diasFaltados=0}){
 cents(salario,true);cents(consumos,true);cents(adelantos,true);
 requireThat(Number.isInteger(diasProgramados)&&diasProgramados>0&&diasProgramados<=366,'Días programados inválidos');
 requireThat(Number.isInteger(diasFaltados)&&diasFaltados>=0&&diasFaltados<=diasProgramados,'Días faltados inválidos');
 const d=BigInt(diasProgramados);
 const ausencia=Number((BigInt(salario)*BigInt(diasFaltados)+d/2n)/d);
 const descuento=add(add(consumos,adelantos),ausencia);
 requireThat(descuento<=salario,'Descuentos superiores al salario');
 return {salario,consumos,adelantos,diasProgramados,diasFaltados,ausencia,descuento,neto:salario-descuento};
}
export function cambiarAccesoUsuario(actor,target,active){
 requireThat(actor?.active&&actor.role==='owner','Solo el dueño administra accesos');
 requireThat(target?.id&&target.id!==actor.id&&target.role!=='owner','No se puede desactivar al dueño');
 requireThat(typeof active==='boolean','Estado inválido');
 return {...target,active};
}

/** Modalidad de remuneración independiente de la cuenta de acceso.
 * El dueño fija el salario por periodo o el pago variable por entrega.
 */
export function configurarRemuneracion(employee,config,actor){
 requireThat(actor?.active&&actor.role==='owner','Solo el dueño configura la remuneración');
 requireThat(employee?.id&&employee.active,'Empleado inválido');
 requireThat(['salary','delivery'].includes(config.mode),'Modalidad inválida');
 if(config.mode==='delivery')return {...employee,payMode:'delivery',salaryCents:null,payPeriodDays:null,payCurrency:null};
 const salaryCents=cents(config.salaryCents);
 requireThat(['USD','VES'].includes(config.currency)&&config.periodDays===7,'Salario semanal: indica USD o VES');
 const scheduledDays=config.scheduledDays??7;
 requireThat(Number.isInteger(scheduledDays)&&scheduledDays>=1&&scheduledDays<=7,'Días programados de la semana inválidos');
 return {...employee,payMode:'salary',salaryCents,payPeriodDays:7,payScheduledDays:scheduledDays,payCurrency:config.currency};
}
export function calcularNominaEmpleado(employee,{consumos=0,adelantos=0,diasFaltados=0}={}){
 requireThat(employee?.payMode==='salary','El repartidor se liquida por entregas, no por salario');
 return {...calcularNomina({salario:employee.salaryCents,consumos,adelantos,diasProgramados:employee.payScheduledDays??employee.payPeriodDays,diasFaltados}),currency:employee.payCurrency};
}
/** Los importes de la carrera y del recargo al cliente son independientes.
 * El recargo se acuerda y registra en ventas ANTES de cobrar el pedido.
 */
export function cotizarEntrega({route,driverFeeCents,driverCurrency,customerFeeCents=0,routeReason=''}){
 requireThat(['normal','extended'].includes(route),'Tipo de ruta inválido');
 cents(driverFeeCents);currency(driverCurrency);cents(customerFeeCents,true);
 requireThat(route==='extended'||customerFeeCents===0,'El delivery normal es gratuito para el cliente');
 requireThat(route!=='extended'||routeReason.trim().length>=3,'Indica el motivo de la ruta extendida');
 return {route,driverFeeCents,driverCurrency,customerFeeCents,customerCurrency:'USD',routeReason:route==='extended'?routeReason.trim():''};
}
export function asignarEntrega(order,driver,quote,actor){
 requireActor(actor,order.branchId,'delivery');
 requireThat(order.origin==='delivery'&&order.status==='ready'&&!order.driverId,'Pedido no disponible para asignar');
 requireThat(driver?.active&&driver.role==='delivery'&&driver.payMode==='delivery'&&driver.branchId===order.branchId,'Repartidor inválido');
 const fee=cotizarEntrega(quote);
 requireThat(fee.customerFeeCents===(order.customerFeeCents||0),'El recargo al cliente debe estar confirmado en ventas');
 return {...order,...fee,driverId:driver.id,status:'assigned',assignedBy:actor.id};
}
export function resumenCarreras(orders,driverId){
 const result={USD:{eligible:0,blocked:0,paid:0},VES:{eligible:0,blocked:0,paid:0}};
 const seen=new Set();
 for(const order of orders){
  if(order.driverId!==driverId||order.status!=='delivered'||seen.has(order.id))continue;
  seen.add(order.id);
  const cur=currency(order.driverCurrency),amount=cents(order.driverFeeCents);
  const bucket=order.settled?'paid':cents(order.receivedCents||0,true)===cents(order.cashUsdCents||0,true)?'eligible':'blocked';
  result[cur][bucket]=add(result[cur][bucket],amount);
 }
 return result;
}
