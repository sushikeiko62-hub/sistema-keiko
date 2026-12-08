/**
 * Administración de platos, fotos, precios, categorías y recetas.
 * Permite usar una URL de internet o subir una imagen desde el dispositivo.
 */
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImagePlus, Plus, Save, Upload, X } from 'lucide-react';
import { money, uid, useApp } from '../store';
import { permisoUsuario } from '../permisos';
import { Heading } from '../componentes/Comunes';

export default function MenuManager() {
  const { db, user, catalogWrite } = useApp();
  const canRecipe=permisoUsuario(user,'recetas');
  const [saving,setSaving]=useState(false);
  const navigate = useNavigate();
  const fileRef = useRef(null);
  const blank = () => ({ id: uid(), name: '', description: '', category: 'Rolls', price: 0, image: '', available: true, special: false, recipe: [] });
  const [form, setForm] = useState(null);
  const [uploadError, setUploadError] = useState('');

  const save = async (abrirReceta = false) => {
    if(saving||!form?.name.trim()||!Number.isFinite(Number(form.price))||Number(form.price)<0)return;
    const data={id:form.id,name:form.name.trim(),description:form.description||'',category:form.category||'Rolls',price:Number(form.price),image:form.image||'',available:!!form.available,special:!!form.special};
    setSaving(true);setUploadError('');
    try {
      const ok=await catalogWrite('product_save',data,s=>{
        const idx=s.products.findIndex(p=>p.id===data.id);
        if(idx<0)s.products.push({...data,recipe:[]});
        else s.products[idx]={...s.products[idx],...data};
        return s;
      });
      if(!ok)throw Error('No se confirmó el guardado.');
      setForm(null);
      if(abrirReceta&&canRecipe)navigate('/recetas?producto='+encodeURIComponent(data.id));
    }catch(e){setUploadError(e.message);}finally{setSaving(false);}
  };

  // SUBIR FOTOGRAFÍA: reduce tamaño para no saturar el almacenamiento del navegador.
  const onFile = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError('');
    if (!file.type.startsWith('image/')) {
      setUploadError('Selecciona un archivo de imagen.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const picture = new Image();
      picture.onload = () => {
        const maxWidth = 1100;
        const scale = Math.min(1, maxWidth / Math.max(picture.width, picture.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(picture.width * scale));
        canvas.height = Math.max(1, Math.round(picture.height * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(picture, 0, 0, canvas.width, canvas.height);
        setForm(v => ({ ...v, image: canvas.toDataURL('image/jpeg', 0.76) }));
      };
      picture.onerror = () => setUploadError('No se pudo abrir esta fotografía.');
      picture.src = String(reader.result || '');
    };
    reader.onerror = () => setUploadError('No se pudo leer la imagen seleccionada.');
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  return (
    <>
      <Heading title="Gestión del menú" subtitle="Edita productos, fotos, precios, recetas y platos especiales.">
        <button className="btn primary" onClick={() => setForm(blank())}>
          <Plus size={17} /> Nuevo producto
        </button>
      </Heading>

      {form && (
        <section className="panel editor">
          <div className="panel-header">
            <h2>{db.products.some(p => p.id === form.id) ? 'Editar producto' : 'Crear producto'}</h2>
            <button className="icon-button" onClick={() => setForm(null)}>
              <X size={20} />
            </button>
          </div>

          <div className="form-grid">
            <label>
              Nombre
              <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              Precio USD
              <input type="number" min="0" step="0.01" value={form.price} onChange={e => setForm({ ...form, price: Number(e.target.value) })} />
            </label>
            <label>
              Categoría
              <input value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} />
            </label>
            <label>
              URL de fotografía
              <input value={form.image} onChange={e => setForm({ ...form, image: e.target.value })} placeholder="https://..." />
            </label>
          </div>

          <div className="upload-row">
            <button type="button" className="btn muted" onClick={() => fileRef.current?.click()}>
              <Upload size={16} /> Subir foto desde el dispositivo
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onFile} />
            <span className="help">Puedes usar una URL o una imagen subida desde tu equipo. Las imágenes se comprimen para guardarlas localmente.</span>
          </div>
          {uploadError && <p className="feedback" role="alert">{uploadError}</p>}

          {form.image && (
            <div className="image-preview-box">
              <img src={form.image} alt={form.name || 'Vista previa'} className="menu-form-image" />
            </div>
          )}

          <label>
            Descripción
            <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
          </label>

          <div className="row">
            <label className="check">
              <input type="checkbox" checked={form.available} onChange={e => setForm({ ...form, available: e.target.checked })} /> Disponible
            </label>
            <label className="check">
              <input type="checkbox" checked={form.special} onChange={e => setForm({ ...form, special: e.target.checked })} /> Especial
            </label>
          </div>

          <div className="recipe-shortcut">
            <strong>Receta de este producto</strong>
            <p className="help">Después de guardar el plato, puedes indicar cuánto arroz, salmón y demás ingredientes usa, además del costo por ingrediente.</p>
          </div>
          <div className="row">
            <button className="btn muted" disabled={saving} onClick={() => save(false)}>
              <Save size={16} /> Guardar producto
            </button>
            <button className="btn primary" disabled={saving||!canRecipe} onClick={() => save(true)}>
              <Save size={16} /> Guardar y editar receta
            </button>
          </div>
        </section>
      )}

      <div className="product-grid admin-grid">
        {db.products.map(p => (
          <div className="product-tile" key={p.id}>
            <div className="product-cover">
              {p.image ? <img src={p.image} alt={p.name} /> : <div className="image-placeholder"><ImagePlus size={28} /></div>}
            </div>
            <div className="product-details">
              <strong>{p.name}</strong>
              <details><summary>Ver información del producto</summary><p style={{whiteSpace:'pre-wrap'}}>{p.description||'Sin descripción'}</p><p>Categoría: {p.category}</p><p>Precio: {money(p.price)}</p>{(p.recipe||[]).map((r,n)=>{const i=db.ingredients.find(i=>i.id===r.ingredientId);return <div key={n}>{i?.name||'Ingrediente'} · {r.quantity} {i?.unit}</div>})}</details>
              <div className="product-bottom">
                <b>{money(p.price)}</b>
                <button className="btn muted" onClick={() => setForm(structuredClone(p))}>Editar</button>
              </div>
              <button className="btn muted full recipe-tile-button" disabled={!canRecipe} onClick={() => navigate(`/recetas?producto=${encodeURIComponent(p.id)}`)}>
                Abrir receta de este plato
              </button>
              <span className={'badge ' + (p.available ? 'badge-approved' : 'badge-cancelled')}>
                {p.available ? 'Disponible' : 'Oculto'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
