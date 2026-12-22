import {url,key} from './config.js'
import {normalize} from './model.js'
export const enabled=Boolean(url && key)
const sessionKey='andy.session'
export const session=()=>JSON.parse(localStorage.getItem(sessionKey)||'null')
export function logout(){localStorage.removeItem(sessionKey)}
async function api(path,options={},access){
  const response=await fetch(url+path,{...options,headers:{
    apikey:key,'Content-Type':'application/json',...(access?{Authorization:'Bearer '+access}:{}),...options.headers
  },cache:'no-store'})
  if(!response.ok)throw Error('Cloud request failed ('+response.status+'). Local edits saved.')
  return response.json()
}
async function authenticate(grant,data){
  const result=await api('/auth/v1/token?grant_type='+grant,{method:'POST',body:JSON.stringify(data)})
  const {access_token,refresh_token,user,expires_at}=result
  const s={access_token,refresh_token,id:user.id,email:user.email,expires_at}
  if(grant==='refresh_token'&&session()?.id!==s.id)throw Error('Account changed')
  localStorage.setItem(sessionKey,JSON.stringify(s))
  return s
}
export async function signup(email,password){
  await api('/auth/v1/signup',{method:'POST',body:JSON.stringify({email,password})})
}
export const login=(email,password)=>authenticate('password',{email,password})
function stable(value){
  return JSON.stringify(value,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])) : x)
}
// Reconcile per task, keeping both versions for a genuine same-record collision.
// A null task is a durable deletion. Old clients cannot silently resurrect it.
export function merge(records,cloud,uid,options=false){
  const map=new Map(records.map(r=>[r.id,r]))
  for(const row of cloud){
    if(row.owner_id!==uid) throw Error('Wrong account')
    const {id,version,task}=row
    if(task && (options?task.id:normalize(task).id)!==id)throw Error('Invalid cloud task')
    const local=map.get(id)
    if(local && local.version>=version) continue
    if(local?.dirty && stable(local.task)!==stable(task)){
      map.set(id,{...local,conflict:row})
    }else map.set(id,{id,version,task,dirty:false})
  }
  return [...map.values()]
}
export async function rpc(action,parameters={}){
  return api('/rest/v1/rpc/andy_'+action,{method:'POST',body:JSON.stringify(parameters)},session().access_token)
}
export async function reconcile(read,write,options=false){
  let s=session()
  if(!s)return
  if(s.expires_at<Date.now()/1000+60)s=await authenticate('refresh_token',{refresh_token:s.refresh_token})
  const path=options?'/rest/v1/andy_options':'/rest/v1/andy_tasks'
  const active=()=>session()?.id===s.id
  const rows=[]
  for(let offset=0;;){
    const page=await api(path+'?select=*&order=id&limit=500&offset='+offset,{},s.access_token)
    rows.push(...page)
    if(page.length<500)break
    offset+=page.length
  }
  if(!active())return
  const merged=merge(read(),rows,s.id,options)
  if(JSON.stringify(merged)!==JSON.stringify(read()))write(merged)
  for(const r of merged.filter(x=>x.dirty&&!x.conflict)){
    if(!active())return
    const updating=r.version>0
    const uri=path+(updating?'?id=eq.'+encodeURIComponent(r.id)+'&version=eq.'+r.version:'')
    const body={task:r.task,version:r.version+1,...(updating?{}:{id:r.id,owner_id:s.id})}
    const result=await api(uri,{method:updating?'PATCH':'POST',body:JSON.stringify(body),headers:{Prefer:'return=representation'}},s.access_token)
    if(!active()||!result.length)return
    write(read().map(x=>x.id===r.id?{...x,version:r.version+1,dirty:x!==r}:x))
  }
}
