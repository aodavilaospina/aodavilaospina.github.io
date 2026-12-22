import {labels} from './model.js'

export const clean=s=>typeof s==='string'?s.trim().replace(/\s+/g,' '):''
export const fold=s=>clean(s).toLowerCase()
export const builtins=[{id:'project',title:'Project'},{id:'people',title:'Team'}]
export const optionId=(kind,name)=>kind+':'+fold(name)
export function validOption(o){
  return o && ['label','field'].includes(o.kind) && clean(o.title) && o.title.length<=40 &&
    o.id===optionId(o.kind,o.title) && !['general','project','team'].includes(fold(o.title)) &&
    (o.kind==='field'||/^#[0-9a-f]{6}$/i.test(o.color))
}
export function catalog(settings,tasks){
  const colors=new Map(Object.entries(labels)),fields=[...builtins]
  for(const t of tasks){
    if(clean(t.label)&&!colors.has(t.label))colors.set(t.label,'#636e79')
  }
  for(const {task:o} of settings){
    if(!validOption(o))continue
    if(o.kind==='field'){
      if(!o.removed)fields.push({id:o.id,title:o.title})
    }else if(o.removed)colors.delete(o.title)
    else colors.set(o.title,o.color)
  }
  return {colors,fields}
}
export function values(t,id){
  const value=id==='project'||id==='people'?t[id]:t.markers?.[id]
  return clean(value).split(id==='people'?',':/\n/).map(clean).filter(Boolean)
}
export function suggestions(tasks,id){
  const choices=new Map()
  for(const t of tasks)for(const s of values(t,id))if(!choices.has(fold(s)))choices.set(fold(s),s)
  return [...choices.values()].sort((a,b)=>a.localeCompare(b))
}
export function matches(t,filters){
  return [...filters].every(([id,pick])=>values(t,id).some(s=>fold(s)===fold(pick)))
}
export function ink(hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(s=>parseInt(s,16)/255).map(n=>n<.04045?n/12.92:((n+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b>.18?'#17202a':'#fff'
}
