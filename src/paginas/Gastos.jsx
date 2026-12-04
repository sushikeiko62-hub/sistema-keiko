import {useState} from 'react';
import {useApp,uid} from '../store';
import {Heading} from '../componentes/Comunes';
import {agregarProveedor,crearGasto,pagarGasto,metodosGastos} from '../lib/gastosV5';
const fmt=(c,cur)=>new Intl.NumberFormat('es-VE',{style:'currency',currency:cur}).format(Number(c||0)/100);
const cents=s=>Math.round(Number(s)*100);
export default function Gastos(){
 const {db,user,update,cloudConfigured}=useApp();
 const branch=db.settings.activeBranchId||'central';
 const [name,setName]=useState(''),[rif,setRif]=useState(''),[phone,setPhone]=useState('');
 const [type,setType]=useState('supplier'),[supplierId,setSupplier]=useState(''),[description,setDescription]=useState(''),[invoice,setInvoice]=useState(''),[currency,setCurrency]=useState('USD'),[total,setTotal]=useState(''),[paid,setPaid]=useState('0'),[method,setMethod]=useState('Zelle');
 const [target,setTarget]=useState(null),[amount,setAmount]=useState(''),[payMethod,setPayMethod]=useState('Zelle'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 if(user?.role!=='owner'||!user.active)return <p className="error">Acceso exclusivo del dueño.</p>;
 const suppliers=db.suppliers||[],expenses=(db.expenses||[]).filter(e=>e.branchId===branch);
 const run=async(fn,success)=>{if(busy)return;setBusy(true);setNotice('');try{const ok=await update(fn);if(!ok)throw Error('No se confirmó el guardado. Revisa la conexión.');setNotice(success);}catch(e){setNotice(e.message);}finally{setBusy(false);}};
 return <><Heading title="Gastos y proveedores" subtitle="Registra compras, obligaciones y abonos sin duplicar salidas de caja."/>
 <div className="two-cols"><section className="panel"><h2>Nuevo proveedor</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)}/></label><label>RIF<input value={rif} onChange={e=>setRif(e.target.value)}/></label><label>Teléfono<input value={phone} onChange={e=>setPhone(e.target.value)}/></label><button className="btn primary" disabled={busy||name.trim().length<2} onClick={()=>{const id=uid();run(s=>agregarProveedor(s,{id,name,rif,phone},user),'Proveedor registrado.');}}>Registrar proveedor</button>
 <h3>Proveedores</h3>{suppliers.map(s=><div key={s.id} className="list-line"><span>{s.name}</span><small>{s.rif||s.phone}</small></div>)}</section>
 <section className="panel"><h2>Registrar gasto</h2><label>Tipo<select value={type} onChange={e=>setType(e.target.value)}><option value="supplier">Proveedor</option><option value="purchase">Compra directa</option><option value="other">Otro gasto</option></select></label>
 <label>Proveedor<select value={supplierId} onChange={e=>setSupplier(e.target.value)}><option value="">Sin proveedor</option>{suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label>Concepto<input value={description} onChange={e=>setDescription(e.target.value)}/></label><label>Factura<input value={invoice} onChange={e=>setInvoice(e.target.value)}/></label><label>Moneda<select value={currency} onChange={e=>setCurrency(e.target.value)}><option>USD</option><option>VES</option></select></label>
 <label>Total<input type="number" min="0.01" step="0.01" value={total} onChange={e=>setTotal(e.target.value)}/></label><label>Pagado ahora<input type="number" min="0" step="0.01" value={paid} onChange={e=>setPaid(e.target.value)}/></label><label>Método<select value={method} onChange={e=>setMethod(e.target.value)}>{metodosGastos.map(m=><option key={m}>{m}</option>)}</select></label>
 <p>Deuda pendiente: <b>{fmt(Math.max(0,cents(total)-cents(paid)),currency)}</b></p>
 <button className="btn primary" disabled={busy||!description.trim()||!(Number(total)>0)||Number(paid)<0||Number(paid)>Number(total)||(type==='supplier'&&!supplierId)} onClick={()=>{const ids={id:uid(),at:new Date().toISOString(),paymentId:uid()};run(s=>crearGasto(s,{branchId:branch,type,supplierId:supplierId||null,description,invoice,currency,total:cents(total),paid:cents(paid),method},user,ids),'Gasto registrado.');}}>Guardar gasto</button></section></div>
 <section className="panel"><h2>Gastos y cuentas por pagar</h2>{['USD','VES'].map(cur=><div className="list-line" key={cur}><span>Deuda en {cur}</span><strong>{fmt(expenses.filter(e=>e.currency===cur).reduce((n,e)=>n+e.balance,0),cur)}</strong></div>)}
 {expenses.map(e=><div className="list-line" key={e.id}><div><strong>{e.description}</strong><small>{suppliers.find(s=>s.id===e.supplierId)?.name||'Compra directa'} · {e.status==='paid'?'Pagado':e.status==='partial'?'Parcial':'Pendiente'} · Deuda {fmt(e.balance,e.currency)}</small></div><button className="btn muted" disabled={busy||!e.balance} onClick={()=>{setTarget(e.id);setAmount('');setPayMethod(e.currency==='USD'?'Zelle':'Pago móvil');}}>Abonar</button></div>)}
 {target&&expenses.some(e=>e.id===target)&&<div><h3>Registrar abono</h3><label>Monto<input type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Método<select value={payMethod} onChange={e=>setPayMethod(e.target.value)}>{metodosGastos.map(m=><option key={m}>{m}</option>)}</select></label><button className="btn primary" disabled={busy||!(Number(amount)>0)} onClick={()=>{const input={expenseId:target,amount:cents(amount),method:payMethod,id:uid(),at:new Date().toISOString()};run(s=>pagarGasto(s,input,user),'Abono registrado.');}}>Confirmar abono</button><button className="btn muted" onClick={()=>setTarget(null)}>Cerrar</button></div>}</section>
 {notice&&<p className="feedback" role="status">{notice}</p>}{!cloudConfigured&&<p className="help">Entorno local de pruebas.</p>}</>;
}
