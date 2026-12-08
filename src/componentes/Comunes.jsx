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
    const old = items.find(i => i.productId === p.id);
    return old ? items.map(i => i.productId === p.id ? { ...i, qty: i.qty + 1 } : i) : [...items, { productId: p.id, name: p.name, qty: 1, price: p.price }];
}
export function CartRows({ items, setItems, notes=false, remote=false }) {
    return <>
    {items.map(i => <div className="cart-line" key={i.productId}>
      <div>
        <strong>
          {i.name}
        </strong>
        <small>
          {money(i.price)} c/u
        </small>
        {notes&&<label>Nota para {i.name}{remote?<textarea key={i.productId+'-'+(i.note||'')} defaultValue={i.note||''} maxLength={300} onBlur={e=>{if(e.target.value!==(i.note||''))setItems(items.map(x=>x.productId===i.productId?{...x,note:e.target.value}:x));}}/>:<textarea value={i.note||''} maxLength={300} onChange={e=>setItems(items.map(x=>x.productId===i.productId?{...x,note:e.target.value}:x))}/>}</label>}
      </div>
      <div className="qty-controls">
        <button onClick={() => setItems(items.map(x => x.productId === i.productId ? { ...x, qty: x.qty - 1 } : x).filter(x => x.qty > 0))}>
          <Minus size={13}/>
        </button>
        <b>
          {i.qty}
        </b>
        <button onClick={() => setItems(items.map(x => x.productId === i.productId ? { ...x, qty: x.qty + 1 } : x))}>
          <Plus size={13}/>
        </button>
      </div>
      <strong>
        {money(i.qty * i.price)}
      </strong>
    </div>)}
  </>;
}
