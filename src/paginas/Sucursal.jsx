/**
 * Registro de entradas y salidas de ingredientes del encargado.
 * Las funciones están separadas y comentadas para poder modificarlas con facilidad.
 */
import { useState } from 'react';
import { Activity, ClipboardList, Package } from 'lucide-react';
import { uid, useApp, stockOf, changeStock } from '../store';
import { Heading, Stat, Empty } from '../componentes/Comunes';
export default function Branch() {
    const { db, user, update, cloudConfigured, operate } = useApp();
    const [notice,setNotice] = useState('');
    const [ingredientId, setIngredientId] = useState(db.ingredients[0]?.id || '');
    const [qty, setQty] = useState('');
    const [reason, setReason] = useState('Reposición');
    const [newName, setNewName] = useState('');
    const [unit, setUnit] = useState('g');
    const [dailyClosings,setDailyClosings]=useState(false);
    const [kind,setKind]=useState('entrada');
    const activeBranch=db.settings.activeBranchId;
    const movements=db.stockMovements||[];
    // Inventario único: el movimiento conserva branchId para auditoría, pero el saldo es central.
    return <>
      <Heading title="Inventario central compartido" subtitle="Una sola existencia e historial para todas las sedes. La sede de origen solo se registra para auditoría."/>
      <div className="stats-grid">
        <Stat label="Ingredientes" value={String(db.ingredients.length)} icon={Package}/>
        <Stat label="Bajo mínimo" value={String(db.ingredients.filter(i => stockOf(db,i.id,activeBranch) <= i.min).length)} icon={Activity}/>
        <Stat label="Movimientos" value={String(movements.length)} icon={ClipboardList}/>
      </div>
      <div className="two-cols">
        <section className="panel">
          <h2>Existencias actuales</h2>
          {db.ingredients.map(i => <div className="stock-row" key={i.id}>
            <div>
              <strong>
                {i.name}
              </strong>
              <small>
                Mínimo:
                {i.min}
                {i.unit}
              </small>
            </div>
            <span className={'badge ' + (stockOf(db,i.id,activeBranch) <= i.min ? 'badge-pending' : 'badge-approved')}>
              {Number(stockOf(db,i.id,activeBranch).toFixed(2))}
              {i.unit}
            </span>
          </div>)}
        </section>
        <section className="panel">
          <h2>Registrar movimiento</h2>{!activeBranch&&<p className="help">Para guardar un movimiento, selecciona la sede de registro en la barra superior. No cambia el inventario compartido.</p>}
          <label>
            Ingrediente
            <select value={ingredientId} onChange={e => setIngredientId(e.target.value)}>
              {db.ingredients.map(i => <option value={i.id} key={i.id}>
                {i.name}
              </option>)}
            </select>
          </label>
          <label>
            Cantidad (positiva según tipo seleccionado)
            <input type="number" value={qty} onChange={e => setQty(e.target.value)} placeholder="Ej. 500"/>
          </label>
          <label>Tipo de movimiento<select value={kind} onChange={e=>setKind(e.target.value)}><option value="entrada">Compra o entrada</option><option value="salida">Salida o ajuste</option><option value="merma">Merma real pesada</option></select></label>
          <label>
            Motivo
            <input value={reason} onChange={e => setReason(e.target.value)}/>
          </label>
          <button className="btn primary full" disabled={!activeBranch || !qty || !Number.isFinite(Number(qty)) || Number(qty) <= 0 || !reason.trim()} onClick={async () => {
              const delta = Number(qty)*(kind==='entrada'?1:-1);
              const ingredient = db.ingredients.find(i => i.id === ingredientId);
              if (!ingredient || stockOf(db,ingredientId,activeBranch) + delta < 0) {
                alert('Stock insuficiente');
                return;
            }
              if (cloudConfigured) { try { await operate('stock_move',{ingredientId,quantity:Number(qty),kind,reason,branchId:activeBranch});setQty('');setNotice('Movimiento guardado en la nube.'); } catch(e){setNotice(e.message);} return; }
              update(s => {
                changeStock(s,ingredientId,activeBranch,delta);
                s.stockMovements.unshift({ id: uid(), at: new Date().toISOString(), ingredientId, qty: delta, reason:kind==='merma'?'Merma: '+reason:reason, type:kind, by: user.name, branchId:activeBranch });
                return s;
            });
              setQty('');
          }}>Guardar movimiento</button>
              <div className="section-foot">
                <h3>Nuevo ingrediente</h3>
                <div className="row">
                  <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nombre"/>
                  <select value={unit} onChange={e => setUnit(e.target.value)}>
                    <option>g</option>
                    <option>kg</option>
                    <option>unidad</option>
                    <option>ml</option>
                    <option>l</option>
                  </select>
                </div>
                <button className="btn muted" disabled={!activeBranch||!newName.trim()} onClick={async () => {
                    if (cloudConfigured) { try {await operate('new_ingredient',{name:newName.trim(),unit,branchId:activeBranch});setNewName('');setNotice('Ingrediente creado en la nube.');} catch(e){setNotice(e.message);}return;}
                    update(s => {
                    s.ingredients.push({ id: uid(), name: newName.trim(), unit, stock: 0, min: 0 });
                    return s;
                });
                    setNewName('');
                }}>Crear ingrediente</button>
              </div>
            </section>
          </div>
          <section className="panel">
            <h2>Historial de movimientos</h2>
            {movements.length ? movements.slice(0, 20).map(m => <div className="list-line" key={m.id}>
              <div>
                <strong>
                  {db.ingredients.find(i => i.id === m.ingredientId)?.name || 'Ingrediente'}
                </strong>
                <small>
                  {m.reason} ·
                  {m.by} · {db.branches.find(b=>b.id===m.branchId)?.name||m.branchId||'Compartido'}
                </small>
              </div>
              <b className={m.qty < 0 ? 'negative' : 'positive'}>
                {m.qty > 0 ? '+' : ''}
                {m.qty}
              </b>
            </div>) : <Empty text="No hay movimientos registrados."/>}
          </section>
          <section className="panel"><h2>Resumen y cierre de inventario</h2>
          <div className="row"><button className="btn primary" onClick={()=>setDailyClosings(v=>!v)}>{dailyClosings?'Ocultar cierre':'Preparar cierre de inventario'}</button></div>
          {dailyClosings&&<><p className="help">Saldos calculados; revisa físicamente antes de cerrar. La merma se registra como movimiento separado.</p>
          {db.ingredients.map(i=><div className="list-line" key={i.id}><span>{i.name}</span><strong>{stockOf(db,i.id,activeBranch).toFixed(2)} {i.unit}</strong></div>)}
          <button className="btn muted" disabled={!activeBranch} onClick={async ()=>{if(cloudConfigured){try{await operate('stock_close',{branchId:activeBranch});setDailyClosings(false);setNotice('Cierre guardado en la nube.');}catch(e){setNotice(e.message);}return;}update(s=>{s.inventoryClosings ||= [];s.inventoryClosings.unshift({id:uid(),at:new Date().toISOString(),branchId:activeBranch,by:user.id,stocks:s.ingredients.map(i=>({id:i.id,qty:stockOf(s,i.id,activeBranch)}))});return s;});setDailyClosings(false);}}>Guardar cierre calculado</button></>}
          </section>
          {notice && <p className="feedback" role="status">{notice}</p>}
        </>;
}
