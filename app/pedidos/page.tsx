'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { supabase } from '../../lib/supabase'

type Order = {
  id: string
  rawId: string
  name: string
  channel: 'PDV' | 'Particular'
  items: string
  amount: number
  rawStatus: string
  status: 'Recibido' | 'Confirmado' | 'En producción' | 'Listo' | 'En camino' | 'Entregado' | 'Cancelado'
  date: string
  phone?: string
  delivery?: string
  deliveryMethod?: string
  deliveryFee: number
}

const fmt = (n: number) => new Intl.NumberFormat('es-AR', {style:'currency',currency:'ARS',maximumFractionDigits:0}).format(n)
const statusMap: Record<string, Order['status']> = {
  received:'Recibido', awaiting_payment:'Recibido', confirmed:'Confirmado',
  in_production:'En producción', ready:'Listo', out_for_delivery:'En camino',
  delivered:'Entregado', cancelled:'Cancelado'
}

export default function Orders() {
  const [orders,setOrders]=useState<Order[]>([])
  const [filter,setFilter]=useState('Todos')
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState('')
  const [fees,setFees]=useState<Record<string,string>>({})

  async function loadOrders() {
    if(!supabase){setError('No se encontró la conexión con Supabase.');setLoading(false);return}
    setLoading(true);setError('')
    const {data,error:fetchError}=await supabase.from('orders').select(`
      id,order_number,status,total,subtotal,discount,delivery_fee,delivery_method,created_at,channel,delivery_notes,
      customers(display_name,phone,whatsapp),
      order_items(product_name_snapshot,quantity)
    `).order('created_at',{ascending:false})
    if(fetchError){setError('Error al cargar pedidos: '+fetchError.message);setLoading(false);return}
    const mapped:Order[]=(data||[]).map((o:any)=>{
      const customer=Array.isArray(o.customers)?o.customers[0]:o.customers
      const items=(o.order_items||[]).map((i:any)=>`${i.quantity} ${i.product_name_snapshot}`).join(', ')
      return {
        rawId:o.id,id:`LR-${o.order_number}`,name:customer?.display_name||'Cliente',
        channel:o.channel==='retail'||o.channel==='Particular'?'Particular':'PDV',
        items:items||'Pedido sin detalle',amount:Number(o.total||0),
        rawStatus:o.status,status:statusMap[o.status]||'Recibido',
        date:new Date(o.created_at).toLocaleString('es-AR'),
        phone:customer?.whatsapp||customer?.phone||'',delivery:o.delivery_notes||'',deliveryMethod:o.delivery_method,deliveryFee:Number(o.delivery_fee||0)
      }
    })
    setOrders(mapped);setLoading(false)
  }
  useEffect(()=>{loadOrders()},[])
  const visible=useMemo(()=>orders.filter(o=>filter==='Todos'||o.status===filter),[orders,filter])

  async function changeStatus(o:Order,action:'confirm'|'cancel'){
    if(!supabase)return
    const question=action==='confirm'?'¿Confirmar el pedido y descontar el stock reservado?':'¿Cancelar el pedido y liberar el stock reservado?'
    if(!window.confirm(question))return
    setBusy(o.rawId);setError('')
    const {error}=await supabase.rpc(action==='confirm'?'admin_confirm_order':'admin_cancel_order',{p_order_id:o.rawId})
    if(error)setError(error.message)
    else await loadOrders()
    setBusy('')
  }

  async function advanceStatus(o:Order){
    if(!supabase)return
    const next:Record<string,{status:string,label:string}>={
      confirmed:{status:'in_production',label:'Pasar a producción'},
      in_production:{status:'ready',label:'Marcar como listo'},
      ready:{status:o.deliveryMethod==='delivery'?'out_for_delivery':'delivered',label:o.deliveryMethod==='delivery'?'Marcar como enviado':'Marcar como entregado'},
      out_for_delivery:{status:'delivered',label:'Marcar como entregado'}
    }
    const step=next[o.rawStatus]
    if(!step)return
    const question=step.status==='delivered'?'¿Confirmás que el pedido fue entregado al cliente?':`¿Cambiar el pedido a "${statusMap[step.status]}"?`
    if(!window.confirm(question))return
    setBusy(o.rawId);setError('')
    const {error}=await supabase.rpc('admin_update_order_status',{p_order_id:o.rawId,p_new_status:step.status})
    if(error)setError(error.message)
    else await loadOrders()
    setBusy('')
  }

  async function saveDeliveryFee(o:Order){
    if(!supabase)return
    const fee=Number(fees[o.rawId]??o.deliveryFee)
    if(!Number.isFinite(fee)||fee<0){setError('Ingresá un costo de envío válido.');return}
    setBusy(o.rawId);setError('')
    const {error}=await supabase.rpc('admin_set_delivery_fee',{p_order_id:o.rawId,p_delivery_fee:fee})
    if(error)setError(error.message)
    else{setFees(v=>({...v,[o.rawId]:''}));await loadOrders()}
    setBusy('')
  }
  function whatsapp(o:Order){
    let phone=(o.phone||'').replace(/\D/g,'')
    if(phone.length===10) phone='549'+phone
    else if(phone.startsWith('0')) phone='54'+phone.slice(1)
    const isDelivery=o.deliveryMethod==='delivery'
    const hasFee=o.deliveryFee>0
    const message=isDelivery&&!hasFee
      ? `Hola ${o.name}!\n\nRecibimos tu pedido ${o.id} de La Rústica:\n${o.items}.\n\nEstamos cotizando el envío por Uber Moto. En breve te enviaremos otro mensaje con el costo del envío y el total final.\n\nPor favor, aguardá esa confirmación antes de realizar la transferencia.\n\n¡Gracias por elegir La Rústica!`
      : `Hola ${o.name}!\n\nTu pedido ${o.id} de La Rústica está confirmado:\n${o.items}.\n\n${isDelivery?'Envío Uber Moto: '+fmt(o.deliveryFee):'Entrega: Retiro'}\n*TOTAL A PAGAR: ${fmt(o.amount)}*\n\nPodés realizar la transferencia al alias:\n*larustica.masamadre*\n\nUna vez realizada, no olvides enviarnos el comprobante por este WhatsApp para registrar el pago.\n\n¡Muchas gracias!`
    const text=encodeURIComponent(message)
    window.open(phone?`https://wa.me/${phone}?text=${text}`:`https://wa.me/?text=${text}`,'_blank')
  }

  return <main className="orders-shell">
    <header className="orders-header"><Link href="/" className="back">←</Link><div><div className="brand">LA RÚSTICA</div><div className="tag">Pedidos</div></div><button className="new-order" onClick={loadOrders}>↻ Actualizar</button></header>
    <div className="orders-intro"><p className="eyebrow">GESTIÓN COMERCIAL</p><h1>Pedidos</h1><p className="muted">Confirmá para descontar stock o cancelá para liberar la reserva.</p></div>
    <div className="order-filters">{['Todos','Recibido','Confirmado','En producción','Listo','Entregado','Cancelado'].map(x=><button key={x} onClick={()=>setFilter(x)} className={filter===x?'active':''}>{x}</button>)}</div>
    {loading&&<div className="empty">Cargando pedidos…</div>}
    {error&&<div className="empty">{error}</div>}
    {!loading&&!error&&orders.length===0&&<div className="empty">Todavía no hay pedidos registrados.</div>}
    <div className="order-list">{visible.map(o=><article className="order-card" key={o.rawId}>
      <div className="order-top"><div><small>{o.id} · {o.date}</small><h2>{o.name}</h2></div><span className={`channel ${o.channel==='PDV'?'business':''}`}>{o.channel}</span></div>
      <p className="order-items">{o.items}</p>
      {o.delivery&&<p className="muted">{o.delivery}</p>}
      {o.deliveryMethod==='delivery'&&<div style={{marginTop:10,padding:10,border:'1px solid #e8e2d9',borderRadius:10}}><small className="muted">Envío Uber Moto</small><div style={{display:'grid',gridTemplateColumns:'1fr auto',gap:8,marginTop:6}}><input type="number" min="0" step="1" placeholder="Costo real de Uber Moto" value={fees[o.rawId]??(o.deliveryFee?String(o.deliveryFee):'')} onChange={e=>setFees(v=>({...v,[o.rawId]:e.target.value}))}/><button className="save-order" disabled={busy===o.rawId} onClick={()=>saveDeliveryFee(o)}>Actualizar envío</button></div><small className="muted">{o.deliveryFee>0?'Costo cargado: '+fmt(o.deliveryFee):'Pendiente de cotización'} · El total se actualiza automáticamente</small></div>}
      <div className="order-bottom"><strong>{fmt(o.amount)}</strong><span className={`status ${o.status.replace(' ','-').toLowerCase()}`}>{o.status}</span></div>
      {(['confirmed','in_production','ready','out_for_delivery'].includes(o.rawStatus))&&<button className="save-order" style={{width:'100%',marginTop:10}} disabled={busy===o.rawId} onClick={()=>advanceStatus(o)}>{busy===o.rawId?'Actualizando…':({'confirmed':'Pasar a producción','in_production':'Marcar como listo','ready':o.deliveryMethod==='delivery'?'Marcar como enviado':'Marcar como entregado','out_for_delivery':'Marcar como entregado'} as Record<string,string>)[o.rawStatus]}</button>}
      {(o.rawStatus==='received'||o.rawStatus==='awaiting_payment')&&<div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginTop:10}}>
        <button className="save-order" disabled={busy===o.rawId} onClick={()=>changeStatus(o,'confirm')}>{busy===o.rawId?'Procesando…':'Confirmar pedido'}</button>
        <button className="wa-button" disabled={busy===o.rawId} onClick={()=>changeStatus(o,'cancel')}>Cancelar / liberar</button>
      </div>}
      <button className="wa-button" onClick={()=>whatsapp(o)}>Enviar confirmación al cliente ↗</button>
    </article>)}</div>
    {!loading&&visible.length===0&&orders.length>0&&<div className="empty">No hay pedidos en este estado.</div>}
    <nav className="bottomnav"><Link href="/">⌂<span>Inicio</span></Link><a className="selected" href="/pedidos">▣<span>Pedidos</span></a><Link href="/catalogo">▤<span>Catálogo</span></Link><Link href="/clientes">♧<span>Clientes</span></Link></nav>
  </main>
}
