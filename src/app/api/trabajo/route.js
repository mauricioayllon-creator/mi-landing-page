import { get, put } from '@vercel/blob'
import { createHash,timingSafeEqual } from 'node:crypto'
export const dynamic='force-dynamic'
const archivo='trabajo/v1.enc'
const cab={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const fallo=n=>new Response(null,{status:n,headers:cab})
// El almacenamiento compara la etiqueta del archivo. La transferencia comprimida
// puede añadir W/ al mismo identificador entre comillas. Conservar las comillas.
const etiqueta=s=>s?.replace(/^W\/(?="[a-f0-9]{32}"$)/i,'')
async function manejar(r){
 const token=r.headers.get('authorization')||''
 if(!timingSafeEqual(createHash('sha256').update(token).digest(),Buffer.from('570b89d9755fc1b6f261fd9d493e55da9b81b8ff9da2ec7dfbceca4b3d12b82a','hex')))return fallo(403)
 if(!process.env.BLOB_READ_WRITE_TOKEN&&!process.env.BLOB_STORE_ID)return fallo(503)
 try{
  if(r.method==='GET'){
   const b=await get(archivo,{access:'private',useCache:false,headers:{'accept-encoding':'identity'}})
   if(!b)return fallo(204)
   if(!b.stream||!b.blob.etag)return fallo(502)
   return new Response(b.stream,{headers:{...cab,'X-Version':etiqueta(b.blob.etag),'Content-Type':'application/octet-stream'}})
  }
  if(r.headers.get('origin')!=='https://mauricio-ayllon.com')return fallo(403)
  const version=etiqueta(r.headers.get('x-version')),body=await r.text()
  if(!version||body.length>3600000||body.length<60||!/^[A-Za-z0-9+/=]+$/.test(body))return fallo(400)
  const res=await put(archivo,body,{access:'private',addRandomSuffix:false,contentType:'application/octet-stream',
   ...(version==='nueva'?{allowOverwrite:false}:{allowOverwrite:true,ifMatch:version})})
  return new Response(null,{status:204,headers:{...cab,'X-Version':etiqueta(res.etag)}})
 }catch(e){return fallo(/precondition|already exists|condition failed/i.test(e.name+' '+e.message)?409:502)}
}
export const GET=manejar
export const PUT=manejar
