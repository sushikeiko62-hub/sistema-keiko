/**
 * RECETAS POR PRODUCTO — src/paginas/Recetas.jsx
 *
 * Esta pantalla permite que el dueño seleccione CADA plato del menú y le asigne
 * sus cantidades de ingredientes. También registra el costo USD por unidad
 * de cada ingrediente (costo global, compartido por todas las recetas).
 *
 * Al pulsar Guardar receta, se enlaza el listado de ingredientes con el ID
 * del producto. Las ventas descontarán automáticamente estas cantidades.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Save, ScrollText } from 'lucide-react';
import { Heading } from '../componentes/Comunes';
import { money, useApp } from '../store';

// Lee la receta guardada y la transforma en campos editables por ingrediente.
function crearFormulario(producto, ingredientes) {
  return ingredientes.map(ingrediente => ({
    ingredientId: ingrediente.id,
    quantity: (producto?.recipe || []).find(r => r.ingredientId === ingrediente.id)?.quantity || '',
    unitCostUsd: ingrediente.unitCostUsd || ''
  }));
}

export default function RecipesPage() {
  const { db, catalogWrite } = useApp();
  const [saving,setSaving]=useState(false);
  const [params, setParams] = useSearchParams();
  const primerProducto = db.products[0]?.id || '';
  const productId = db.products.some(p => p.id === params.get('producto'))
    ? params.get('producto')
    : primerProducto;
  const producto = db.products.find(p => p.id === productId);
  const [draft, setDraft] = useState(() => crearFormulario(producto, db.ingredients));
  const [editandoId, setEditandoId] = useState(productId);
  const [mensaje, setMensaje] = useState('');

  // Si se abrió otro producto desde Menú, reinicia los campos solo una vez.
  const filas = editandoId === productId ? draft : crearFormulario(producto, db.ingredients);

  const cambiarProducto = (id) => {
    setParams({ producto: id });
    const elegido = db.products.find(p => p.id === id);
    setDraft(crearFormulario(elegido, db.ingredients));
    setEditandoId(id);
    setMensaje('');
  };

  const cambiarFila = (ingredientId, campo, valor) => {
    const base = editandoId === productId ? draft : crearFormulario(producto, db.ingredients);
    setDraft(base.map(fila => fila.ingredientId === ingredientId ? { ...fila, [campo]: valor } : fila));
    setEditandoId(productId);
    setMensaje('');
  };

  const costo = filas.reduce((suma, fila) => suma + Number(fila.quantity || 0) * Number(fila.unitCostUsd || 0), 0);
  const totalPrecio = Number(producto?.price || 0);
  const margen = totalPrecio > 0 ? ((totalPrecio - costo) / totalPrecio) * 100 : 0;
  const usados = filas.filter(fila => Number(fila.quantity) > 0).length;
  const guardar = async () => {
    if (!producto||saving) return;
    if (filas.some(fila => Number(fila.quantity || 0) < 0 || Number(fila.unitCostUsd || 0) < 0)) {
      setMensaje('Las cantidades y los costos no pueden ser negativos.');
      return;
    }

    setSaving(true);
    try {
    const ok=await catalogWrite('recipe_save',{productId,rows:filas.map(f=>({ingredientId:f.ingredientId,quantity:Number(f.quantity||0),unitCostUsd:Number(f.unitCostUsd||0)}))},s => {
      const destino = s.products.find(p => p.id === productId);
      if (!destino) return s;

      // Receta exclusiva de este plato: todos los ingredientes con cantidad mayor a 0.
      destino.recipe = filas
        .filter(fila => Number(fila.quantity) > 0)
        .map(fila => ({ ingredientId: fila.ingredientId, quantity: Number(fila.quantity) }));

      // El costo unitario es global: también afectará el costo estimado de otros platos.
      for (const fila of filas) {
        const ingrediente = s.ingredients.find(i => i.id === fila.ingredientId);
        if (ingrediente) ingrediente.unitCostUsd = Number(fila.unitCostUsd) || 0;
      }
      return s;
    });

    if(!ok)throw Error('No se confirmó el guardado.');
    setMensaje(`Receta de ${producto.name} guardada correctamente.`);
    }catch(e){setMensaje(e.message);}finally{setSaving(false);}
  };

  return (
    <>
      <Heading title="Recetas por plato" subtitle="Selecciona cualquier producto del menú y configura sus ingredientes y costos." />

      <div className="recipes-layout">
        <aside className="panel recipe-selector">
          <div className="panel-header">
            <h2>Platos del menú</h2>
            <ScrollText size={20} />
          </div>
          <div className="recipe-product-list">
            {db.products.map(p => {
              const tieneReceta = (p.recipe || []).length > 0;
              return (
                <button
                  type="button"
                  key={p.id}
                  className={'recipe-product-option ' + (p.id === productId ? 'active' : '')}
                  onClick={() => cambiarProducto(p.id)}
                >
                  {p.image && <img src={p.image} alt="" />}
                  <span>
                    <strong>{p.name}</strong>
                    <small>{tieneReceta ? 'Receta configurada' : 'Sin receta'}</small>
                  </span>
                  <span className="recipe-product-price">{money(p.price)}</span>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="panel recipe-detail">
          {!producto ? (
            <div className="empty">Primero crea un producto en Gestión del menú.</div>
          ) : (
            <>
              <div className="recipe-detail-header">
                {producto.image && <img className="recipe-detail-photo" src={producto.image} alt={producto.name} />}
                <div>
                  <div className="eyebrow">RECETA VINCULADA AL PRODUCTO</div>
                  <h2>{producto.name}</h2>
                  <p className="muted-text">{producto.description}</p>
                </div>
              </div>

              <div className="recipe-stat-row">
                <div><small>Precio de venta</small><strong>{money(totalPrecio)}</strong></div>
                <div><small>Costo de esta receta</small><strong>{money(costo)}</strong></div>
                <div><small>Margen bruto estimado</small><strong>{margen.toFixed(1)} %</strong></div>
              </div>

              <div className="recipe-table-head">
                <span>Ingrediente</span>
                <span>Cantidad utilizada</span>
                <span>Costo USD / unidad</span>
                <span>Costo en el plato</span>
              </div>
              {filas.map(fila => {
                const ingrediente = db.ingredients.find(i => i.id === fila.ingredientId);
                return (
                  <div className="recipe-edit-row" key={fila.ingredientId}>
                    <strong>{ingrediente?.name || 'Ingrediente'}</strong>
                    <label>
                      <span>Cantidad ({ingrediente?.unit || 'unidad'})</span>
                      <input
                        type="number" min="0" step="any" placeholder="0"
                        value={fila.quantity}
                        onChange={e => cambiarFila(fila.ingredientId, 'quantity', e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Costo / {ingrediente?.unit || 'unidad'}</span>
                      <input
                        type="number" min="0" step="0.0001" placeholder="0.0000"
                        value={fila.unitCostUsd}
                        onChange={e => cambiarFila(fila.ingredientId, 'unitCostUsd', e.target.value)}
                      />
                    </label>
                    <b>{money(Number(fila.quantity || 0) * Number(fila.unitCostUsd || 0))}</b>
                  </div>
                );
              })}

              <div className="recipe-footer">
                <p className="help">{usados} ingrediente(s) incluidos. El costo es estimado; no incluye mano de obra ni gastos operativos. Cambiar el costo unitario de un ingrediente afecta todas las recetas que lo utilicen.</p>
                <div className="row">
                  <a className="btn muted" href="/menu"><ArrowLeft size={16} /> Volver al menú</a>
                  <button className="btn primary" disabled={saving} onClick={guardar}><Save size={16} /> Guardar receta</button>
                </div>
              </div>
              {mensaje && <p className="feedback" role="status">{mensaje}</p>}
            </>
          )}
        </section>
      </div>
    </>
  );
}
