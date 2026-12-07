// Calendario de negocio: Caracas, semanas ISO de lunes a domingo.
export function fechaCaracas(value=new Date()){
 const d=new Date(value); if(!Number.isFinite(d.getTime()))return '';
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
 return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');
}
export function sumarDias(day,n){
 const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);
}
export function semanaDe(day){
 const d=new Date(day+'T12:00:00Z'), monday=sumarDias(day,-((d.getUTCDay()+6)%7));
 const thursday=sumarDias(monday,3),year=thursday.slice(0,4);
 const first=new Date(year+'-01-04T12:00:00Z'),firstMonday=sumarDias(year+'-01-04',-((first.getUTCDay()+6)%7));
 const number=1+Math.round((Date.parse(monday)-Date.parse(firstMonday))/604800000);
 return {period:year+'-S'+String(number).padStart(2,'0'),start:monday,end:sumarDias(monday,6),days:Array.from({length:7},(_,i)=>sumarDias(monday,i))};
}
export function resumenAsistencia(records,id,days,today=fechaCaracas()){
 const marked=new Map(); for(const a of records||[]){if(a.employeeId!==id||!['entrada','inasistencia'].includes(a.type))continue;const day=a.day||fechaCaracas(a.at);if(day&&!marked.has(day))marked.set(day,a.type==='entrada'?'present':'absent');}
 const statuses=days.map(day=>({day,status:marked.has(day)?marked.get(day):day<today?'unmarked':day===today?'today':'future'}));
 return {statuses,present:statuses.filter(x=>x.status==='present').length,absent:statuses.filter(x=>x.status==='absent').length,unmarked:statuses.filter(x=>x.status==='unmarked').length};
}
export function diasMes(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return [];
 const first=month+'-01',days=[];
 for(let i=0;i<31;i++){const day=sumarDias(first,i);if(!day.startsWith(month))break;days.push(day);}
 return days;
}
export function pagoPeriodo(payroll,id,period){return (payroll||[]).find(p=>p.employeeId===id&&p.period===period);}
