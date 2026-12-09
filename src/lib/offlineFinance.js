// Financial actions captured offline are not posted until the server validates them.
// Cash disbursements are explicitly recorded as physical cash already handed over.
// Electronic transfers, user permissions and salary configuration remain online-only.
const cash=new Set(['Efectivo Bs','Efectivo USD']);
const positiveInt=n=>Number.isSafeInteger(n)&&n>0&&n<=9000000000000;
const nonnegativeInt=n=>Number.isSafeInteger(n)&&n>=0&&n<=9000000000000;
const employeeTerms=e=>({payMode:e.payMode??null,payCurrency:e.payCurrency??null,salaryCents:e.salaryCents??null,payScheduledDays:e.payScheduledDays??null,driverProfileId:e.driverProfileId??null});
export const offlineFinanceActions=new Set(['expense_create','expense_pay','advance_create','payroll_pay']);
export function financeEnvelope({action,data,db,user,branchId}){
 if(!offlineFinanceActions.has(action))throw Error('Esta operación financiera requiere conexión');
 const permission=action.startsWith('expense_')?'gastos':action==='advance_create'?'vales':'nomina';
 if(user.role!=='owner'&&!user.permissions?.includes(permission)&&!(permission==='nomina'&&user.permissions?.includes('empleados')))throw Error('Sin permiso financiero');
 const fin=structuredClone(data),expected={};let target=null;
 if(action==='expense_create'){
  if(!positiveInt(fin.total)||!nonnegativeInt(fin.paid)||fin.paid>fin.total||!String(fin.description||'').trim()||!['USD','VES'].includes(fin.currency))throw Error('Gasto inválido');
  if(fin.type==='supplier'||fin.supplierId){if(!db.suppliers?.some(s=>s.id===fin.supplierId&&s.active===true))throw Error('Proveedor no confirmado');}
  expected.ingredients=(fin.inventoryReceipts||[]).filter(r=>r.ingredientId).map(r=>{
   const i=db.ingredients?.find(i=>i.id===r.ingredientId);if(!i)throw Error('Ingrediente no confirmado');return {id:i.id,unit:i.unit};
  });
  if(fin.paid===0){fin.method=null;fin.cashBranchId=null;}
  else if(!cash.has(fin.method))throw Error('Pago bancario requiere conexión y verificación');
  if(fin.invoice)target='invoice:'+String(fin.supplierId||'')+':'+String(fin.invoice).trim().toLowerCase();
 }else if(action==='expense_pay'){
  const e=db.expenses?.find(e=>e.id===fin.expenseId);
  if(!e||!positiveInt(fin.amount)||fin.amount>Number(e.balance)||!cash.has(fin.method))throw Error('Abono inválido o requiere verificación online');
  expected.balance=Number(e.balance);expected.currency=e.currency;target='expense:'+e.id;
 }else{
  const e=db.employees?.find(e=>e.id===fin.employeeId&&e.active===true);
  if(!e||fin.method!=='Efectivo Bs')throw Error('Empleado no confirmado o pago no permitido sin conexión');
  expected.employee=employeeTerms(e);
  target='employee:'+e.id;
  if(action==='advance_create'){
   if(!positiveInt(fin.amount)||String(fin.reason||'').trim().length<3)throw Error('Adelanto inválido');
  }else{
   if(!nonnegativeInt(fin.expectedNet)||!nonnegativeInt(fin.advanceCents)||!Number.isSafeInteger(fin.absentDays)||fin.absentDays<0||!/^\d{4}-S\d{2}$/.test(fin.period||''))throw Error('Nómina inválida');
   if(db.payroll?.some(p=>p.employeeId===e.id&&p.period===fin.period))throw Error('Nómina ya liquidada');
   expected.rate=db.settings?.bsPerUsd??null;
   expected.advances=(db.employeeAdvances||[]).filter(a=>a.employeeId===e.id&&a.currency==='VES'&&Number(a.balance)>0).map(a=>({id:a.id,balance:Number(a.balance)}));
   expected.purchases=(db.employeePurchases||[]).filter(a=>a.employeeId===e.id&&a.status==='pending').map(a=>({id:a.id,totalUsd:Number(a.totalUsd)}));
  }
 }
 if(cash.has(fin.method)){
  if(fin.cashBranchId!==branchId)throw Error('Selecciona la caja de la sede de tu jornada');
  const s=db.sessions?.find(s=>s.branchId===branchId&&s.openedBy===user.id&&!s.closedAt);
  if(!s)throw Error('Requiere caja propia previamente confirmada');
  expected.shiftId=s.id;
 }
 return {payload:{branchId,financeData:fin},expected,target};
}
