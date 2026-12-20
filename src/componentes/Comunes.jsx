/**
 * COMPONENTES COMUNES
 * Encabezados, cifras, etiquetas, fotografías de productos y filas del carrito.
 * Si deseas cambiar su estructura visual, revisa estas funciones y styles.css.
 */
import { ClipboardList, Minus, Plus } from 'lucide-react';
import { money } from '../store';
export function Heading({ title, subtitle, children }) {
    return <div className="page-heading">
    <div>
      <div className="eyebrow">SUSHI KEIKO · GESTIÓN</div>
      <h1>
        {title}
      </h1>
      <p>
        {subtitle}
      </p>
    </div>
    <div className="heading-action">
      {children}
    </div>
  </div>;
}
export function Stat({ label, value, icon: Icon, detail }) {
    return <div className="stat">
    <div className="stat-top">
      <span>
        {label}
      </span>
      <Icon size={20}/>
    </div>
    <strong>
      {value}
    </strong>
    <small>
      {detail || 'Datos del prototipo'}
    </small>
  </div>;
}
export function statusLabel(s) {
    return ({ pending: 'Pendiente de pago', approved: 'Aprobado', preparing: 'Preparando', ready: 'Listo', delivered: 'Entregado', cancelled: 'Cancelado' })[s];
}
export function Badge({ status }) {
    return <span className={'badge badge-' + status}>
    {statusLabel(status)}
  </span>;
}
export function Empty({ text }) {
    return <div className="empty">
    <ClipboardList size={28}/>
    <p>
      {text}
    </p>
  </div>;
}
export function ProductTile({ product, onAdd }) {
    return <div className="product-tile">
    <div className="product-cover">
      <img src={product.image} alt={product.name}/>
      {product.special && <span className="product-tag">ESPECIAL</span>}
    </div>
    <div className="product-details">
      <strong>
        {product.name}
      </strong>
      <small>
        {product.description}
      </small>
      <div className="product-bottom">
        <b>
          {money(product.price)}
        </b>
        <button className="icon-button red" onClick={onAdd} aria-label={'Agregar ' + product.name}>
          <Plus size={19}/>
        </button>
      </div>
    </div>
  </div>;
}
export function addItem(items, p) {
    const index = items.findIndex(i => i.productId === p.id && !i.note && i.qty < 20);
    return index >= 0 ? items.map((i,k) => k === index ? { ...i, qty: i.qty + 1 } : i) : [...items, { lineId: crypto.randomUUID(), productId: p.id, name: p.name, qty: 1, price: p.price }];
}
export function CartRows({ items, setItems, notes=false, remote=false, disabled=false }) {
    return <>
    {items.map((i,k) => <div className="cart-line" key={i.lineId||i.productId+'-'+k}>
      <div>
        <strong>
          {i.name}
        </strong>
        <small>
          {money(i.price)} c/u
        </small>
        {notes&&<label>Observaciones de {i.name}{remote?<textarea key={i.productId+'-'+(i.note||'')} defaultValue={i.note||''} maxLength={300} disabled={disabled} placeholder="Ej.: sin picante, sin camarones, para llevar" onBlur={e=>{if(e.target.value!==(i.note||''))setItems(items.map((x,n)=>n===k?{...x,note:e.target.value}:x));}}/>:<textarea value={i.note||''} maxLength={300} disabled={disabled} placeholder="Ej.: sin picante, sin camarones, para llevar" onChange={e=>setItems(items.map((x,n)=>n===k?{...x,note:e.target.value}:x))}/>}</label>}
        {notes&&!remote&&<label><input type="checkbox" disabled={disabled} checked={(i.note||'').startsWith('Para llevar — ')} onChange={e=>setItems(items.map((x,n)=>n===k?{...x,note:e.target.checked?('Para llevar — '+(x.note||'')).slice(0,300):(x.note||'').replace(/^Para llevar — /,'')}:x))}/> Para llevar</label>}
      </div>
      <div className="qty-controls">
        <button disabled={disabled} onClick={() => setItems(items.map((x,n) => n === k ? { ...x, qty: x.qty - 1 } : x).filter(x => x.qty > 0))}>
          <Minus size={13}/>
        </button>
        <b>
          {i.qty}
        </b>
        <button disabled={disabled} onClick={() => setItems(items.map((x,n) => n === k ? { ...x, qty: x.qty + 1 } : x))}>
          <Plus size={13}/>
        </button>
      </div>
      <strong>
        {money(i.qty * i.price)}
      </strong>
    </div>)}
  </>;
}
