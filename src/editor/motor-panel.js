import { isPfSupply, compatibleSupply, controlPlusBodies, controlPlusHubs, hubSettings, motorSettings, motorSupply, supplyPortCount } from '../mechanics/motors.js?v=service-1'
import {batteryCells,batterySwitches,batteryVoltage,serviceDesign} from '../mechanics/battery-service.js?v=service-1'

export function mountMotorPanel(root, { language, read, change, signal }) {
  const ru = language === 'ru'
  root.innerHTML = `
    <div data-hub hidden>
      <label><input data-on type="checkbox"> ${ru ? 'Питание хаба' : 'Hub power'}</label>
      <label data-charge>${ru ? 'Заряд батарей, %' : 'Battery charge, %'} <input data-battery type="number" min="0" max="100" value="100"></label>
      <div data-service-supply hidden><p data-cell-status></p><label>A <select data-switch-a><option value="-1">−</option><option value="0">0</option><option value="1">+</option></select></label><label>B <select data-switch-b><option value="-1">−</option><option value="0">0</option><option value="1">+</option></select></label></div>
    </div>
    <div data-motor hidden>
      <label>${ru ? 'Кабель к хабу' : 'Cable to hub'} <select data-hub-id></select></label>
      <label>${ru ? 'Порт' : 'Port'} <select data-port><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>
      <label>${ru ? 'Мощность и реверс, %' : 'Power and reverse, %'} <input data-power type="range" min="-100" max="100" step="1" value="0"><output data-power-value></output></label>
      <label>${ru ? 'При нулевой мощности' : 'At zero power'} <select data-stop>
        <option value="coast">${ru ? 'Свободный ход' : 'Coast'}</option>
        <option value="brake">${ru ? 'Тормоз' : 'Brake'}</option>
        <option value="hold">${ru ? 'Удержание угла' : 'Hold position'}</option>
      </select></label>
      <button type="button" data-stop-now>${ru ? 'Остановить мотор' : 'Stop motor'}</button>
      <p data-status role="status"></p>
      <small>${ru ? 'Расчётная модель 9 В. Нагрузка и торможение работают в «Физике сборки». Кабель назначается выбором хаба и порта.' : 'Approximate 9 V model. Load and braking operate in Assembly Physics. Assign a cable by selecting its hub and port.'}</small>
    </div>`
  const el = name => root.querySelector(`[data-${name}]`)
  let selected
  const update = patch => {
    const part = read().find(part => part.id === selected)
    if (part) change(part.id, { ...part.electric, ...patch })
  }
  for (const [name, key] of [['battery', 'battery'], ['port', 'port'], ['power', 'power']]) {
    el(name).addEventListener('change', event => update({ [key]: Number(event.target.value) }), { signal })
  }
  el('power').addEventListener('input', event => { el('power-value').textContent = event.target.value + '%' }, { signal })
  for(const [name,index] of [['switch-a',0],['switch-b',1]])el(name).addEventListener('change',event=>{const part=read().find(p=>p.id===selected);if(part?.design!==serviceDesign)return;const switches=batterySwitches(part);switches[index]=Number(event.target.value);update({switches})},{signal})
  el('on').addEventListener('change', event => update({ on: event.target.checked }), { signal })
  el('hub-id').addEventListener('change', event => {const hub=read().find(p=>p.id===event.target.value);update({hubId:event.target.value,port:0,...(hub?.design===serviceDesign?{power:100}:{})})}, { signal })
  el('stop').addEventListener('change', event => update({ stop: event.target.value }), { signal })
  el('stop-now').addEventListener('click', () => update({ power: 0 }), { signal })
  return {
    render(part, parts) {
      selected = part?.id
      const motor = controlPlusBodies.has(part?.design)
      const hub = controlPlusHubs.has(part?.design)
      root.hidden = !motor && !hub
      el('hub').hidden = !hub
      el('motor').hidden = !motor
      if (hub) {
        const settings = hubSettings(part)
        el('on').checked = settings.on
        el('battery').value = settings.battery
        const service=part.design===serviceDesign
        el('charge').hidden=service;el('service-supply').hidden=!service
        if(service){el('cell-status').textContent='AA '+batteryCells(part).filter(Boolean).length+'/6 · '+batteryVoltage(part).toFixed(1)+' V';const switches=batterySwitches(part);el('switch-a').value=switches[0];el('switch-b').value=switches[1]}
      }
      if (!motor) return
      const settings = motorSettings(part)
      const supply = motorSupply(part, parts)
      const supplyDesign=parts.find(hub=>hub.id===settings.hubId)?.design
      const portCount=supplyPortCount(supplyDesign)
      el('port').disabled=portCount===1
      for(const option of el('port').options)option.disabled=Number(option.value)>=portCount
      const options = [new Option(ru ? 'Не подключён' : 'Disconnected', ''),
        ...parts.filter(hub => compatibleSupply(part.design, hub.design)).map((hub, index) =>
          new Option(`${isPfSupply(hub.design) ? 'PF' : 'Control+'} ${hub.design} · ${index + 1}${part.design === '10089c01' && !isPfSupply(hub.design) ? (ru ? ' (переходник PF)' : ' (PF adapter)') : ''}`, hub.id))]
      el('hub-id').replaceChildren(...options)
      el('hub-id').value = settings.hubId
      el('port').value = settings.port
      el('power').min=supplyDesign===serviceDesign?'0':'-100'
      el('power').value = supplyDesign===serviceDesign?Math.abs(settings.power):settings.power
      el('power-value').textContent = (supplyDesign===serviceDesign?supply.power:settings.power) + '%'
      el('stop').value = settings.stop
      const reasons = ru ? { port: 'Порт занят несколькими моторами.', cable: 'Подключи кабель к хабу.', off: 'Хаб выключен.', battery: 'Батареи разряжены.' }
        : { port: 'Multiple motors occupy this port.', cable: 'Connect the cable to a hub.', off: 'Hub is off.', battery: 'Battery is empty.' }
      el('status').textContent = supply.reason ? reasons[supply.reason]
        : `${ru ? 'Подключён' : 'Connected'} · ${'ABCD'[settings.port]} · ${Math.round(supply.speed * 30 / Math.PI)} ${ru ? 'об/мин без нагрузки' : 'rpm unloaded'}`
    },
  }
}
