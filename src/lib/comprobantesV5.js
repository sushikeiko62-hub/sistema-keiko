// Comprobantes privados: nunca guardar imágenes base64 en el estado POS.
export const RECEIPT_BUCKET='keiko-expense-receipts';
export const MAX_RECEIPT_BYTES=5*1024*1024;
const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
export function receiptPath(userId,expenseId,file,token){
 if(!/^[0-9a-z-]{1,80}$/i.test(userId)||!/^[0-9a-z-]{1,80}$/i.test(expenseId)||!/^[0-9a-z-]{1,80}$/i.test(token))throw Error('Identificador de comprobante inválido');
 if(!file||!extensions[file.type]||!Number.isSafeInteger(file.size)||file.size<1||file.size>MAX_RECEIPT_BYTES)throw Error('Usa JPG, PNG, WebP o PDF de hasta 5 MB');
 return userId+'/'+expenseId+'/'+token+'.'+extensions[file.type];
}
export async function uploadReceipt(client,user,expenseId,file,token){
 if(!client||!user?.active||user.role!=='owner')throw Error('Solo el dueño puede registrar comprobantes');
 const path=receiptPath(user.id,expenseId,file,token);
 const {error}=await client.storage.from(RECEIPT_BUCKET).upload(path,file,{upsert:false,contentType:file.type});
 if(error)throw Error(error.message);
 return {path,name:String(file.name||'Comprobante').slice(0,150),type:file.type,size:file.size};
}
export async function downloadReceipt(client,user,receipt){
 if(!client||!user?.active||user.role!=='owner')throw Error('Acceso no autorizado');
 if(!receipt?.path)throw Error('No hay comprobante');
 const {data,error}=await client.storage.from(RECEIPT_BUCKET).download(receipt.path);
 if(error)throw Error(error.message);
 return data;
}
