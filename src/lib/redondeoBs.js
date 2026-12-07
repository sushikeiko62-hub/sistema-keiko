// Regla comercial Keiko: >= 5 céntimos sube al bolívar entero siguiente.
// Los USD y los registros históricos no se modifican.
export const REGLA_BS='bs-entero-umbral-05-v1';
export function redondearCentimosBs(cents){
 if(!Number.isSafeInteger(cents))throw Error('Importe en céntimos inválido');
 const abs=Math.abs(cents),whole=Math.floor(abs/100),rest=abs%100;
 return Math.sign(cents)*(whole+(rest>=5?1:0))*100;
}
export function redondearBs(value){
 const n=Number(value);
 if(!Number.isFinite(n)||Math.abs(n)>9000000000000)throw Error('Importe en bolívares inválido');
 // Normalize to the nearest cent before applying the explicit five-cent threshold.
 const cents=Math.sign(n)*Math.round((Math.abs(n)+Number.EPSILON)*100+1e-7);
 return redondearCentimosBs(cents)/100;
}
export function centimosMoneda(value,currency){
 const n=Number(value);
 if(!Number.isFinite(n))throw Error('Importe inválido');
 return currency==='VES'||currency==='Bs'?redondearBs(n)*100:Math.round(n*100);
}
export function detalleRedondeoBs(value){
 const original=Math.round(Number(value)*100)/100,importe=redondearBs(value);
 return {regla:REGLA_BS,originalBs:original,importeBs:importe,ajusteBs:Math.round((importe-original)*100)/100};
}
export function tasaOperativaBs(value){const n=Number(value);return Number.isFinite(n)&&n>0?redondearBs(n):null;}
