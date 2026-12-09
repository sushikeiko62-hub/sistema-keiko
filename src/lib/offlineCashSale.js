// Captura local de una venta en efectivo. No representa una venta confirmada en Supabase.
import { calcularCobroKeiko } from './cobroKeiko.js';
import { tasaOperativaBs } from './redondeoBs.js';
import { newEntry } from './offlineJournal.js';
import { fechaVenezuela } from './corteDelivery.js';

const cents=n=>Math.round(Number(n)*100);
const cash=new Set(['Efectivo Bs','Efectivo USD']);
export function prepareOfflineCashSale({user,jornada,db,items,payments,details={},requestId,now=new Date().toISOString()}){
 if(!user?.active||!(user.role==='owner'||(user.permissions||[]).includes('ventas')))throw Error('Sin permiso de ventas');
 if(!jornada?.branchId||jornada.userId!==user.id||jornada.day!==fechaVenezuela(new Date(now)))throw Error('Jornada no vigente');
 const branchId=jornada.branchId;
 if(!db.branches?.some(b=>b.id===branchId&&b.active===true))throw Error('Sucursal inactiva');
 const origin=details.origin||'local';
 if(!['local','delivery'].includes(origin))throw Error('Origen no permitido sin conexión');
 const tableId=origin==='local'?(details.tableId||null):null;
 if(tableId&&!db.tables?.some(t=>t.id===tableId&&t.active===true&&(t.branchId||'central')===branchId))throw Error('Mesa no confirmada en esta sede');
 const contact=origin==='delivery'?{customer:String(details.customer||'').trim(),address:String(details.address||'').trim(),phone:String(details.phone||'').trim()}:{};
 if(origin==='delivery'&&(!contact.customer||contact.customer.length>100||!contact.address||contact.address.length>300||!contact.phone||contact.phone.length>40))throw Error('Completa los datos del delivery pagado en efectivo');
 const shifts=(db.sessions||[]).filter(s=>s.branchId===branchId&&!s.closedAt&&s.openedBy===user.id);
 if(shifts.length!==1)throw Error('Requiere una caja propia previamente confirmada');
 if(!Array.isArray(items)||items.length<1||items.length>30)throw Error('Carrito inválido');
 let quantity=0,total=0;
 const catalog=items.map(i=>{
  const p=db.products?.find(x=>x.id===i.productId&&x.available===true);
  if(!p||!Number.isInteger(i.qty)||i.qty<1||i.qty>20||!Number.isFinite(Number(p.price))||p.price<0||p.price>10000)throw Error('Artículo no disponible o inválido');
  quantity+=i.qty;total+=cents(p.price)*i.qty;
  const note=String(i.note||'');if(note.length>300)throw Error('Nota demasiado larga');
  return {productId:p.id,qty:i.qty,note,priceCents:cents(p.price)};
 });
 if(quantity>60||total<=0)throw Error('Cantidad o total inválido');
 if(!Array.isArray(payments)||payments.length<1||payments.length>8||payments.some(p=>!cash.has(p.method)||!Number.isFinite(Number(p.amountEntered))||Number(p.amountEntered)<=0||Number(p.amountEntered)>999999999||Math.abs(Number(p.amountEntered)*100-cents(p.amountEntered))>1e-5))throw Error('Sin conexión solo se admiten importes de efectivo válidos');
 const usesBs=payments.some(p=>p.method==='Efectivo Bs');
 const rate=tasaOperativaBs(db.settings?.bsPerUsd);
 const meta=db.settings?.bcvRateMeta;
 if(usesBs&&(!rate||meta?.moneda!=='EUR'||!meta.consultadoEn||!Number.isFinite(Date.parse(meta.consultadoEn))||Date.parse(now)-Date.parse(meta.consultadoEn)>86400000||Date.parse(meta.consultadoEn)>Date.parse(now)))throw Error('Tasa euro BCV no verificada o desactualizada');
 const rows=payments.map((p,i)=>({id:String(i),method:p.method,amountEntered:Number(p.amountEntered)}));
 const built=calcularCobroKeiko(rows,rate,total/100,usesBs);
 const quote={totalCents:total,rate:usesBs?rate:null,changeBs:built.changeBs,changeUsdCents:cents(built.changeUsd)};
 return newEntry({scope:{userId:user.id,branchId},action:'offline_cash_sale',id:requestId,now,data:{userId:user.id,branchId,sessionId:shifts[0].id,workDay:jornada.day,capturedAt:now,origin,tableId,...contact,items:catalog,payments:rows.map(({method,amountEntered})=>({method,amountEntered})),quote},projection:{totalCents:total,status:'pending_sync'}});
}
