'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { say } from '@/lib/guide-context';
import { lines } from './voice';
import { GuideToggle, Listen, Mascot, useGuideHidden } from './GuidePanel';

/** Keep the image behind room labels. No pointer capture or scroll handling.
 * Two critically damped axes; continue with the current velocity on direction changes. */
function attach(stage: HTMLElement, sprite: HTMLElement) {
  let x=0, y=0, vx=0, vy=0, w=0, h=0, r=0, tx=0, ty=0;
  let last=0, raf=0, side=-1;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo,v));
  const place = () => {
    const bank = Math.tanh(vx / 410) * 0.073;
    sprite.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${bank}rad)`;
  };
  function park(){
    if(raf) cancelAnimationFrame(raf);
    raf=last=vx=vy=0;
    w=stage.clientWidth; h=stage.clientHeight; r=sprite.offsetWidth;
    x=tx=Math.max(r*.6,w*.14); y=ty=h*.34; place();
  }
  function frame(ms: number) {
    raf=0;
    if(document.hidden || !r || stage.closest('.hs-full')) { last=0;return; }
    const dt=last?clamp((ms-last)/1000,0,.064):1/60;
    const omega=10.8, decay=Math.exp(-omega*dt);
    const dx=x-tx, dy=y-ty, ux=vx+omega*dx, uy=vy+omega*dy;
    x=tx+(dx+ux*dt)*decay; y=ty+(dy+uy*dt)*decay;
    vx=(vx-omega*ux*dt)*decay; vy=(vy-omega*uy*dt)*decay;
    last=ms;
    if(Math.hypot(dx,dy)>.28 || Math.hypot(vx,vy)>3) raf=requestAnimationFrame(frame);
    else {x=tx;y=ty;vx=vy=last=0;}
    place();
  }
  function move(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || e.buttons || !r || document.hidden || stage.closest('.hs-full')) return;
    const bounds=stage.getBoundingClientRect();
    const a=e.clientX-bounds.left, b=e.clientY-bounds.top;
    if (a < r*1.08) side=1;
    else if (a > r*1.85) side=-1;
    tx=clamp(a+side*r*.83,r*.53,w-r*.53);
    ty=clamp(b-r*.44,r*.48,h-r*.48);
    if(!raf) raf=requestAnimationFrame(frame);
  }
  const ro=typeof ResizeObserver === 'undefined'?null:new ResizeObserver(park);
  ro?.observe(stage); ro?.observe(sprite); park();
  stage.addEventListener('pointermove',move,{passive:true});
  document.addEventListener('visibilitychange',park);
  if (!ro) window.addEventListener('resize',park);
  return () => {
    if(raf)cancelAnimationFrame(raf);
    ro?.disconnect(); stage.removeEventListener('pointermove',move);
    window.removeEventListener('resize',park);
    document.removeEventListener('visibilitychange',park);
  };
}

type Menu = 'closed' | 'help' | 'rooms' | 'issues' | 'requests';
export function RoomCompanion({ lang, stage, rooms, place, select }: {
  lang: string; stage: HTMLElement | null; rooms: { id: string; n: string }[]; place: string;
  select: (h: string) => (e: React.MouseEvent) => void;
}) {
  const [menu, setMenu] = useState<Menu>('closed');
  const opener = useRef<HTMLButtonElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const loc = place ? '&loc=' + encodeURIComponent(place) : '';
  const t = (en: string, es: string, ru: string) => say(lang, en, es, ru);
  function show(to: Menu) {
    setMenu(to);
    if (to === 'closed') opener.current?.focus({preventScroll:true});
  }
  useEffect(() => {
    if (menu !== 'closed') options.current?.focus({preventScroll:true});
  },[menu]);
  const hidden=useGuideHidden();
  const ref=useRef<HTMLDivElement>(null);
  const [label,setLabel]=useState('');
  const [fly,setFly]=useState(false);
  useEffect(()=>{
    const media=window.matchMedia?.('(min-width:901px) and (any-hover:hover) and (any-pointer:fine) and (prefers-reduced-motion:no-preference)');
    const sync=()=>setFly(!!media?.matches);
    sync(); media?.addEventListener?.('change',sync);
    return ()=>media?.removeEventListener?.('change',sync);
  },[]);
  useEffect(()=>{
    if(hidden || !stage) return;
    const remove=ref.current && fly ? attach(stage,ref.current) : null;
    let timer=0;
    function target(e:Event) {
      const name=String((e as CustomEvent<string>).detail||'');
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>setLabel(name),name?280:100);
    }
    stage.addEventListener('nf-room-target',target);
    return ()=>{window.clearTimeout(timer);stage.removeEventListener('nf-room-target',target);remove?.();};
  },[stage,fly,hidden]);
  const tips = {
    closed: [lines.hello, 'Hola, ¿en qué puedo ayudarte?', 'Привет! Чем могу помочь?'],
    help: [lines.hello, 'Hola, ¿en qué puedo ayudarte?', 'Привет! Чем могу помочь?'],
    rooms: [lines.room, 'Elige la habitación y toca el objeto que necesita atención.', 'Выберите комнату и нажмите на предмет, который нужно починить.'],
    issues: ['Which problem sounds closest? You can also describe it in your own words.', '¿Qué pasa en casa? También puedes describirlo con tus palabras.', 'Что случилось дома? Можно описать проблему своими словами.'],
    requests: ['Here are your requests and messages. Choose one to pick up where you left off.', 'Puedes volver a tus solicitudes o mensajes.', 'Можно вернуться к заявке или открыть переписку.'],
  } as const;
  const [en, es, ru] = tips[menu];
  const prompt = t(en, es, ru);
  const tip = menu === 'closed' && label ? t(`${label} · Tap to see issues`, `${label} · Ver problemas`, `${label} · Выбрать проблему`) : prompt;
  const go = (id: string) => (e: React.MouseEvent) => {
    select(id)(e);
    if (e.defaultPrevented) {
      setMenu('closed');
      if (!id.includes('.')) {
        stage?.focus({preventScroll:true});
        stage?.scrollIntoView?.({block:'nearest'});
      }
    }
  };
  const ask = '/ask' + (place ? '?loc=' + encodeURIComponent(place) : '');
  if(hidden) return <div className="nf-guide-off"><GuideToggle lang={lang}/></div>;
  return <div className="nf-navigation" onKeyDown={e=>{ if(e.key==='Escape' && menu!=='closed'){e.preventDefault();show('closed');} }}>
    <div className="nf-room-strip">
      {stage && fly ? createPortal(<div ref={ref} className="nf-glider" aria-hidden="true"><Mascot pose="wave"/></div>,stage) : <Mascot pose="wave"/>}
      <button className="nf-guide-open" type="button" ref={opener} aria-expanded={menu !== 'closed'} aria-controls="nf-nav-guide"
        onClick={()=>show(menu==='closed'?'help':'closed')}>
        <span>{tip}</span><span aria-hidden="true">{menu==='closed'?'⌄':'⌃'}</span>
      </button>
      <div className="nf-guide-tools">
        <Listen onEnable={menu==='closed'?()=>show('help'):undefined} lang={lang} text={tip} english={tips[menu][0]} step={menu==='closed'?'':tips[menu][0]}/>
        <GuideToggle lang={lang}/>
      </div>
    </div>
    <div id="nf-nav-guide" hidden={menu==='closed'} ref={options} role="group" aria-label={prompt} tabIndex={-1}>
      {menu==='help' && <>
        <button type="button" onClick={()=>show('rooms')}>{t('Show it in a room','Ver habitaciones','Показать в комнате')}</button>
        <button type="button" onClick={()=>show('issues')}>{t('Find the problem','Elegir el problema','Выбрать проблему')}</button>
        <a href={'/search?trade=all&new=1'+loc}>{t('Find a pro','Buscar profesionales','Найти мастера')}</a>
        <button type="button" onClick={()=>show('requests')}>{t('My requests & messages','Solicitudes y mensajes','Заявки и сообщения')}</button>
      </>}
      {menu==='rooms' && rooms.map(r=><a key={r.id} href={'/?h='+r.id+loc+'#house'} onClick={go(r.id)}>{r.n}</a>)}
      {menu==='issues' && <>
        <a href={'/?h=kitchen.sink.under'+loc+'#house'} onClick={go('kitchen.sink.under')}>{t('Water under the sink','Agua bajo el fregadero','Вода под мойкой')}</a>
        <a href={'/?h=bathroom.drain.pool'+loc+'#house'} onClick={go('bathroom.drain.pool')}>{t('Shower drains slowly','La ducha desagua lento','Засор в душе')}</a>
        <a href={'/?h=garage.heater.little'+loc+'#house'} onClick={go('garage.heater.little')}>{t('Hot water runs out','Se acaba el agua caliente','Горячая вода заканчивается')}</a>
        <a href="/services">{t('All services','Todos los servicios','Все услуги')}</a>
      </>}
      {menu==='requests' && <><a href="/orders">{t('My requests','Mis solicitudes','Мои заявки')}</a>
        <a href="/messages">{t('Messages','Mensajes','Сообщения')}</a></>}
      {menu !== 'requests' && <a href={ask}>{t('Describe it myself','Describir el problema','Своими словами')}</a>}
      <button type="button" onClick={()=>show(menu==='help'?'closed':'help')}>{menu==='help'?t('Close','Cerrar','Закрыть'):t('Back','Atrás','Назад')}</button>
    </div>
  </div>;
}
