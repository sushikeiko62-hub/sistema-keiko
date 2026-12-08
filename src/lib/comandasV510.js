export const comandaOrigen=o=>o.origin==='delivery'?'Delivery':o.tableId?'Mesa QR':'Local';
export function filtrarComandas(orders,{branch='',day='',status='',origin='',search='',employee=''}={}){
 const q=search.trim().toLowerCase();
 return (orders||[]).filter(o=>(!branch||(o.branchId||'central')===branch)&&(!day||fechaComanda(o.createdAt)===day)&&(!status||o.status===status)&&(!origin||comandaOrigen(o)===origin)&&(!employee||[o.createdBy,o.cashierId,o.preparedBy,o.readyBy,o.deliveredBy].includes(employee))&&(!q||[o.id,...(o.items||[]).map(i=>i.name)].some(x=>String(x||'').toLowerCase().includes(q)))).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
}
export function fechaComanda(at){if(!at||!Number.isFinite(Date.parse(at)))return '';const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at));return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');}
export function vueltoReal(payments=[]){return payments.reduce((a,p)=>({bs:a.bs+Number(p.changeBs||0),usd:a.usd+Number(p.changeUsd||0)}),{bs:0,usd:0});}
export function recetaComanda(item,products=[],ingredients=[]){if(Array.isArray(item.recipeSnapshot))return {historical:true,rows:item.recipeSnapshot};const p=products.find(p=>p.id===item.productId);return {historical:false,rows:(p?.recipe||[]).map(r=>({name:ingredients.find(i=>i.id===r.ingredientId)?.name||'Ingrediente',unit:ingredients.find(i=>i.id===r.ingredientId)?.unit||'',quantity:r.quantity}))};}
