export const labels = {General:'#002852',Research:'#4682b4',Learning:'#db9634',Tools:'#7d5a8c',Teaching:'#b34e53',Logistics:'#636e79',Personal:'#5c8a5c'}
export const iso = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
export const date = s => new Date(s+'T12:00:00')
// Prefer the day saved at completion, even when viewing from a different time zone.
export function completionDay(task){
  if(task.finishedDay)return task.finishedDay
  if(!task.completedAt)return ''
  if(/^\d{4}-\d\d-\d\d$/.test(task.completedAt))return task.completedAt
  const d=new Date(task.completedAt)
  return Number.isNaN(d.getTime())?'':iso(d)
}
export function progress(tasks,today,period='quarter'){
  const d=date(today),y=d.getFullYear(),m=d.getMonth()
  let start=iso(new Date(y,3*Math.floor(m/3),1,12))
  if(period==='rolling'){
    // Exclude the three-month anniversary, clamped to the last valid day.
    const last=new Date(y,m-2,0,12).getDate()
    start=iso(new Date(y,m-3,Math.min(last,d.getDate())+1,12))
  }else if(period==='all')start=''
  const open=tasks.filter(t=>t.status!=='done').length
  const done=tasks.filter(t=>{
    if(t.status!=='done')return false
    const day=completionDay(t)
    return !start||(day>=start&&day<=today)
  }).sort((a,b)=>completionDay(b).localeCompare(completionDay(a))||String(b.completedAt).localeCompare(String(a.completedAt)))
  const total=open+done.length
  return {start,open,done,total,rate:total?Math.round(done.length/total*100):0}
}
export function shift(s,n) {
  const d=date(s)
  d.setDate(d.getDate()+n)
  return iso(d)
}
export const monday = s => shift(s,-((date(s).getDay()+6)%7))
export function effective(t,today) {
  if (!t.plan) return ''
  const end = t.status==='done' ? t.finishedDay || t.plan : today
  return t.plan < end ? end : t.plan
}
// Use calendar dates, so a DST transition never changes the horizon.
export function horizon({plan,due}){
  if(!plan && !due)return ''
  if(!plan || !due || due<=plan)return 'Daily'
  return due<=shift(plan,7)?'Weekly':'Monthly'
}
export function onDay(t,s,today) {
  if(t.plan && t.due>t.plan && s>=t.plan && s<=t.due){
    return t.status!=='done' || !t.finishedDay || s<=t.finishedDay
  }
  return effective(t,today)===s || t.due===s
}
export function normalize(t) {
  if(!t || typeof t.title!=='string'||!t.title.trim()||typeof t.id!=='string'||!t.id||
    !['open','done'].includes(t.status) || (t.steps && (!Array.isArray(t.steps)||t.steps.some(x=>typeof x?.text!=='string'))) ||
    [t.plan,t.due,t.finishedDay].some(x=>x && (typeof x!=='string'||!/^\d{4}-\d\d-\d\d$/.test(x)||iso(date(x))!==x)) ||
    (t.markers!=null && (typeof t.markers!=='object'||Array.isArray(t.markers)||Object.values(t.markers).some(v=>typeof v!=='string'))) ||
    ['description','people','project'].some(k=>t[k]!=null && typeof t[k]!=='string')) throw Error('Invalid task record')
  // Only the original dashboard used these legacy names. New labels can reuse them.
  const name = !t.markers && t.label==='Admin'?'Logistics':!t.markers && t.label==='Website'?'Tools':t.label
  return {...t,description:t.description||'',steps:t.steps||[],label:typeof name==='string'&&name.trim()?name:'General'}
}
export function legacy(base,changes={}) {
  const {edits={},deletes=[],newTasks=[]}=changes
  const all=new Map([...base,...newTasks].map(t=>[t.id,t]))
  return [...all.values()].filter(t=>!deletes.includes(t.id)).map(t=>normalize({...t,...edits[t.id]}))
}
export function candidates(current, rows) {
  if (!Array.isArray(rows)) throw Error('Choose a JSON array of tasks')
  const known = new Set(current.map(t=>t.id))
  return rows.map(normalize).filter(t=>!known.has(t.id) && known.add(t.id))
}
export function checklist(text,old=[]) {
  const used=new Set()
  return text.split('\n').map(s=>s.trim()).filter(Boolean).map(text=>{
    const match=old.find(x=>x.text===text&&!used.has(x))
    used.add(match)
    return {text,done:!!match?.done}
  })
}
