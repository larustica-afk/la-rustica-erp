'use client'
import {useEffect,useState} from 'react'
import Link from 'next/link'
import {supabase} from '../../lib/supabase'

type Product={id:string,name:string,category:string,description?:string,unit:string,active:boolean,stock_managed:boolean}
type Price={channel:string,price:number,minimum_quantity:number}
type Stock={current:number,reserved:number}
export default function Catalog(){
 const [items,setItems]=useState<Product[]>([])
 const [prices,setPrices]=useState<Record<string,Price[]>>({})
 const [stock,setStock]=useState<Record<string,Stock>>({})
 const [targets,setTargets]=useState<Record<string,string>>({})
 const [notes,setNotes]=useState<Record<string,string>>({})
 const [loading,setLoading]=useState(true)
 const [show,setShow]=useState(false)
 const [name,setName]=useState('')
 const [category,setCategory]=useState('Panes')
 const [unit,setUnit]=useState('unidad')
 const [retail,setRetail]=useState('')
 const [pdv,setPdv]=useState('')
 const [err,setErr]=useState('')
 const [busy,setBusy]=useState('')
 const [sessionReady,setSessionReady]=useState(false)
 const [signedIn,setSignedIn]=useState(false)
 const [email,setEmail]=useState('')
 const [password,setPassword]=useState('')
 const [loginBusy,setLoginBusy]=useState(false)

 useEffect(()=>{
  if(!supabase){setErr('Falta configurar Supabase en el entorno.');setLoading(false);setSessionReady(true);return}
  supabase.auth.getSession().then(({data})=>{setSignedIn(!!data.session);setSessionReady(true);if(data.session)load()})
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{setSignedIn(!!session);setSessionReady(true);if(session)load();else setLoading(false)})
  return ()=>subscription.unsubscribe()
 },[])

 async function login(e:React.FormEvent){
  e.preventDefault();if(!supabase)return
  setLoginBusy(true);setErr('')
  const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password})
  if(error)setErr('No se pudo iniciar sesión: '+error.message)
  setLoginBusy(false)
 }
 async function logout(){if(!supabase)return;await supabase.auth.signOut();setItems([]);setSignedIn(false)}

 async function load(){
  if(!supabase)return
  setLoading(true);setErr('')
  const {data,error}=await supabase.from('products').select('*').order('category').order('name')
  if(error){setErr(error.message);setLoading(false);return}
  const rows=data||[];setItems(rows)
  const ids=rows.map(x=>x.id)
  if(ids.length){
   const [{data:p},{data:m,error:me},{data:r,error:re}]=await Promise.all([
    supabase.from('price_lists').select('*').in('product_id',ids).eq('active',true),
    supabase.from('stock_movements').select('product_id,quantity').in('product_id',ids),
    supabase.from('stock_reservations').select('product_id,quantity').in('product_id',ids)
   ])
   if(me||re)setErr((me||re)?.message||'No se pudo leer el stock.')
   const pm:Record<string,Price[]>={}
   ;(p||[]).forEach(x=>{pm[x.product_id]=(pm[x.product_id]||[]).concat([{channel:x.channel,price:Number(x.price),minimum_quantity:x.minimum_quantity}])})
   setPrices(pm)
   const sm:Record<string,Stock>={}
   rows.forEach(x=>sm[x.id]={current:0,reserved:0})
   ;(m||[]).forEach(x=>{if(sm[x.product_id])sm[x.product_id].current+=Number(x.quantity)})
   ;(r||[]).forEach(x=>{if(sm[x.product_id])sm[x.product_id].reserved+=Number(x.quantity)})
   setStock(sm)
  }
  setLoading(false)
 }
 async function add(){
  setErr('');if(!supabase)return
  if(!name.trim()){setErr('Ingresá el nombre del producto.');return}
  const sku='LR-'+name.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,24)
  const {data,error}=await supabase.from('products').insert({sku,name:name.trim(),category,unit,active:true,stock_managed:true}).select().single()
  if(error){setErr(error.message);return}
  const entries=[]
  if(retail)entries.push({product_id:data.id,channel:'retail',price:Number(retail),minimum_quantity:1})
  if(pdv)entries.push({product_id:data.id,channel:'pdv',price:Number(pdv),minimum_quantity:4})
  if(entries.length){const {error:e}=await supabase.from('price_lists').insert(entries);if(e){setErr('Producto creado; error al guardar precios: '+e.message);return}}
  setShow(false);setName('');setRetail('');setPdv('');load()
 }
 async function toggle(p:Product){if(!supabase)return;const {error}=await supabase.from('products').update({active:!p.active}).eq('id',p.id);if(error)setErr(error.message);else load()}
 async function adjust(p:Product,target:number){
  if(!supabase)return
  const s=stock[p.id]||{current:0,reserved:0}
  const delta=target-s.current
  if(!Number.isFinite(target)||delta===0){setErr(delta===0?'El stock ya está en esa cantidad.':'Ingresá una cantidad válida.');return}
  if(target<s.reserved){setErr('No podés dejar el stock físico por debajo de las unidades reservadas.');return}
  setBusy(p.id);setErr('')
  const {error}=await supabase.rpc('admin_adjust_stock',{p_product_id:p.id,p_delta:delta,p_note:notes[p.id]||'Actualización de stock desde catálogo'})
  if(error)setErr(error.message)
  else{setTargets(v=>({...v,[p.id]:''}));setNotes(v=>({...v,[p.id]:''}));await load()}
  setBusy('')
 }
 const fmt=(n:number)=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0}).format(n)
 if(!sessionReady||loading&&!signedIn)return <main className="orders-shell"><div className="empty">Cargando…</div></main>
 if(!signedIn)return <main className="orders-shell"><header className="orders-header"><Link href="/" className="back">←</Link><div><div className="brand">LA RÚSTICA</div><div className="tag">Acceso de administración</div></div></header><div className="orders-intro"><p className="eyebrow">INVENTARIO</p><h1>Ingresar</h1><p className="muted">Iniciá sesión con tu usuario autorizado para actualizar el stock.</p></div>{err&&<p className="catalog-error">{err}</p>}<form className="order-modal" onSubmit={login}><label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label><button className="save-order" disabled={loginBusy}>{loginBusy?'Ingresando…':'Ingresar'}</button></form></main>
 return <main className="orders-shell">
  <header className="orders-header"><Link href="/" className="back">←</Link><div><div className="brand">LA RÚSTICA</div><div className="tag">Catálogo</div></div><div style={{display:'flex',gap:8}}><button className="new-order" onClick={load}>↻</button><button className="new-order" onClick={logout}>Salir</button><button className="new-order" onClick={()=>setShow(true)}>＋ Producto</button></div></header>
  <div className="orders-intro"><p className="eyebrow">ADMINISTRACIÓN</p><h1>Catálogo y stock</h1><p className="muted">Actualizá el stock físico directamente. El disponible descuenta las reservas.</p></div>
  {err&&<p className="catalog-error">{err}</p>}
  {loading?<p className="muted">Cargando catálogo…</p>:items.length===0?<div className="empty">Todavía no hay productos cargados.</div>:<div className="catalog-list">{items.map(p=>{
   const s=stock[p.id]||{current:0,reserved:0};const available=s.current-s.reserved
   return <article className="catalog-card" key={p.id}>
    <div className="order-top"><div><small>{p.category} · {p.unit}</small><h2>{p.name}</h2></div><span className={`channel ${p.active?'':'business'}`}>{p.active?'Activo':'Pausado'}</span></div>
    <div className="catalog-prices">{(prices[p.id]||[]).map((x,i)=><div key={i}><span>{x.channel==='retail'?'Público':x.channel==='pdv'?'PDV':x.channel==='corporate'?'Octaviano':x.channel}</span><strong>{fmt(x.price)}</strong></div>)}</div>
    {p.stock_managed&&<section style={{marginTop:14,paddingTop:12,borderTop:'1px solid #e8e2d9'}}>
     <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8,textAlign:'center'}}>
      <div><small className="muted">Físico</small><strong style={{display:'block',fontSize:20}}>{s.current}</strong></div>
      <div><small className="muted">Reservado</small><strong style={{display:'block',fontSize:20}}>{s.reserved}</strong></div>
      <div><small className="muted">Disponible</small><strong style={{display:'block',fontSize:20}}>{available}</strong></div>
     </div>
     <div style={{display:'grid',gridTemplateColumns:'auto 1fr auto',gap:8,marginTop:12,alignItems:'center'}}>
      <button type="button" className="wa-button" disabled={busy===p.id||s.current<=s.reserved} onClick={()=>adjust(p,s.current-1)}>− 1</button>
      <input type="number" min={s.reserved} step="1" value={targets[p.id]??String(s.current)} onChange={e=>setTargets(v=>({...v,[p.id]:e.target.value}))} aria-label={'Nuevo stock físico de '+p.name}/>
      <button type="button" className="wa-button" disabled={busy===p.id} onClick={()=>adjust(p,s.current+1)}>+ 1</button>
     </div>
     <input style={{marginTop:8,width:'100%'}} value={notes[p.id]||''} onChange={e=>setNotes(v=>({...v,[p.id]:e.target.value}))} placeholder="Motivo (opcional)" aria-label={'Motivo del ajuste '+p.name}/>
     <button className="save-order" disabled={busy===p.id||Number(targets[p.id]??s.current)===s.current} onClick={()=>adjust(p,Number(targets[p.id]??s.current))}>{busy===p.id?'Guardando…':'Guardar stock físico'}</button>
    </section>}
    <button className="wa-button" onClick={()=>toggle(p)}>{p.active?'Pausar producto':'Activar producto'}</button>
   </article>
  })}</div>}
  <nav className="bottomnav"><Link href="/">⌂<span>Inicio</span></Link><Link href="/pedidos">▣<span>Pedidos</span></Link><a className="selected" href="/catalogo">▤<span>Catálogo</span></a><Link href="/clientes">♧<span>Clientes</span></Link></nav>
  {show&&<div className="modal-back" onClick={()=>setShow(false)}><section className="order-modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>Nuevo producto</h2><button onClick={()=>setShow(false)}>✕</button></div><label>Nombre<input value={name} onChange={e=>setName(e.target.value)} placeholder="Ej. Hogaza rústica"/></label><label>Categoría<select value={category} onChange={e=>setCategory(e.target.value)}>{['Panes','Panettone','Brioche','Focaccia','Pizzas','Especiales','Temporada','Otros'].map(c=><option key={c}>{c}</option>)}</select></label><label>Unidad<input value={unit} onChange={e=>setUnit(e.target.value)} placeholder="unidad, pack, kg…"/></label><label>Precio Público<input inputMode="decimal" value={retail} onChange={e=>setRetail(e.target.value)} placeholder="Opcional"/></label><label>Precio PDV<input inputMode="decimal" value={pdv} onChange={e=>setPdv(e.target.value)} placeholder="Opcional"/></label><button className="save-order" onClick={add}>Guardar producto</button></section></div>}
 </main>
}
