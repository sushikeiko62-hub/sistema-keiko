import {redondearBs} from '../lib/redondeoBs';
/**
 * Apertura de turno, métodos de cobro, gastos y cierre de caja.
 * Solo la cajera y el dueño manejan esta sección.
 */
import { useMemo, useState, useEffect } from 'react';
import { CircleDollarSign, CreditCard, Users, Wallet } from 'lucide-react';
import { money, moneyBs, orderTotal, paymentOptions, uid, useApp } from '../store';
import { Heading, Stat } from '../componentes/Comunes';

export default function Cash() {
  const { offline, db, user, update, activeSession, cloudConfigured, operate } = useApp();
  const [notice,setNotice] = useState('');
  const localMode=offline?.enabled&&offline.state.status==='offline';
  const shiftPending=offline?.enabled&&offline.state.entries.some(e=>['open_shift','close_shift'].includes(e.operation));
  const lastClosed=db.sessions.filter(s=>s.closedAt&&(s.branchId||'central')===db.settings.activeBranchId).sort((a,b)=>b.closedAt.localeCompare(a.closedAt))[0];
  const [openBs, setOpenBs] = useState(String(lastClosed?.countedBs??0));
  const [openUsd, setOpenUsd] = useState(String(lastClosed?.countedUsd??0));
  useEffect(()=>{if(!activeSession){setOpenBs(String(lastClosed?.countedBs??0));setOpenUsd(String(lastClosed?.countedUsd??0));}},[activeSession?.id,lastClosed?.id,db.settings.activeBranchId]);
  const [countBs, setCountBs] = useState('');
  const [countUsd, setCountUsd] = useState('');
  const [type, setType] = useState('out');
  const [currency, setCurrency] = useState('Bs');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');

  const paid = activeSession
    ? db.orders.filter(o => o.paidAt && o.paidAt >= activeSession.openedAt && o.branchId === activeSession.branchId && !activeSession.closedAt)
    : [];

  const byMethod = useMemo(() => {
    return paymentOptions().map(method => ({
      method,
      total: paid
        .flatMap(o => o.payments || [])
        .filter(payment => payment.method === method)
        .reduce((sum, payment) => sum + Number(payment.amountUsd || 0), 0)
    }));
  }, [paid]);

  const calculate = (kind) => {
    if (!activeSession) return 0;
    const start = kind === 'Bs' ? Number(activeSession.openingBs || 0) : Number(activeSession.openingUsd || 0);

    const cashPay = paid.flatMap(o => o.payments || []).reduce((sum, payment) => {
      if (kind === 'Bs') return sum + Number(payment.cashImpactBs || 0);
      return sum + Number(payment.cashImpactUsd || 0);
    }, 0);

    const movements = activeSession.movements
      .filter(m => m.currency === kind)
      .reduce((sum, movement) => sum + (movement.type === 'in' ? movement.amount : -movement.amount), 0);

    return start + cashPay + movements;
  };

  return (
    <>
      <Heading title="Caja y cierres" subtitle="Apertura, control de movimientos, pagos mixtos y cierre por moneda." />
      {offline?.enabled&&offline.state.pending>0&&<p className="notice" role="status">{offline.state.pending} operaciones pendientes. Los saldos mostrados son los últimos confirmados; no representan el efectivo local pendiente. {shiftPending?'Apertura o cierre en revisión: no recibir más efectivo.':''}</p>}

      {!activeSession ? (
        <section className="panel narrow">
          <h2>Abrir caja</h2>
          <p className="muted-text">{lastClosed?'Fondo sugerido según el último cierre de esta sucursal. Confirma el efectivo físico antes de abrir.':'Registra el fondo inicial para comenzar a cobrar.'}</p>
          <label>
            Efectivo inicial en bolívares
            <input type="number" min="0" value={openBs} onChange={e => setOpenBs(e.target.value)} />
          </label>
          <label>
            Efectivo inicial en USD
            <input type="number" min="0" value={openUsd} onChange={e => setOpenUsd(e.target.value)} />
          </label>
          <button className="btn primary full" disabled={shiftPending} onClick={async () => {
            if (cloudConfigured) { try { const payload={openingBs:Number(openBs)||0,openingUsd:Number(openUsd)||0,branchId:db.settings.activeBranchId};if(localMode)await offline.captureAction('open_shift',payload);else await operate('open_shift',payload);setNotice(localMode?'Solicitud de apertura guardada. No cobres hasta que la nube confirme la caja.':'Caja abierta y guardada en la nube.'); } catch(e) { setNotice(e.message); } return; }
            update(s => {
              s.sessions.unshift({
                id: uid(),
                openedAt: new Date().toISOString(),
                openedBy: user.id,
                branchId: s.settings.activeBranchId||'central',
                openingBs: Number(openBs) || 0,
                openingUsd: Number(openUsd) || 0,
                movements: []
              });
              return s;
            });
          }}>Abrir caja</button>
        </section>
      ) : (
        <>
          <div className="stats-grid">
            <Stat label="Caja abierta por" value={db.users.find(u => u.id === activeSession.openedBy)?.name || 'Usuario'} icon={Users} />
            <Stat label="Ventas del turno" value={money(paid.reduce((sum, order) => sum + orderTotal(order), 0))} icon={CircleDollarSign} />
            <Stat label="Efectivo esperado Bs" value={moneyBs(calculate('Bs'))} icon={Wallet} detail="Neto después del vuelto" />
            <Stat label="Efectivo esperado USD" value={money(calculate('USD'))} icon={CreditCard} detail="Neto después del vuelto" />
          </div>

          <div className="two-cols">
            <section className="panel">
              <h2>Ventas por método</h2>
              {byMethod.map(x => (
                <div className="list-line" key={x.method}>
                  <span>{x.method}</span>
                  <strong>{money(x.total)}</strong>
                </div>
              ))}
              <p className="help">Las ventas se guardan en USD equivalentes. Si una línea se pagó en bolívares, el sistema usó la tasa BCV configurada.</p>
            </section>

            <section className="panel">
              <h2>Movimiento manual de efectivo</h2>
              <label>
                Tipo
                <select value={type} onChange={e => setType(e.target.value)}>
                  <option value="in">Entrada</option>
                  <option value="out">Salida</option>
                </select>
              </label>
              <label>
                Moneda
                <select value={currency} onChange={e => setCurrency(e.target.value)}>
                  <option>Bs</option>
                  <option>USD</option>
                </select>
              </label>
              <label>
                Cantidad
                <input type="number" min="0.01" value={amount} onChange={e => setAmount(e.target.value)} />{currency==='Bs'&&<small>Movimiento a registrar: {moneyBs(redondearBs(amount||0))}</small>}
              </label>
              <label>
                Motivo
                <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej. Cambio o gasto menor" />
              </label>
              <button className="btn muted full" disabled={shiftPending||!reason.trim() || Number(amount) <= 0} onClick={async () => {
                if (cloudConfigured) { try { const payload={sessionId: activeSession.id, type, currency, amount: Number(amount), reason, branchId: db.settings.activeBranchId}; const pending=offline?.enabled&&offline.state.status==='offline'; if(pending)await offline.captureAction('cash_move',payload);else await operate('cash_move',payload); setAmount(''); setReason(''); setNotice(pending?'Movimiento guardado en este equipo, pendiente de sincronización.':'Movimiento guardado en la nube.'); } catch(e) { setNotice(e.message); } return; }
                update(s => {
                  const session = s.sessions.find(x => x.id === activeSession.id);
                  session.movements.push({ id: uid(), date: new Date().toISOString(), type, currency, amount: currency==='Bs'?redondearBs(amount):Number(amount), originalAmount:Number(amount),roundingAdjustment:currency==='Bs'?redondearBs(amount)-Number(amount):0, reason });
                  return s;
                });
                setAmount('');
                setReason('');
              }}>Guardar movimiento</button>
            </section>
          </div>

          <section className="panel"><h2>Salidas de efectivo del turno</h2>{['Bs','USD'].map(c=><div className="list-line" key={c}><span>Total salidas {c}</span><strong>{c==='Bs'?moneyBs((activeSession.movements||[]).filter(m=>m.type==='out'&&m.currency===c).reduce((n,m)=>n+Number(m.amount||0),0)):money((activeSession.movements||[]).filter(m=>m.type==='out'&&m.currency===c).reduce((n,m)=>n+Number(m.amount||0),0))}</strong></div>)}{(activeSession.movements||[]).filter(m=>m.type==='out').map(m=><div className="list-line" key={m.id}><div><strong>{m.reason||'Salida'}</strong><small>{new Date(m.date||m.at).toLocaleString('es-VE')} · {db.users.find(u=>u.id===m.by)?.name||m.by||'Sin responsable registrado'}</small></div><strong>{m.currency==='Bs'?moneyBs(m.amount):money(m.amount)}</strong></div>)}<p className="help">Los pagos no efectivos no se descuentan de la caja física. El vuelto se registra por separado en la venta.</p></section>
          <section className="panel narrow">
            <h2>Cierre de caja</h2>
            <p className="muted-text">Cuenta el efectivo real en cada moneda. Si existe una diferencia, el cierre se bloqueará hasta que se revise y concilie; no registres movimientos ficticios para cuadrarlo.</p>
            <label>
              Efectivo contado Bs
              <input type="number" min="0" value={countBs} onChange={e => setCountBs(e.target.value)} />
            </label>
            <label>
              Efectivo contado USD
              <input type="number" min="0" value={countUsd} onChange={e => setCountUsd(e.target.value)} />
            </label>
            {countBs !== '' && countUsd !== '' && (
              <div className="notice">
                Diferencia Bs: {moneyBs(Number(countBs) - calculate('Bs'))} · Diferencia USD: {money(Number(countUsd) - calculate('USD'))}
                {(Math.abs(Number(countBs) - calculate('Bs')) > 0.01 || Math.abs(Number(countUsd) - calculate('USD')) > 0.01) && (
                  <p className="error">Descuadre detectado. No puedes cerrar la caja hasta conciliarlo con los registros reales.</p>
                )}
              </div>
            )}
            <button className="btn primary full" disabled={shiftPending||countBs === '' || countUsd === '' || (!localMode&&(Math.abs(Number(countBs) - calculate('Bs')) > 0.01 || Math.abs(Number(countUsd) - calculate('USD')) > 0.01))} onClick={async () => {
              if (window.confirm('¿Confirmar cierre de caja?')) {
                if (cloudConfigured) { try { const payload={sessionId:activeSession.id,countedBs:Number(countBs),countedUsd:Number(countUsd),branchId:db.settings.activeBranchId};if(localMode)await offline.captureAction('close_shift',payload);else await operate('close_shift',payload);setNotice(localMode?'Conteo guardado. Cierre pendiente de conciliación en la nube; no recibas más efectivo.':'Cierre registrado en la nube.'); } catch(e) { setNotice(e.message); } return; }
                update(s => {
                  const session = s.sessions.find(x => x.id === activeSession.id);
                  session.closedAt = new Date().toISOString();
                  session.countedBs = Number(countBs);
                  session.countedUsd = Number(countUsd);
                  session.closedBy = user.id;
                  return s;
                });
              }
            }}>Cerrar caja</button>
          </section>
        </>
      )}

      {notice && <p className="feedback" role="status">{notice}</p>}
      {db.sessions.filter(s => !!s.closedAt).length > 0 && (
        <section className="panel">
          <h2>Historial de cierres</h2>
          {db.sessions.filter(s => s.closedAt).map(s => (
            <div className="list-line" key={s.id}>
              <span>{new Date(s.closedAt).toLocaleString('es-VE')}</span>
              <span>{moneyBs(s.countedBs)} · {money(s.countedUsd)}</span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}