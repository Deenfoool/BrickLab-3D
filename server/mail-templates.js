// Inline styles and table layout for email clients; no scripts, tracking pixels or remote fonts.
export const escapeMail=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const site='https://bricklab-3d.ru/'
const palettes={
 dark:{outer:'#eef1f5',bg:'#101319',panel:'#202630',ink:'#f6f7fa',muted:'#b7c1ce',accent:'#f2bf6a',button:'#f2bf6a',buttonInk:'#171717'},
 light:{outer:'#eff2f6',bg:'#ffffff',panel:'#f1f4f8',ink:'#182332',muted:'#536174',accent:'#264567',button:'#19212d',buttonInk:'#ffffff'},
 gold:{outer:'#eef1f5',bg:'#171717',panel:'#30291f',ink:'#fff5df',muted:'#ddc9a5',accent:'#f4cc7c',button:'#f4cc7c',buttonInk:'#18120a'}
}
export function renderMail({theme='dark',heading,description,eyebrow='BRICKLAB STORE',rows=[],amount,amountLabel='Сумма',action,notice,code}){
 const p=palettes[theme]||palettes.dark,e=escapeMail
 const row=(label,value)=>'<tr><td style="padding:8px 0;color:'+p.muted+';font-size:13px">'+e(label)+'</td><td align="right" style="padding:8px 0;color:'+p.ink+';font-size:14px;font-weight:bold;overflow-wrap:anywhere">'+e(value)+'</td></tr>'
 const detail=rows.length||amount!=null?'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:'+p.panel+';border-radius:12px"><tr><td style="padding:18px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0">'+rows.map(([k,v])=>row(k,v)).join('')+(amount!=null?'<tr><td style="padding-top:16px;color:'+p.muted+';font-size:14px">'+e(amountLabel)+'</td><td align="right" style="padding-top:16px;color:'+p.accent+';font-size:25px;font-weight:bold">'+e(amount)+'</td></tr>':'')+'</table></td></tr></table>':''
 const allowedAction=action&&(action.url===site||action.url===site+'#store'||/^https:\/\/lknpd\.nalog\.ru\/api\/v1\/receipt\/[0-9]{12}\/[A-Za-z0-9_-]{1,80}\/print$/.test(action.url))
 if(action&&!allowedAction)throw Error('invalid_mail_action')
 const cta=allowedAction?'<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding-top:24px"><a href="'+e(action.url)+'" style="display:block;padding:15px 20px;background:'+p.button+';color:'+p.buttonInk+';font-weight:bold;font-size:15px;text-decoration:none;border-radius:8px">'+e(action.label)+'</a></td></tr></table>':''
 return '<!doctype html><html lang="ru"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:0;background:'+p.outer+';font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:'+p.outer+'"><tr><td align="center" style="padding:24px 12px"><!--[if mso]><table role="presentation" width="560"><tr><td><![endif]--><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:'+p.bg+';color:'+p.ink+';border-radius:16px"><tr><td style="padding:24px;background:#19212d;color:#fff;font-size:22px;font-weight:bold;border-radius:16px 16px 0 0"><span style="color:#f2bf6a">&#9638;</span> BrickLab 3D</td></tr><tr><td style="padding:28px 24px"><p style="font-size:11px;font-weight:bold;letter-spacing:2px;color:'+p.accent+';margin:0 0 12px">'+e(eyebrow)+'</p><h1 style="font-size:27px;line-height:1.2;margin:0 0 14px;color:'+p.ink+'">'+e(heading)+'</h1><p style="font-size:15px;line-height:1.6;margin:0 0 22px;color:'+p.muted+'">'+e(description)+'</p>'+(code!=null?'<p style="background:'+p.panel+';color:'+p.ink+';font-size:30px;font-weight:bold;letter-spacing:4px;text-align:center;padding:20px;border-radius:10px">'+e(code)+'</p>':'')+detail+cta+(notice?'<p style="font-size:13px;line-height:1.6;margin:20px 0 0;color:'+p.muted+'">'+e(notice)+'</p>':'')+'</td></tr><tr><td style="padding:20px 24px;color:'+p.muted+';font-size:12px;border-top:1px solid '+p.panel+'">BrickLab 3D · <a style="color:'+p.accent+'" href="'+site+'">bricklab-3d.ru</a></td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>'
}
const number=o=>'BL-'+String(o.order_number).padStart(6,'0')
const money=o=>(Number(o.amount_kopecks)/100).toFixed(2)+' ₽'
const date=value=>value?new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'} )+' МСК':''
export function receiptTemplate(o){
 const num=number(o),sum=money(o)
 const text=['Спасибо за покупку в BrickLab 3D!','Заказ: '+num,'Товар: '+o.title,'Сумма: '+sum,'Чек ФНС: '+o.receipt_url,'Чек сформирован в «Мой налог». Если у вас есть вопросы, обратитесь в поддержку через сайт.'].join('\n')
 return {subject:'BrickLab 3D — чек НПД '+num,text,html:renderMail({theme:'light',eyebrow:'ФИНАНСОВЫЕ ДОКУМЕНТЫ',heading:'Твой чек готов',description:'Электронный чек сформирован и зарегистрирован в ФНС.',rows:[['Заказ',num],['Товар',o.title]],amount:sum,amountLabel:'Оплачено',action:{url:o.receipt_url,label:'Открыть официальный чек НПД'},notice:'Сохрани это письмо. По вопросам заказа обратись в поддержку через сайт.'})}
}
export function commerceEventTemplate(o){
 const num=number(o),sum=money(o),when=date(o.occurred_at)
 const rows=[['Заказ',num],['Товар',o.title],...(when?[['Дата события',when]]:[])]
 let subject,heading,description,notice,theme='dark',amountLabel='Оплачено',eyebrow='BRICKLAB STORE'
 if(o.event==='succeeded'){
  const plus=/^plus-(1|3|12)$/.test(o.sku),founder=o.sku==='founders-club'
  theme=plus||founder?'gold':'dark'
  eyebrow=plus?'BRICKLAB PLUS':founder?'FOUNDER’S CLUB':'BRICKLAB STORE'
  heading=plus?'Спасибо за покупку Plus!':founder?'Спасибо за поддержку Founder’s Club!':'Спасибо за покупку!'
  description='Оплата заказа подтверждена. Актуальный статус товара и доступов можно проверить в личном кабинете.'
  notice='Официальный чек НПД будет отправлен отдельным письмом после регистрации в ФНС.'
  subject='Покупка подтверждена'
 }else if(o.event==='refunded'){
  heading='Возврат оформлен';subject='Возврат подтверждён';amountLabel='Общая сумма возврата'
  description='ЮKassa подтвердила полный возврат по заказу. Зачисление на карту зависит от банка; подтверждение возврата не означает, что деньги уже поступили.'
  notice='Проверь историю покупок. Если чек был сформирован, о его подтверждённом аннулировании сообщим отдельно.'
 }else if(o.event==='receipt_canceled'){
  theme='light';eyebrow='ФИНАНСОВЫЕ ДОКУМЕНТЫ';heading='Чек НПД аннулирован';subject='Чек НПД аннулирован';amountLabel='Сумма заказа'
  description='Аннулирование чека НПД подтверждено в связи с возвратом средств. Это уведомление не заменяет официальный документ ФНС.'
  notice='Фактическое зачисление возврата зависит от банка.'
 }else throw Error('invalid_commerce_mail_event')
 const action={url:site+'#store',label:'Открыть BrickLab Store'}
 const text=[heading,description,...rows.map(([k,v])=>k+': '+v),amountLabel+': '+sum,notice,action.url].join('\n')
 return {subject:'BrickLab 3D — '+subject+' '+num,text,html:renderMail({theme,eyebrow,heading,description,rows,amount:sum,amountLabel,action,notice})}
}
