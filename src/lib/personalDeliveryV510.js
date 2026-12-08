// Identidad explícita: nunca asociar personas únicamente por nombre.
export function deliveryPayrollPeople(db,{includeInactive=false}={}){
 const profiles=db.payrollDrivers??(db.users||[]).filter(u=>u.role==='delivery');
 const employees=db.employees||[];
 const result=profiles.map(p=>{
  const linked=employees.find(e=>e.driverProfileId===p.id||e.id===p.id);
  return {...linked,id:linked?.id||p.id,name:linked?.name||p.name||'Repartidor',payMode:'delivery',driverProfileId:p.id,active:p.active!==false&&(!linked||linked.active!==false),virtual:!linked};
 });
 for(const e of employees.filter(e=>e.payMode==='delivery'&&!result.some(p=>p.id===e.id)))result.push({...e,driverProfileId:null,unlinked:true});
 return includeInactive?result:result.filter(e=>e.active);
}
export function driverAdvanceRows(db,driver){
 const profile=driver.driverProfileId||driver.id;
 return (db.employeeAdvances||[]).filter(a=>a.currency==='VES'&&(a.employeeId===driver.id||a.employeeId===profile));
}
export function driverAdvanceBalance(db,id){
 if(db.driverAdvanceBalances&&Object.hasOwn(db.driverAdvanceBalances,id))return Number(db.driverAdvanceBalances[id]||0);
 const linked=(db.employees||[]).find(e=>e.driverProfileId===id||e.id===id);
 return driverAdvanceRows(db,{id:linked?.id||id,driverProfileId:id}).reduce((n,a)=>n+Math.max(0,Number(a.balance||0)),0);
}
export function resumenPagoDelivery(db,id){
 const result={VES:{pending:0,blocked:0,paid:0,deducted:0,count:0},USD:{pending:0,blocked:0,paid:0,deducted:0,count:0}};
 for(const o of db.deliveryPayrollOrders??db.orders??[]){if(o.driverId!==id||o.status!=='delivered'||!result[o.driverCurrency])continue;const t=result[o.driverCurrency];const fee=Number(o.driverFeeCents||0);if(o.settled){t.paid+=Number(o.settledNetCents??fee);t.deducted+=Number(o.driverAdvanceCents||0);}else if(Number(o.cashUsdCents||0)===Number(o.receivedCents||0)){t.pending+=fee;t.count++;}else t.blocked+=fee;}
 return result;
}
