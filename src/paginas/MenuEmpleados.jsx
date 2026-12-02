import {useState} from 'react';
import {useApp,uid,money,stockOf,changeStock} from '../store';
import {Heading,ProductTile,CartRows,addItem,Empty} from '../componentes/Comunes';
import Autorizacion from '../componentes/Autorizacion';
export default function MenuEmpleados(){
 const {db,update,user,cloudConfigured,employeePurchaseWithManager}=useApp();const [employeeId,setEmployeeId]=useState('');const [items,setItems]=useState([]);const [query,setQuery]=useState('');const [pending,setPending]=useState(false);const [msg,setMsg]=useState('');
 const total=items.reduce((n,x)=>n+x.qty*x.price,0);
 const approve=()=>{
  const required=new Map();for(const it of items){const product=db.products.find(p=>p.id===it.productId);for(const r of product?.recipe||[]){required.set(r.ingredientId,(required.get(r.ingredientId)||0)+r.quantity*it.qty);}}
  for(const [id,q] of required){const ins=db.ingredients.find(i=>i.id===id);if(!ins||stockOf(db,id)<q){setMsg('Inventario insuficiente para '+(ins?.name||id));setPending(false);return;}}
  update(s=>{s.employeePurchases.unshift({id:uid(),employeeId,items:structuredClone(items),totalUsd:total,at:new Date().toISOString(),sellerId:user.id,status:'pending',branchId:s.settings.activeBranchId||'central'});
   for(const [id,q] of required){const ing=s.ingredients.find(i=>i.id===id);changeStock(s,id,s.settings.activeBranchId||'central',-q);s.stockMovements.unshift({id:uid(),at:new Date().toISOString(),ingredientId:id,qty:-q,reason:'Consumo de empleado',by:user.name,branchId:s.settings.activeBranchId||'central'});}return s;});
  setItems([]);setPending(false);setMsg('Consumo autorizado, registrado para descuento posterior en nómina. No ingresa dinero en caja.');
 };
 return <><Heading title="Menú para empleados" subtitle="Precios normales del menú; consumo autorizado y descuento posterior en nómina."/>
 <div className="two-cols"><section className="panel"><label>Buscar producto<input placeholder="Buscar sushi o bebida" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="product-grid">{db.products.filter(p=>p.available&&p.name.toLowerCase().includes(query.toLowerCase())).map(p=><ProductTile key={p.id} product={p} onAdd={()=>setItems(v=>addItem(v,p))}/>)}</div></section>
 <section className="panel"><h2>Consumo del trabajador</h2><label>Empleado<select value={employeeId} onChange={e=>setEmployeeId(e.target.value)}><option value="">Seleccionar trabajador</option>{db.employees.filter(e=>e.active).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
 {items.length?<CartRows items={items} setItems={setItems}/>:<Empty text="Agrega un producto del menú"/>}
 <div className="cart-total"><span>Total sin descuento</span><strong>{money(total)}</strong></div>
 <button className="btn primary full" disabled={!employeeId||!items.length} onClick={()=>setPending(true)}>Solicitar autorización</button>
 <p className="help">La venta a crédito del empleado no se suma como efectivo de caja; se registra como cuenta por cobrar hasta el pago de nómina.</p></section></div>
 {msg&&<div className="feedback">{msg}</div>}
 <section className="panel"><h2>Consumos registrados</h2>{db.employeePurchases.map(p=><div className="list-line" key={p.id}><div><strong>{db.employees.find(e=>e.id===p.employeeId)?.name||'Empleado'}</strong><small>{new Date(p.at).toLocaleString('es-VE')} · {p.status==='pending'?'Pendiente de nómina':'Descontado'}</small></div><strong>{money(p.totalUsd)}</strong></div>)}</section>
 {pending&&<Autorizacion accion="consumo de empleado" detalle={'Autorizar '+money(total)+' para descuento posterior en nómina'} onCancel={()=>setPending(false)} onApprove={approve} onAuthorize={cloudConfigured ? async(email,password,mfaCode)=>{
    try {await employeePurchaseWithManager(email,password,mfaCode,employeeId,items);setItems([]);setPending(false);setMsg('Consumo registrado para descuento posterior en nómina, con autorización verificada.');}
    catch(e){setMsg(e.message);throw e;}
  } : undefined}/>}</>;
}