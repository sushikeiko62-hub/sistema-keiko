import {calcularCobroKeiko} from '../lib/cobroKeiko';
import {redondearBs} from '../lib/redondeoBs';
/**
 * Punto de venta: carrito, confirmación de pago mixto, vuelto y entrega.
 * Aquí la cajera crea pedidos, los cobra y confirma la entrega final.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import { describePayments, isBsMethod, money, moneyBs, orderSubtotal, orderTotal, paymentOptions, toBs, toUsd, uid, useApp } from '../store';
import { hayTasaVerificada, tasaPuedeEstarDesactualizada } from '../servicios/tasaBCV';
import { Heading, Badge, Empty, ProductTile, addItem, CartRows } from '../componentes/Comunes';
import Autorizacion from '../componentes/Autorizacion';
import {OfflineCashPanel} from '../componentes/OfflineCashPanel';
import {calcularVuelto} from '../lib/vuelto';
import { ordenesMesaPendientes, detectarNuevosPedidosMesa, avisadorMesa } from '../lib/avisosMesa';

import {isOpenService,canChargeService,serviceRows,batchStatusLabel,serviceCart} from '../lib/servicioMesa';
import {pendingServiceRound,sendServiceRound,isTableService} from '../lib/serviceRoundRetry';

const cashMethods = ['Efectivo Bs', 'Efectivo USD'];

function buildStoredPayments(rows,rate,totalUsd,hasVerifiedRate){try{return calcularCobroKeiko(rows,rate,totalUsd,hasVerifiedRate);}catch(e){return {error:e.message};}}

export default function Sales() {
  const { offline, db, user, jornada, refreshCloud, operate, submitOrder, editOrder, cancelOrder, cancelWithManager, discountWithManager, editWithManager, payOrder, setStatus, activeSession, cloudConfigured, authorize } = useApp();
  const [items, setItems] = useState([]);
  const [appendTo,setAppendTo]=useState(null),[serviceBusy,setServiceBusy]=useState(false);
  const [roundPending,setRoundPending]=useState(false);
  const serviceLock=useRef(false);
  const normalSaleBlocked=offline.enabled&&(offline.state.status!=='connected'||offline.state.pending>0);
  const [tableId, setTableId] = useState('');
  const [origin,setOrigin]=useState('local'),[customer,setCustomer]=useState(''),[address,setAddress]=useState(''),[phone,setPhone]=useState('');
  const [route,setRoute]=useState('normal'),[routeFee,setRouteFee]=useState('0'),[routeReason,setRouteReason]=useState(''),[collectUsd,setCollectUsd]=useState(true);
  const [receiptAmounts,setReceiptAmounts]=useState({}),[busyDelivery,setBusyDelivery]=useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [msg, setMsg] = useState('');
  const [edit, setEdit] = useState(false),[editItems,setEditItems]=useState([]),[savingEdit,setSavingEdit]=useState(false);
  const [cancelPending,setCancelPending]=useState(null);
  const [editPending,setEditPending]=useState(null);
  const [editVersion,setEditVersion]=useState(0);
  const [discount,setDiscount]=useState('0');
  const [discountPending,setDiscountPending]=useState(null);
  const [category, setCategory] = useState('Todos');
  const [payments, setPayments] = useState([{ id: uid(), method: 'Pago móvil', amountEntered: '' }]);
  const [errorSonidoMesa,setErrorSonidoMesa] = useState('');
  const [alertasMesa,setAlertasMesa] = useState([]);
  const vistosMesaRef = useRef(new Set());

  const rate = Number(db.settings.bsPerUsd || 1);
  const hasVerifiedRate = hayTasaVerificada(db.settings);
  const outdatedRate = hasVerifiedRate && tasaPuedeEstarDesactualizada(db.settings);
  const assignedDeliveryOrders = new Set(db.trips.filter(t => t.status === 'assigned').flatMap(t => t.orderIds || []));
  const readyOrders = serviceRows(db.orders).filter(o => o.status === 'ready' && (o.origin !== 'delivery' || !cloudConfigured) && !assignedDeliveryOrders.has(o.id) && (o.branchId||'central')===(db.settings.activeBranchId||'central')).sort((a, b) => (a.readyAt || a.createdAt).localeCompare(b.readyAt || b.createdAt));
  const categories = ['Todos', ...new Set(db.products.map(p => p.category))];
  const current = db.orders.find(o => o.id === selected && (o.branchId||'central')===(db.settings.activeBranchId||'central'));
  const isPending = current?.status === 'pending';
  const serviceOpen=isOpenService(current);
  const canCharge=isPending&&(!serviceOpen||canChargeService(current));
  const appendOrder=db.orders.find(o=>o.id===appendTo&&isOpenService(o)&&(o.branchId||'central')===(db.settings.activeBranchId||'central'));
  const displayed = db.products.filter(p => p.available && (category === 'Todos' || p.category === category) && p.name.toLowerCase().includes(query.toLowerCase()));
  const totalCurrent = current ? orderTotal(current) : 0;
  const branchId = db.settings.activeBranchId || 'central';
  const roundScope={userId:user?.id,branchId};
  const syncPendingRound=()=>{try{setRoundPending(!!pendingServiceRound(roundScope));}catch{setRoundPending(true);}};
  useEffect(()=>{if(!cloudConfigured||!user?.id){setRoundPending(false);return;}syncPendingRound();window.addEventListener('storage',syncPendingRound);return()=>window.removeEventListener('storage',syncPendingRound);},[user?.id,branchId,cloudConfigured]);
  const mesasPendientes = useMemo(() => ordenesMesaPendientes(db.orders,branchId), [db.orders,branchId]);

  // Los pedidos QR se guardan en Supabase y llegan mediante la sincronización periódica del store.
  // Cada ID de comanda se avisa una sola vez, incluso si la mesa edita el pedido pendiente.
  useEffect(() => {
    const nuevas = detectarNuevosPedidosMesa(db.orders, vistosMesaRef.current, branchId);
    nuevas.forEach(o => vistosMesaRef.current.add(o.id));
    if (!nuevas.length) return;
    setAlertasMesa(prev => [...new Set([...prev, ...nuevas.map(o=>o.id)])]);
  }, [db.orders,branchId]);

  const probarSonidoMesa = async () => {
    const ok = await avisadorMesa.probar();
    setErrorSonidoMesa(ok ? '' : 'El navegador no permite reproducir audio. Revisa el volumen y los permisos de sonido.');
  };

  useEffect(() => {
    setPayments([{ id: uid(), method: 'Pago móvil', amountEntered: '' }]);
    setMsg('');
    setEdit(false);setEditPending(null);setDiscount('0');setDiscountPending(null);setRoute('normal');setRouteFee('0');setRouteReason('');setCollectUsd(true);
  }, [selected]);

  const receivedPreview=payments.reduce((sum,p)=>sum+(Number(p.amountEntered)>0?toUsd(isBsMethod(p.method)?redondearBs(p.amountEntered):p.amountEntered,p.method,rate):0),0);
  const canCalculate=hasVerifiedRate||!payments.some(p=>Number(p.amountEntered)>0&&isBsMethod(p.method));
  const changePreview=canCalculate&&Number.isFinite(receivedPreview)?calcularVuelto(totalCurrent,receivedPreview,hasVerifiedRate?rate:null,'Efectivo USD'):null;
  const paymentPreview = useMemo(() => buildStoredPayments(payments, rate, totalCurrent, hasVerifiedRate), [payments, rate, totalCurrent, hasVerifiedRate]);

  const sendLatestStaffBatch=async o=>{
    if(!o?.service)return false;
    const batch=[...(o.serviceBatches||[])].reverse().find(b=>b.source==='staff'&&b.status==='pending');
    if(!batch)throw Error('No se encontró una tanda nueva pendiente para enviar. Revisa la cuenta.');
    await operate('service_status',{branchId,orderId:o.id,batchId:batch.id,status:'approved'});
    return true;
  };
  const orderSubmit = async () => {
    if (!items.length || serviceLock.current || roundPending) return;
    if(normalSaleBlocked){setMsg('Resuelve o sincroniza las ventas locales antes de crear comandas online.');return;}
    serviceLock.current=true;setServiceBusy(true);
    try {
      if(appendTo&&!appendOrder)throw Error('La comanda se cerró o cambió de sede. Revisa antes de agregar.');
      if(origin==='delivery'&&(!customer.trim()||!address.trim()||!phone.trim()))throw Error('Completa cliente, dirección y teléfono.');
      const o = cloudConfigured&&isTableService(origin,tableId,appendOrder)
        ? await sendServiceRound(roundScope,{branchId,items:serviceCart(items),...(appendOrder?{orderId:appendOrder.id}:{tableId})},operate)
        : await submitOrder(items, origin, origin==='local'?tableId||undefined:undefined,customer.trim(),address.trim(),phone.trim());
      setItems([]);
      setSelected(o.id);
      setTableId('');setAppendTo(null);
      if(o.service){try{await sendLatestStaffBatch(o);setMsg('Tanda enviada a cocina sin cobrar. La cuenta permanece abierta.');}catch(error){setMsg('Tanda registrada, pero NO enviada a cocina: '+String(error)+'. Abre la cuenta y pulsa Enviar a cocina para reintentar.');}}else setMsg('Comanda creada: pendiente de pago.');
    } catch (e) {
      setMsg(String(e));
    }finally{if(cloudConfigured)syncPendingRound();serviceLock.current=false;setServiceBusy(false);}
  };
  const retryRound=async()=>{
    if(serviceLock.current||normalSaleBlocked)return;
    serviceLock.current=true;setServiceBusy(true);
    try{const o=await sendServiceRound(roundScope,null,operate);if(o){setSelected(o.id);setItems([]);setAppendTo(null);setTableId('');try{await sendLatestStaffBatch(o);setMsg('Tanda original confirmada y enviada a cocina.');}catch(error){setMsg('Tanda recuperada, pero NO enviada a cocina: '+String(error)+'. Reintenta desde la cuenta.');}}else setMsg('No hay tanda pendiente.');}
    catch(e){setMsg(e.message);}
    finally{syncPendingRound();serviceLock.current=false;setServiceBusy(false);}
  };
  const moveService=async(orderId,batchId,status)=>{if(serviceLock.current||normalSaleBlocked)return;serviceLock.current=true;setServiceBusy(true);try{await operate('service_status',{branchId,orderId,batchId,status});setMsg(status==='approved'?'Tanda enviada a cocina.':'Entrega registrada.');}catch(e){setMsg(e.message);}finally{serviceLock.current=false;setServiceBusy(false);}};
  const printPrebill=()=>{if(!current)return;const w=window.open('','_blank','width=420,height=600');if(!w)return;const pre=w.document.createElement('pre');pre.style.whiteSpace='pre-wrap';pre.textContent=['SUSHI KEIKO','PRECUENTA · '+current.id.slice(-6),'No es comprobante de pago',...(current.items||[]).map(i=>i.qty+' × '+i.name+' '+money(i.qty*i.price)+(i.note?' — '+i.note:'')),'Descuento: '+Number(current.discountPercent||0)+'%','TOTAL: '+money(totalCurrent)].join('\n');w.document.body.append(pre);w.print();};

  const hasSpecial=p=>user?.active&&(user.role==='owner'||(user.permissions||[]).includes(p));
  const requestDiscount=async()=>{
    if(!current||!cloudConfigured)return;
    const data={id:current.id,version:current.version||0,percent:Number(discount)};
    if(!hasSpecial('sales_discount')){setDiscountPending(data);return;}
    if(!window.confirm('Aplicar '+data.percent+'% de descuento?'))return;
    try{await operate('set_discount_v5',{orderId:data.id,version:data.version,percent:data.percent,branchId});setMsg('Descuento autorizado.');}catch(e){setMsg(e.message);}
  };
  const requestCancel=async()=>{
    if(!current)return;
    if(!cloudConfigured||!hasSpecial('sales_cancel')){setCancelPending(current.id);return;}
    if(!window.confirm('Anular este pedido pendiente?'))return;
    try{await operate('cancel_order',{orderId:current.id,reason:'Anulación autorizada por usuario delegado',branchId});setMsg('Pedido anulado con autorización.');}catch(e){setMsg(e.message);}
  };
  const pay = async () => {
    if (!current||!canCharge||edit||savingEdit||serviceLock.current||roundPending) return;
    if(normalSaleBlocked){setMsg('No repitas cobros mientras haya ventas locales pendientes.');return;}
    const built = orderTotal(current)===0&&current.discountPercent===100?{payments:[]}:buildStoredPayments(payments, rate, orderTotal(current), hasVerifiedRate);
    if (built.error) {
      setMsg(built.error);
      return;
    }
    serviceLock.current=true;setServiceBusy(true);
    try{const err = await payOrder(current.id, built.payments,{collectUsdOnDelivery:current.origin==='delivery'&&collectUsd&&built.payments.some(p=>p.method==='Efectivo USD')});
    setMsg(err || (serviceOpen?'Cuenta cobrada y cerrada.':'Pago aprobado: pedido enviado a cocina.'));
    if (!err) setEdit(false);}finally{serviceLock.current=false;setServiceBusy(false);}
  };

  const addPaymentLine = () => setPayments(rows => [...rows, { id: uid(), method: 'Pago móvil', amountEntered: '' }]);
  const updatePaymentLine = (id, patch) => setPayments(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
  const removePaymentLine = (id) => setPayments(rows => rows.length > 1 ? rows.filter(row => row.id !== id) : rows);

  return (
    <>
      <Heading title="Punto de venta" subtitle="Mantén cuentas abiertas, envía tandas a cocina y cobra al finalizar.">
        <span className={'badge ' + (activeSession ? 'badge-approved' : 'badge-pending')}>
          {activeSession ? 'Caja abierta' : 'Caja cerrada'}
        </span>
      </Heading>

      <section className="mesa-alert-bar" aria-label="Notificaciones de pedidos de mesa">
        <div className="mesa-alert-heading">
          <Bell size={19} />
          <strong>Pedidos por QR de mesa: {mesasPendientes.length} pendientes</strong>
          {alertasMesa.some(id=>mesasPendientes.some(o=>o.id===id)) && <span className="badge badge-pending" role="status">Nuevas comandas</span>}
        </div>
        <span className="badge badge-approved">Sonido siempre habilitado</span>
        <button className="btn muted" type="button" onClick={probarSonidoMesa}>Probar sonido de pedidos</button>
        {errorSonidoMesa && <p className="help" role="status">{errorSonidoMesa}</p>}
        {mesasPendientes.length > 0 && <div className="mesa-alert-orders" role="status" aria-live="polite">
          {mesasPendientes.map(o=><button key={o.id} type="button" className={'mesa-alert-order '+(alertasMesa.includes(o.id)?'new':'')} onClick={()=>{
            setSelected(o.orderId||o.id);
            setAlertasMesa(ids=>ids.filter(id=>id!==o.id));
          }}>
            <strong>{db.tables.find(t=>t.id===o.tableId)?.name || 'Mesa'} · #{o.id.slice(-6)}</strong>
            <small>{o.items?.map(i=>`${i.qty} × ${i.name}`).join(' · ') || 'Pedido de mesa'} · {money(orderTotal(o))}</small>
            <span>Abrir comanda</span>
          </button>)}
        </div>}
      </section>

      {readyOrders.length > 0 && (
        <section className="panel ready-alert" aria-live="polite">
          <div className="panel-header">
            <h2><Bell size={19} /> Pedidos listos para recoger</h2>
            <span className="ready-count">{readyOrders.length}</span>
          </div>
          <div className="ready-list">
            {readyOrders.map(o => (
              <div className="ready-item" key={o.id}>
                <div>
                  <strong>{o.tableId ? db.tables.find(t => t.id === o.tableId)?.name : o.origin === 'delivery' ? 'Delivery' : 'Mostrador'} · Orden #{o.id.slice(-6)}</strong>
                  <small>{o.items.map(i => `${i.qty} × ${i.name}`).join(' · ')}</small>
                </div>
                <button className="btn primary" disabled={serviceBusy||normalSaleBlocked} onClick={async () => {try{if(o.batchId){await moveService(o.orderId,o.batchId,'delivered');return;}await setStatus(o.id,'delivered');setMsg('Entrega registrada.');}catch(e){setMsg(e.message)}}}>Marcar entregado</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {cloudConfigured&&db.orders.some(o=>o.branchId===branchId&&o.deliveryStatus==='delivered'&&Number(o.cashUsdCents||0)>Number(o.receivedCents||0))&&<section className="panel"><h2>Divisas pendientes de repartidores</h2>{db.orders.filter(o=>o.branchId===branchId&&o.deliveryStatus==='delivered'&&Number(o.cashUsdCents||0)>Number(o.receivedCents||0)).map(o=>{const due=(Number(o.cashUsdCents)-Number(o.receivedCents||0))/100;return <div className="list-line" key={o.id}><div><strong>Pedido #{o.id.slice(-6)} · {o.customer}</strong><small>Pendiente {money(due)}</small><label>Monto recibido USD<input type="number" min="0.01" max={due} step="0.01" value={receiptAmounts[o.id]??due} onChange={e=>setReceiptAmounts(s=>({...s,[o.id]:e.target.value}))}/></label></div><button className="btn primary" disabled={busyDelivery||!activeSession||activeSession.openedBy!==user.id} onClick={async()=>{if(!window.confirm('¿Recibiste físicamente los dólares?'))return;setBusyDelivery(true);try{await operate('delivery_receive_v5',{orderId:o.id,branchId,amountCents:Math.round(Number(receiptAmounts[o.id]??due)*100)});setMsg('Divisas recibidas en caja.');setReceiptAmounts(s=>({...s,[o.id]:undefined}));}catch(e){setMsg(e.message);}finally{setBusyDelivery(false);}}}>Confirmar recepción</button></div>;})}</section>}
      <div className="pos-layout">
        <section>
          <div className="toolbar">
            <div className="search">
              <Search size={18} />
              <input placeholder="Buscar productos..." value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            <div className="tabs">
              {categories.map(c => (
                <button key={c} className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="product-grid">
            {displayed.map(p => <ProductTile key={p.id} product={p} onAdd={() => {if(!serviceLock.current)setItems(v => addItem(v, p));}} />)}
          </div>
        </section>

        <aside className="panel checkout">
          <div className="panel-header">
            <h2>{appendTo?'Agregar a comanda #'+appendTo.slice(-6):'Nuevo pedido'}</h2>
            <ShoppingBag size={20} />
          </div>
          {appendTo&&<div className="notice">Los productos se sumarán a la cuenta abierta. <button className="btn muted" disabled={serviceBusy} onClick={()=>{setAppendTo(null);setItems([]);}}>Cancelar adición</button></div>}
          <label>Origen<select disabled={!!appendTo||serviceBusy} value={origin} onChange={e=>setOrigin(e.target.value)}><option value="local">Local / mesa</option><option value="delivery">Delivery</option></select></label>
          {origin==='delivery'&&<><label>Cliente<input value={customer} onChange={e=>setCustomer(e.target.value)}/></label><label>Dirección<input value={address} onChange={e=>setAddress(e.target.value)}/></label><label>Teléfono con código de país<input value={phone} onChange={e=>setPhone(e.target.value)}/></label></>}
          <label>
            Mesa (opcional)
            <select disabled={!!appendTo||serviceBusy||origin==='delivery'} value={tableId} onChange={e => setTableId(e.target.value)}>
              <option value="">Mostrador</option>
              {db.tables.filter(t => t.active).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          {items.length ? <CartRows items={items} setItems={setItems} notes disabled={serviceBusy} /> : <Empty text="Añade productos para crear una orden" />}
          <div className="cart-total">
            <span>Total</span>
            <strong>{money(items.reduce((s, i) => s + i.qty * i.price, 0))}</strong>
          </div>
          {!roundPending&&!appendTo&&!(cloudConfigured&&origin==='local'&&tableId)&&<OfflineCashPanel offline={offline} user={user} jornada={jornada} db={db} items={items} origin={origin} tableId={tableId} customer={customer} address={address} phone={phone} onCaptured={()=>{setItems([]);setTableId('');setCustomer('');setAddress('');setPhone('');}}/>}
          {cloudConfigured&&origin==='local'&&tableId&&normalSaleBlocked&&<p className="help">Reconecta para añadir productos a una cuenta de mesa; no generes un cobro separado.</p>}
          {roundPending&&<div className="notice" role="status">Hay una tanda sin confirmar. No repitas el envío ni cobres la cuenta hasta recuperar el resultado original. <button className="btn primary" disabled={serviceBusy||normalSaleBlocked} onClick={retryRound}>Confirmar tanda pendiente</button></div>}
           <button className="btn primary full" disabled={!items.length||normalSaleBlocked||serviceBusy||roundPending} onClick={orderSubmit}>{serviceBusy?'Guardando…':appendTo?'Agregar productos a comanda':'Crear comanda'}</button>

          <div className="panel-header lower">
            <h2>Cuentas abiertas y pendientes</h2>
            <span>{db.orders.filter(o => o.status === 'pending' && (o.branchId||'central')===(db.settings.activeBranchId||'central')).length}</span>
          </div>
          <div className="orders-scroll">
            {db.orders.filter(o => o.status === 'pending' && (o.branchId||'central')===(db.settings.activeBranchId||'central')).map(o => (
              <button className={'order-select ' + (selected === o.id ? 'active' : '')} key={o.id} onClick={() => setSelected(o.id)}>
                <div>
                  <strong>#{o.id.slice(-6)}</strong>
                  <small>{o.tableId ? db.tables.find(t => t.id === o.tableId)?.name : o.origin === 'delivery' ? 'Delivery' : 'Mostrador'}{isOpenService(o)?' · Cuenta abierta':''}</small>
                </div>
                <b>{money(orderTotal(o))}</b>
              </button>
            ))}
          </div>

          {current && (
            <div className="order-editor">
              <div className="panel-header">
                <h2>Pedido #{current.id.slice(-6)}</h2>
                {serviceOpen?<span className="badge badge-pending">Cuenta abierta · sin cobrar</span>:<Badge status={current.status} />}
              </div>

              {current.items.map((i,k) => (
                <div className="simple-line" key={i.productId+'-'+k}>
                  {i.qty} × {i.name}{i.note&&<small> · Nota: {i.note}</small>}
                  <b>{money(i.qty * i.price)}</b>
                </div>
              ))}

              {serviceOpen&&<section className="panel"><div className="row"><button className="btn primary" disabled={serviceBusy||normalSaleBlocked} onClick={()=>{if(items.length&&!window.confirm('¿Descartar los productos del carrito actual para agregar a esta cuenta?'))return;setAppendTo(current.id);setOrigin('local');setTableId(current.tableId||'');setItems([]);}}>Agregar productos</button><button className="btn muted" onClick={printPrebill}>Imprimir precuenta</button></div>{current.serviceBatches.map((b,k)=><div className="list-line" key={b.id}><div><strong>Tanda {k+1} · {batchStatusLabel(b.status)}</strong><small>{current.items.filter(i=>i.batchId===b.id).map(i=>i.qty+' × '+i.name+(i.note?' ('+i.note+')':'')).join(' · ')}</small></div>{b.status==='pending'&&<button className="btn primary" disabled={serviceBusy||normalSaleBlocked} onClick={()=>moveService(current.id,b.id,'approved')}>Enviar a cocina</button>}{b.status==='ready'&&<button className="btn primary" disabled={serviceBusy||normalSaleBlocked} onClick={()=>moveService(current.id,b.id,'delivered')}>Entregado</button>}</div>)}{!canCharge&&<p className="help">La cuenta permanece abierta. Entrega todas las tandas antes de cobrar.</p>}</section>}
              {isPending && (
                <>
                  <div className="notice compact">
                    {hasVerifiedRate
                      ? <>Tasa euro BCV: <b>{moneyBs(rate)}</b> por 1 EUR · vigencia {db.settings.bcvRateMeta?.fechaVigencia || 'por confirmar'}</>
                      : 'Conectando a la tasa oficial BCV. Los pagos en Bs se activarán cuando haya una cotización verificada.'}
                    {outdatedRate && <span className="rate-warning"> · Advertencia: revisar vigencia</span>}
                  </div>

                  <div className="notice compact"><label>Descuento autorizado (%)<input type="number" min="0" max="100" step="1" value={discount} onChange={e=>setDiscount(e.target.value)}/></label><button className="btn muted" disabled={!cloudConfigured||discount===''||!Number.isInteger(Number(discount))||Number(discount)<0||Number(discount)>100} onClick={requestDiscount}>{hasSpecial('sales_discount')?'Aplicar descuento':'Solicitar autorización'}</button><p>Subtotal: {money(orderSubtotal(current))} · Descuento vigente: {Number(current.discountPercent||0)}% · Total: {money(totalCurrent)}</p></div>
                  {current.origin==='delivery'&&<div className="notice compact"><h3>Ruta del delivery</h3><label>Recorrido<select value={route} onChange={e=>setRoute(e.target.value)}><option value="normal">Habitual · gratis</option><option value="extended">Largo · recargo acordado</option></select></label>{route==='extended'&&<><label>Recargo al cliente USD<input type="number" min="0" step="0.01" value={routeFee} onChange={e=>setRouteFee(e.target.value)}/></label><label>Motivo<input value={routeReason} onChange={e=>setRouteReason(e.target.value)}/></label></>}<button className="btn muted" disabled={busyDelivery||!cloudConfigured} onClick={async()=>{setBusyDelivery(true);try{await operate('delivery_quote_v5',{orderId:current.id,branchId,route,feeCents:route==='normal'?0:Math.round(Number(routeFee)*100),reason:routeReason});setMsg('Ruta registrada.');}catch(e){setMsg(e.message);}finally{setBusyDelivery(false);}}}>Confirmar ruta antes de cobrar</button><p>Recargo vigente: {money(Number(current.customerFeeCents||0)/100)}</p>{payments.some(p=>p.method==='Efectivo USD')&&<label><input type="checkbox" checked={collectUsd} onChange={e=>setCollectUsd(e.target.checked)}/> Repartidor cobrará los dólares físicos al entregar</label>}</div>}
                  {canCharge&&<><div className="payment-builder">
                    <div className="panel-header lower">
                      <h2>Pago del cliente</h2>
                      <button className="btn muted" onClick={addPaymentLine}><Plus size={14} /> Agregar línea</button>
                    </div>

                    {payments.map(row => {
                      const equivalent = isBsMethod(row.method) && !hasVerifiedRate ? null : toUsd(isBsMethod(row.method)?redondearBs(row.amountEntered):row.amountEntered, row.method, rate);
                      return (
                        <div key={row.id} className="payment-line-card">
                          <label>
                            Método
                            <select aria-label="Método" value={row.method} onChange={e => updatePaymentLine(row.id, { method: e.target.value })}>
                              {paymentOptions().map(option => <option key={option}>{option}</option>)}
                            </select>
                          </label>
                          <label>
                            Monto recibido {isBsMethod(row.method) ? '(Bs)' : '(USD)'}
                            <input aria-label={'Monto recibido '+(isBsMethod(row.method)?'(Bs)':'(USD)')} type="number" min="0" step="0.01" value={row.amountEntered} onChange={e => updatePaymentLine(row.id, { amountEntered: e.target.value })} />{isBsMethod(row.method)&&Number(row.amountEntered)>0&&<small>Importe a recibir: {moneyBs(redondearBs(row.amountEntered))}</small>}
                          </label>
                          {row.method === 'Pago móvil' && (
                            <label>
                              Últimos 4 dígitos de referencia (obligatorio)
                              <input
                                type="text" inputMode="numeric" pattern="[0-9]{4}" maxLength={4}
                                placeholder="Ej. 1234" value={row.reference || ''}
                                onChange={e => updatePaymentLine(row.id, { reference: e.target.value.replace(/\D/g, '').slice(0,4) })}
                              />
                            </label>
                          )}
                          <div className="payment-conversion">
                            Equivale a <b>{equivalent === null ? 'Pendiente BCV' : money(equivalent)}</b>
                          </div>
                          <button className="icon-button delete-small" onClick={() => removePaymentLine(row.id)} title="Eliminar forma de pago" disabled={payments.length === 1}>
                            <Trash2 size={16} />
                          </button>
                        </div>
                      );
                    })}

                    <div className="payment-summary-box">
                      <div className="simple-line">
                        <span>Total del pedido</span>
                        <b>{money(totalCurrent)}</b>
                      </div>
                      <div className="simple-line">
                        <span>Total recibido</span>
                        <b>{canCalculate?money(receivedPreview):'Sin tasa disponible'}</b>
                      </div>
                      <div className="simple-line">
                        <span>Restante por pagar</span>
                        <b>{changePreview?money(Math.max(0,-changePreview.diferenciaUsd)):'Sin tasa disponible'}</b>
                      </div>
                      <div className="change-dual" aria-live="polite"><strong>Vuelto del cliente</strong><div><span>En dólares</span><b data-testid="vuelto-usd">{changePreview?money(changePreview.montoUsd):'—'}</b></div><div><span>Equivalente en bolívares · euro BCV</span><b data-testid="vuelto-bs">{changePreview?.montoBs!=null?moneyBs(paymentPreview.payments?.some(p=>p.method==='Efectivo Bs')?paymentPreview.changeBs:changePreview.montoBs):'Tasa no disponible'}</b></div><small>Equivalencias informativas; verifica el efectivo real abajo.</small></div>
                      {paymentPreview.payments?.some(p => p.changeUsd > 0 || p.changeBs > 0) && (
                        <div className="notice compact">
                          Vuelto efectivo a entregar por método: {paymentPreview.payments.filter(p => p.changeUsd > 0 || p.changeBs > 0).map(p => p.changeBs > 0 ? `${p.method}: ${moneyBs(p.changeBs)}` : `${p.method}: ${money(p.changeUsd)}`).join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>

                  <button className="btn primary full" onClick={pay} disabled={edit||savingEdit||serviceBusy||normalSaleBlocked||roundPending||!activeSession || (totalCurrent!==0&&!hasVerifiedRate && payments.some(p => isBsMethod(p.method)))}>
                    {serviceOpen?'Cobrar y cerrar cuenta':'Confirmar pago'} · {money(orderTotal(current))}
                  </button></>}
                  <div className="row">
                    {!serviceOpen&&<button className="btn muted" disabled={savingEdit} onClick={() => {setEditItems(structuredClone(current.items));setEditVersion(current.version||0);setEdit(v=>!v);}}>{edit?'Cerrar edición':'Editar'}</button>}
                    {(!serviceOpen||current.serviceBatches.every(b=>b.status==='pending'))&&<button className="btn danger-outline" onClick={requestCancel}>Cancelar</button>}
                  </div>

                  {edit && (
                    <div className="edit-box">
                      <p>Edita cantidades y notas antes de pagar.</p>
                      <CartRows items={editItems} notes setItems={setEditItems}/><button className="btn primary" disabled={savingEdit||!editItems.length} onClick={async()=>{if(cloudConfigured&&!hasSpecial('sales_edit')){setEditPending({id:current.id,items:structuredClone(editItems),version:editVersion});return;}setSavingEdit(true);try{const result=await editOrder(current.id,editItems,editVersion);if(result===false)throw Error('No se confirmó el guardado');setEdit(false);setMsg('Cambios de comanda guardados.');}catch(e){setMsg(e.message);}finally{setSavingEdit(false);}}}>Guardar cambios de comanda</button>
                    </div>
                  )}
                </>
              )}

              {!isPending && (
                <>
                  <div className="notice">{current.status==='cancelled'?'Comanda cancelada.':'Pedido bloqueado para edición después del pago.'}</div>
                  {current.payments?.length > 0 && <p className="help">{describePayments(current.payments, rate)}</p>}
                </>
              )}
            </div>
          )}

          {editPending&&<Autorizacion accion="modificación de comanda" detalle="Autoriza únicamente los cambios de esta comanda." onCancel={()=>setEditPending(null)} onAuthorize={async(email,password)=>{await editWithManager(email,password,editPending.id,editPending.items,editPending.version);setEditPending(null);setEdit(false);setMsg('Cambios de comanda autorizados y guardados.');}}/>}
           {discountPending&&<Autorizacion accion="descuento de venta" detalle={'Autorizar '+discountPending.percent+'% de descuento para este pedido.'} onCancel={()=>setDiscountPending(null)} onAuthorize={async(email,password)=>{await discountWithManager(email,password,discountPending.id,discountPending.percent,discountPending.version);setDiscountPending(null);setMsg('Descuento autorizado.');}}/>}
          {cancelPending && <Autorizacion accion="anulación de pedido" detalle="Introduce el correo y contraseña de una cuenta con permiso de anulación." onCancel={() => setCancelPending(null)} onAuthorize={async (email,password) => {
            if (cloudConfigured) await cancelWithManager(email,password,cancelPending,'Anulación autorizada por cuenta habilitada');
            else { if (!await authorize(email,password,'anular pedido',{orderId:cancelPending})) throw Error('Credenciales inválidas'); await cancelOrder(cancelPending,'Anulación autorizada'); }
            setCancelPending(null);setMsg('Pedido anulado con autorización.');
          }} />}
          {msg && <p className="feedback">{msg}</p>}
          {!activeSession && <p className="help">Abre una caja en el módulo Caja antes de cobrar.</p>}
        </aside>
      </div>
    </>
  );
}
