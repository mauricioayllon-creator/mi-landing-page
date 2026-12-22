import { NextResponse } from 'next/server'
import { randomBytes, timingSafeEqual } from 'node:crypto'

export const dynamic = 'force-dynamic'
const origin = 'https://mauricio-ayllon.com'
const callback = origin + '/api/tiktok/callback'
const env = process.env
const names = {mauricio:'mauricio.ayllon.rivera', fernet:env.TIKTOK_FERNET_USERNAME}
const headers = {'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action https://mauricio-ayllon.com https://*.tiktok.com"}
const cookie = '__Host-tk'
const nonce = () => randomBytes(32).toString('hex')
function ready(){
  return ['TIKTOK_CLIENT_ID','TIKTOK_CLIENT_SECRET','TIKTOK_AUTH_URL','UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','TIKTOK_ADMIN_KEY','CRON_SECRET'].every(k=>env[k]) && env.TIKTOK_ADMIN_KEY.length>=32
}
function matches(a,b){
  return !!b && typeof a==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b))
}
async function db(op,key,...args){
  const r=await fetch(env.UPSTASH_REDIS_REST_URL,{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+env.UPSTASH_REDIS_REST_TOKEN,'Content-Type':'application/json'},body:JSON.stringify([op,'grow:tk:'+key,...args]),signal:AbortSignal.timeout(6000)})
  const j=await r.json()
  if(!r.ok||j.error) throw Error()
  return j.result
}
async function api(path,body,token){
  const r=await fetch('https://business-api.tiktok.com/open_api/v1.3/'+path,{cache:'no-store',method:body?'POST':'GET',headers:token?{'Access-Token':token}:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)})
  const j=await r.json()
  if(!r.ok||j.code!==0||!j.data) throw Error()
  return j.data
}
async function exchange(params){
  return api('tt_user/oauth2/'+(params.auth_code?'token':'refresh_token')+'/',{client_id:env.TIKTOK_CLIENT_ID,client_secret:env.TIKTOK_CLIENT_SECRET,...params})
}
async function profile(t,id){
  if(!t.open_id||!t.access_token) throw Error()
  const p=await api('business/get/?'+new URLSearchParams({business_id:t.open_id,fields:'["username"]'}),null,t.access_token)
  if(!names[id]||p.username!==names[id]) throw Error()
}
async function sync(id,fresh){
  const lock='lock:'+id
  if(!await db('SET',lock,'1','NX','EX',90)) throw Error()
  try{
    let t=fresh||JSON.parse(await db('GET',id))
    if(!t) return
    if(!fresh && Date.now()>=t.until-3600000){
      const n=await exchange({grant_type:'refresh_token',refresh_token:t.refresh_token})
      if(!n.access_token||!Number(n.expires_in)||(n.open_id&&n.open_id!==t.open_id)) throw Error()
      t={...t,access_token:n.access_token,refresh_token:n.refresh_token||t.refresh_token,until:Date.now()+Number(n.expires_in)*1000}
      await db('SET',id,JSON.stringify(t))
    }
    await profile(t,id)
    if(fresh){
      if(!t.refresh_token||!Number(t.expires_in)) throw Error()
      t.until=Date.now()+Number(t.expires_in)*1000
      t.username=names[id]
      await db('SET',id,JSON.stringify(t))
    }
    const data=await api('business/video/list/?'+new URLSearchParams({business_id:t.open_id,fields:JSON.stringify(['item_id','caption','likes','comments','shares','video_views','create_time']),max_count:'20'}),null,t.access_token)
    if(!Array.isArray(data.videos)) throw Error()
    await db('SET',id,JSON.stringify({...t,videos:data.videos,updated:Date.now()}))
  }finally{await db('DEL',lock)}
}
function back(msg=''){
  return NextResponse.redirect(origin+'/tiktok'+(msg?'?'+msg:''),{status:303,headers})
}
async function session(req){
  const s=req.cookies.get(cookie)?.value
  return ready()&&s&&await db('GET','session:'+s)?s:null
}
const esc=v=>String(v??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const button=(action,label)=>'<button name="action" value="'+action+'">'+label+'</button>'
function page(body){
  return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Grow · TikTok</title><style>
  *{box-sizing:border-box}body{background:#101213;color:#fafafa;font:16px/1.5 system-ui;margin:9vh auto;padding:0 5%;max-width:900px}small{color:#a1efc1;letter-spacing:.15em}h1{font-size:clamp(36px,6vw,62px);letter-spacing:-.05em;margin:12px 0}section{padding:24px;background:#1c2022;border:1px solid #363b3d;border-radius:20px;margin:18px 0;overflow-wrap:anywhere}p{color:#cbd3d6}button,input{font:inherit;padding:12px;border-radius:10px;border:0;margin:5px 5px 5px 0;max-width:100%}button{background:#a1efc1;color:#10251a;font-weight:bold;cursor:pointer}article{border-top:1px solid #42484b;padding:16px 0}</style>
  <small>GROW / ANALÍTICA</small><h1>TikTok</h1><form method="post" action="/tiktok">${body}</form></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
}
export async function GET(req){
  const q=req.nextUrl.searchParams
  if(req.nextUrl.pathname==='/api/tiktok/sync'){
    if(!ready()||!matches(req.headers.get('authorization'),'Bearer '+env.CRON_SECRET)) return new Response(null,{status:403,headers})
    const results=await Promise.allSettled(Object.keys(names).filter(k=>names[k]).map(k=>sync(k)))
    return new Response(null,{status:results.some(r=>r.status==='rejected')?502:204,headers})
  }
  try{
    if(!ready()) return page('<section><h2>Conexión pendiente</h2><p>La integración todavía no está habilitada. No se están consultando cuentas.</p></section>')
    const s=await session(req)
    if(!s) return page('<section><h2>Acceso privado</h2><input required type="password" name="key" placeholder="Clave de acceso">'+button('login','Entrar')+'</section>')
    if(req.nextUrl.pathname==='/api/tiktok/callback'){
      const state=q.get('state'),code=q.get('auth_code')||q.get('code')
      if(!state||!code) return back('error')
      const id=await db('GETDEL','state:'+s+':'+state)
      if(!id||!names[id]) return back('error')
      await sync(id,await exchange({grant_type:'authorization_code',auth_code:code,redirect_uri:callback}))
      return back('ok')
    }
    let html=q.has('error')?'<p>No se pudo completar la operación. Verificá la cuenta y los permisos.</p>':q.has('ok')?'<p>Datos actualizados.</p>':''
    let first=false
    for(const id of Object.keys(names)){
      const t=JSON.parse(await db('GET',id))
      html+='<section><h2>'+(id==='mauricio'?'Mauricio':'Fernet')+'</h2>'
      if(id==='fernet'&&(!first||!names[id])) html+='<p>Pendiente de verificar primero a Mauricio y configurar el usuario de Fernet.</p>'
      else{
        html+='<p>@'+esc(names[id])+'</p>'
        if(t?.username===names[id]&&t.updated){
          first=true
          html+='<p>Última lectura · '+new Date(t.updated).toLocaleString('es-BO',{timeZone:'America/La_Paz'})+' (Bolivia)</p>'+button('sync-'+id,'Actualizar')
          html+=t.videos.sort((a,b)=>b.video_views-a.video_views).map((v,i)=>'<article>'+(i===0&&v.video_views>0?'<small>MÁS VISTO DE LA LISTA</small><br>':'')+esc(v.caption||v.item_id)+'<p>'+esc(v.video_views)+' vistas · '+esc(v.likes)+' me gusta · '+esc(v.comments)+' comentarios · '+esc(v.shares)+' compartidos</p></article>').join('')||'<p>Sin videos disponibles.</p>'
        }
        html+=button('link-'+id,t?'Volver a conectar':'Conectar con TikTok')
      }
      html+='</section>'
    }
    return page(html+button('logout','Salir'))
  }catch{return req.nextUrl.pathname.endsWith('callback')?back('error'):page('<p>Servicio temporalmente no disponible.</p>')}
}
export async function POST(req){
  if(!ready()||req.headers.get('origin')!==origin) return new Response(null,{status:403,headers})
  try{
    const f=await req.formData(),action=f.get('action')
    if(action==='login'&&matches(f.get('key'),env.TIKTOK_ADMIN_KEY)){
      const s=nonce(),r=back()
      await db('SET','session:'+s,'1','EX',28800)
      r.cookies.set(cookie,s,{secure:true,httpOnly:true,sameSite:'lax',path:'/',maxAge:28800})
      return r
    }
    const s=await session(req)
    if(!s) return back()
    if(action==='logout'){await db('DEL','session:'+s);return back()}
    const [op,id]=String(action).split('-')
    if(!Object.hasOwn(names,id)||!names[id]) return back('error')
    if(id==='fernet'&&!JSON.parse(await db('GET','mauricio'))?.updated) return back('error')
    if(op==='sync'){await sync(id);return back('ok')}
    if(op!=='link') return back('error')
    const u=new URL(env.TIKTOK_AUTH_URL),state=nonce()
    if(u.protocol!=='https:'||!u.hostname.endsWith('.tiktok.com')) throw Error()
    u.searchParams.set('state',state)
    u.searchParams.set('redirect_uri',callback)
    await db('SET','state:'+s+':'+state,id,'EX',600)
    return NextResponse.redirect(u,{status:303,headers})
  }catch{return back('error')}
}
