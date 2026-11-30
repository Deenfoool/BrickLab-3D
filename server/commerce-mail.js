import {sendPostbox} from './mail.js'
import {commerceEventTemplate} from './mail-templates.js'

export function createCommerceMailer(env=process.env,transport=sendPostbox){
 const username=env.BRICKLAB_MAIL_USER,password=env.BRICKLAB_MAIL_KEY,from=env.BRICKLAB_MAIL_FROM
 if(!username||!password||!from)return null
 return async order=>transport({username,password,from,to:order.email,...commerceEventTemplate(order)})
}

// Independent of Telegram and official fiscal receipt delivery. Acceptance
// by Postbox is not proof of inbox delivery; a crash before ack can duplicate
// a notification, but never repeats a payment/refund/fiscal write.
export function startCommerceMail({store,mailer=createCommerceMailer(),logger=console,intervalMs=30000}){
 let active=null,stopped=false
 async function run(){
  for(const order of await store.claimCommerceCustomerMail()){
   if(stopped)break
   try{
    await mailer(order)
    if(!await store.ackCommerceCustomerMail(order.event_id))logger.warn('Commerce mail accepted but acknowledgement not recorded')
   }catch{logger.warn('Commerce customer mail delivery failed; will retry')}
  }
 }
 function tick(){
  if(stopped||active||!mailer)return
  active=run().catch(()=>logger.warn('Commerce customer mail queue unavailable')).finally(()=>{active=null})
  return active
 }
 const timer=mailer?setInterval(tick,intervalMs).unref():null
 return {tick,async stop(){stopped=true;clearInterval(timer);await active}}
}
