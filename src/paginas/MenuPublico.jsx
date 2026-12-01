/**
 * Menú público por mesa o delivery; carrito y pedidos.
 * Las funciones están separadas y comentadas para poder modificarlas con facilidad.
 */
import { useEffect, useState } from 'react';
import { supabase } from '../servicios/supabase';
import { useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import logoKeiko from '../assets/keiko-logo.png';
import { money, paymentOptions, useApp } from '../store';
import { Badge, Empty, ProductTile, addItem, CartRows } from '../componentes/Comunes';
// MENÚ PÚBLICO: carrito y pedidos de mesa o delivery.
export default function PublicMenu({ delivery = false }) {
    const { tableId } = useParams();
    const { db: privateDb, submitOrder, editOrder, cancelOrder } = useApp();
    const [board,setBoard]=useState(null);
    const [loadingBoard,setLoadingBoard]=useState(true);
    useEffect(()=>{
        let alive=true;
        let fetching=false;
        const load=async()=>{
            if(fetching)return;
            fetching=true;
            try {
                if(!supabase)throw Error('No se configuró Supabase');
                const {data,error}=await supabase.from('keiko_public_board')
                  .select('business_name,whatsapp,products,tables').eq('id','primary').maybeSingle();
                if(error)throw error;
                if(alive)setBoard(data||null);
            } catch(e) {
                if(alive)setMessage('El menú no pudo actualizarse: '+e.message);
            } finally {
                fetching=false;
                if(alive)setLoadingBoard(false);
            }
        };
        load();
        const timer=setInterval(load,30000);
        return()=>{alive=false;clearInterval(timer);};
    },[]);
    const db=board?{...privateDb,products:board.products||[],tables:board.tables||[],
      settings:{...privateDb.settings,businessName:board.business_name||'SUSHI KEIKO',whatsapp:board.whatsapp||''}}:privateDb;
    const table = db.tables.find(t => t.id === tableId && t.active);
    const [items, setItems] = useState([]);
    const [submitted, setSubmitted] = useState(null);
    const [name, setName] = useState('');
    const [address, setAddress] = useState('');
    const [payment, setPayment] = useState('Pago móvil');
    const [category, setCategory] = useState('Todos');
    const [message, setMessage] = useState('');
    const [editing, setEditing] = useState(false);
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const activeSubmitted = submitted && db.orders.find(o => o.id === submitted.id);
    const categories = ['Todos', ...new Set(db.products.map(p => p.category))];
    // MENSAJE PERSONALIZADO: incluye nombre, dirección, pago, cantidades y total.
    const whatsappMessage = `Hola, mi nombre es ${name}. Quisiera hacer un pedido de delivery:\n\n${items.map(i => `• ${i.qty} × ${i.name}: ${money(i.qty * i.price)}`).join('\n')}\n\nSubtotal: ${money(total)} (envío por confirmar)\nDirección corta: ${address}\nMétodo de pago preferido: ${payment}\n\n¿Me confirman disponibilidad, costo de envío y pago?`;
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
    const submit = () => {
        if (!table)
            return;
        try {
            const o = submitOrder(items, 'mesa', table.id);
            setSubmitted(o);
            setEditing(false);
            setMessage('Pedido enviado al cajero; pendiente de pago.');
        } catch(e) {
            setMessage('No se pudo enviar el pedido: ' + e.message);
        }
    };
    const modify = (next) => {
        if (!activeSubmitted || activeSubmitted.status !== 'pending')
            return;
        try {
            editOrder(activeSubmitted.id, next);
            setItems(next);
        }
        catch (e) {
            setMessage(String(e));
        }
    };
    if (loadingBoard)
        return <div className="public-error">Cargando el menú de Sushi Keiko...</div>;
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
                if (activeSubmitted && !delivery) {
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
                    {table?.name} · El cajero confirmará el pago en tu mesa.
                  </div>}
                  {items.length ? <CartRows items={items} setItems={v => activeSubmitted && !delivery ? modify(v) : setItems(v)}/> : <Empty text="Selecciona algo delicioso"/>}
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
                      <button className="btn danger-outline full" onClick={() => {
                        if (window.confirm('¿Cancelar pedido pendiente?')) {
                        cancelOrder(activeSubmitted.id, 'Cancelado por cliente');
                        setSubmitted(null);
                        setItems([]);
                    }
                    }}>Cancelar pedido</button>
                    </> : <>
                      <p className="help">Pago confirmado. Este pedido está bloqueado. Puedes realizar un nuevo pedido adicional.</p>
                      <button className="btn muted full" onClick={() => {
                        setSubmitted(null);
                        setItems([]);
                    }}>Nuevo pedido adicional</button>
                    </>}
                  </> : <button className="btn primary full" disabled={!items.length} onClick={submit}>
                    Enviar pedido a caja
                    <ArrowRight size={16}/>
                  </button>}
                  {message && <p className="feedback">
                    {message}
                  </p>}
                  <p className="help">Precios mostrados por el restaurante; confirma disponibilidad y pago antes de retirar.</p>
                </aside>
              </div>
            </div>;
}
