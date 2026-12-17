/**
 * Menú público por mesa o delivery; carrito y pedidos.
 * Las funciones están separadas y comentadas para poder modificarlas con facilidad.
 */
import { useEffect, useState, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import logoKeiko from '../assets/keiko-logo.png';
import { money, paymentOptions, useApp } from '../store';
import { Badge, Empty, ProductTile, addItem, CartRows } from '../componentes/Comunes';
import { supabase, cloudConfigured } from '../lib/supabase';
import { getPublicBoard } from '../lib/cloudBridge';
import {serviceCart} from '../lib/servicioMesa';
// MENÚ PÚBLICO: carrito y pedidos de mesa o delivery.
export default function PublicMenu({ delivery = false }) {
    const { tableId } = useParams();
    const { db: localDb, submitOrder, editOrder, cancelOrder } = useApp();
    const [remoteBoard, setRemoteBoard] = useState(null);
    const [remoteTable, setRemoteTable] = useState(null);
    const [loading, setLoading] = useState(cloudConfigured);
    const [remoteError, setRemoteError] = useState('');
    const db = cloudConfigured ? {
      products: remoteBoard?.products || [],
      tables: remoteBoard?.tables || [],
      orders: remoteBoard?.orders || [],
      settings: { businessName: remoteBoard?.business_name || 'SUSHI KEIKO', whatsapp: remoteBoard?.whatsapp || '' }
    } : localDb;
    const table = cloudConfigured ? remoteTable : db.tables.find(t => t.id === tableId && t.active);
    useEffect(() => {
      if (!cloudConfigured) return;
      let mounted = true;
      const load = async () => {
        try {
          const board = await getPublicBoard();
          let tableRow = null;
          if (!delivery) {
            const { data, error } = await supabase.rpc('keiko_public_lookup_table', { p_token: tableId });
            if (error) throw error;
            tableRow = data;
          }
          if (mounted) { setRemoteBoard(board); setRemoteTable(tableRow); setRemoteError(''); }
        } catch(e) { if (mounted) setRemoteError(e.message); }
        finally { if (mounted) setLoading(false); }
      };
      load();
      return () => { mounted = false; };
    }, [tableId, delivery]);
    const [items, setItems] = useState([]);
    const [busy,setBusy]=useState(false), [retry,setRetry]=useState(false);
    const receiptRef=useRef(null), busyRef=useRef(false);
    const cloudService=cloudConfigured&&!delivery;
    const [submitted, setSubmitted] = useState(null);
    const [name, setName] = useState('');
    const [address, setAddress] = useState('');
    const [payment, setPayment] = useState('Pago móvil');
    const [category, setCategory] = useState('Todos');
    const [message, setMessage] = useState('');
    const [editing, setEditing] = useState(false);
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const activeSubmitted = cloudConfigured ? submitted : submitted && db.orders.find(o => o.id === submitted.id);
    const categories = ['Todos', ...new Set(db.products.map(p => p.category))];
    useEffect(() => {
      if (!cloudConfigured || !submitted?.editToken) return;
      let mounted = true;
      const check = async () => {
        const { data, error } = await supabase.rpc('keiko_public_order_status', { p_receipt: submitted.editToken });
        if (!error && data && mounted) setSubmitted(previous => previous?.id === submitted.id ? { ...previous, status: data.status } : previous);
      };
      const timer = setInterval(check, 5000);
      return () => { mounted = false; clearInterval(timer); };
    }, [submitted?.id, submitted?.editToken]);
    // MENSAJE PERSONALIZADO: incluye nombre, dirección, pago, cantidades y total.
    const whatsappMessage = `Hola, mi nombre es ${name}. Quisiera hacer un pedido de delivery:\n\n${items.map(i => `• ${i.qty} × ${i.name}: ${money(i.qty * i.price)}${i.note?' — '+i.note:''}`).join('\n')}\n\nSubtotal: ${money(total)} (envío por confirmar)\nDirección corta: ${address}\nMétodo de pago preferido: ${payment}\n\n¿Me confirman disponibilidad, costo de envío y pago?`;
    // DELIVERY: prepara el mensaje y abre WhatsApp, sin cobrar ni confirmar.
    const send = () => {
        if (!name.trim() || !address.trim() || !items.length) {
            setMessage('Completa nombre, dirección y productos.');
            return;
        }
        if (!db.settings.whatsapp) {
            setMessage('El negocio aún no configuró el número de WhatsApp.');
            return;
        }
        window.open(`https://wa.me/${db.settings.whatsapp}?text=${encodeURIComponent(whatsappMessage)}`, '_blank', 'noopener,noreferrer');
        setMessage('Se abrió WhatsApp. Pulsa enviar allí para completar la solicitud.');
    };
    // QR: el cliente crea una orden pendiente para que cobre la cajera.
    const submit = async () => {
        if (!table || !items.length || busyRef.current) return;
        if(cloudService){
          busyRef.current=true;setBusy(true);setMessage('');
          if(!receiptRef.current)receiptRef.current=crypto.randomUUID();
          try{
            const {data,error}=await supabase.rpc('keiko_public_submit_service',{p_token:tableId,p_items:serviceCart(items),p_receipt:receiptRef.current});
            if(error)throw error;
            if(!data?.id||!data.batchId)throw Error('No se confirmó la recepción.');
            receiptRef.current=null;setRetry(false);setItems([]);setSubmitted(null);
            setMessage('Pedido recibido. El personal lo enviará a cocina. Puedes agregar más productos a la misma cuenta y pagar al finalizar.');
          }catch(error){
            const rejected=typeof error.code==='string'&&/^[0-9A-Z]{5}$/.test(error.code)&&error.code!=='57014'&&!/^08/.test(error.code);
            if(rejected){receiptRef.current=null;setRetry(false);}else setRetry(true);
            setMessage('No se confirmó el envío: '+error.message+(rejected?'':' — Reintenta sin modificar el pedido.'));
          }finally{busyRef.current=false;setBusy(false);}
          return;
        }
        try {
            const o = cloudConfigured
                ? await (async () => {
                    const receipt = crypto.randomUUID();
                    const { data, error } = await supabase.rpc('keiko_public_submit_order', {
                        p_token: tableId, p_items: serviceCart(items), p_receipt: receipt
                    });
                    if (error) throw error;
                    return data;
                  })()
                : await submitOrder(items, 'mesa', table.id);
            setSubmitted(o);
            setEditing(false);
            setMessage('Pedido enviado a caja; pendiente de pago.');
        } catch (error) { setMessage('No se pudo enviar el pedido: ' + error.message); }
    };
    const modify = async (next) => {
        if (!activeSubmitted || activeSubmitted.status !== 'pending')
            return;
        try {
            if (cloudConfigured) {
                const { data, error } = await supabase.rpc('keiko_public_modify_order', {
                    p_receipt: activeSubmitted.editToken, p_items: serviceCart(next), p_cancel: false
                });
                if (error) throw error;
                setSubmitted(data);
            } else await editOrder(activeSubmitted.id, next);
            setItems(next);
        }
        catch (e) {
            setMessage(String(e));
        }
    };
    if (loading) return <div className="public-error">Consultando menú en línea…</div>;
    if (remoteError) return <div className="public-error">{remoteError}</div>;
    if (!delivery && !table)
        return <div className="public-error"><img src={logoKeiko} className="public-error-logo" alt="Logo de Sushi Keiko" />Mesa no disponible o QR inválido. Contacta al personal.</div>;
    return <div className="public-app">
      <header className="public-header">
        <div className="public-brand">
          <img className="public-logo" src={logoKeiko} alt="Logo de Sushi Keiko" />
          <strong>
            {db.settings.businessName}
          </strong>
        </div>
        <span>
          {delivery ? 'DELIVERY' : table?.name}
        </span>
      </header>
      <div className="public-hero">
        <span>FRESCO · AUTÉNTICO · IRRESISTIBLE</span>
        <h1>
          Tu próximo antojo
          <em>favorito.</em>
        </h1>
        <p>Elige tus favoritos y disfruta del mejor sushi.</p>
      </div>
      <div className="public-body">
        <div>
          <div className="tabs">
            {categories.map(c => <button key={c} onClick={() => setCategory(c)} className={category === c ? 'active' : ''}>
              {c}
            </button>)}
          </div>
          <div className="product-grid">
            {db.products.filter(p => p.available && (category === 'Todos' || p.category === category)).map(p => <ProductTile key={p.id} product={p} onAdd={() => {
                if (busyRef.current||retry) return;
                if (activeSubmitted && !delivery && !cloudService) {
                    if (activeSubmitted.status === 'pending' && editing)
                        modify(addItem(items, p));
                    else {
                        setItems(v => addItem([], p));
                        setSubmitted(null);
                        setEditing(false);
                    }
                }
                else
                    setItems(v => addItem(v, p));
            }}/>)}
                  </div>
                </div>
                <aside className="panel public-checkout">
                  <h2>Tu pedido</h2>
                  {!delivery && <div className="notice">
                    {table?.name} · Haz tu pedido, disfruta y paga al finalizar.
                  </div>}
                  {items.length ? <CartRows items={items} notes disabled={busy||retry} remote={!cloudService&&!!activeSubmitted&&!delivery} setItems={v => !cloudService&&activeSubmitted && !delivery ? modify(v) : setItems(v)}/> : <Empty text="Selecciona algo delicioso"/>}
                  <div className="cart-total">
                    <span>Total</span>
                    <strong>
                      {money(total)}
                    </strong>
                  </div>
                  {delivery ? <>
                    <label>
                      Nombre
                      <input value={name} onChange={e => setName(e.target.value)} placeholder="Tu nombre"/>
                    </label>
                    <label>
                      Dirección corta
                      <textarea value={address} onChange={e => setAddress(e.target.value)} placeholder="Sector, calle y referencia"/>
                    </label>
                    <label>
                      Método de pago
                      <select value={payment} onChange={e => setPayment(e.target.value)}>
                        {paymentOptions().map(m => <option key={m}>
                          {m}
                        </option>)}
                      </select>
                    </label>
                    <button className="btn primary full" disabled={!items.length || !name.trim() || !address.trim()} onClick={send}>
                      Pedir por WhatsApp
                      <ArrowRight size={16}/>
                    </button>
                  </> : activeSubmitted ? <>
                    <Badge status={activeSubmitted.status}/>
                    {activeSubmitted.status === 'pending' ? <>
                      <p className="help">Puedes editar o cancelar antes de confirmar el pago.</p>
                      <button className="btn muted full" onClick={() => setEditing(v => !v)}>
                        {editing ? 'Terminar edición' : 'Editar pedido'}
                      </button>
                      <button className="btn danger-outline full" onClick={async () => {
                        if (!window.confirm('¿Cancelar pedido pendiente?')) return;
                        try {
                          if (cloudConfigured) {
                            const { error } = await supabase.rpc('keiko_public_modify_order', {
                              p_receipt: activeSubmitted.editToken, p_items: [], p_cancel: true
                            });
                            if (error) throw error;
                          } else await cancelOrder(activeSubmitted.id, 'Cancelado por cliente');
                          setSubmitted(null); setItems([]);
                        } catch (e) { setMessage(e.message); }
                      }}>Cancelar pedido</button>
                    </> : <>
                      <p className="help">Pago confirmado. Este pedido está bloqueado. Puedes realizar un nuevo pedido adicional.</p>
                      <button className="btn muted full" onClick={() => {
                        setSubmitted(null);
                        setItems([]);
                    }}>Nuevo pedido adicional</button>
                    </>}
                  </> : <button className="btn primary full" disabled={!items.length||busy} onClick={submit}>
                    {busy?'Enviando…':retry?'Reintentar el envío':'Enviar pedido a caja'}
                    <ArrowRight size={16}/>
                  </button>}
                  {message && <p className="feedback">
                    {message}
                  </p>}
                  <p className="help">{cloudConfigured ? 'Precios publicados por el restaurante; el pago se confirma en caja.' : 'Precios de demostración, sujetos a confirmación.'}</p>
                </aside>
              </div>
            </div>;
}