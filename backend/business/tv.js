const root=document.querySelector('.screen');
const byId=id=>document.getElementById(id);
const venue=byId('venue'),items=byId('items'),status=byId('status'),count=byId('pages');
const logo=byId('logo'),qr=byId('qr'),menuCode=byId('menu-code');
const fullscreen=byId('fullscreen');
const menuFonts={sans:'system-ui,sans-serif',serif:'Georgia,serif',condensed:'"Arial Narrow",system-ui,sans-serif'};
const endpoint=location.pathname.replace(/\/$/,'')+'/data';
const cacheKey='krapiva-tv-v1:'+location.pathname.replace(/\/$/,'');
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const maxCachedAge=86_400_000;
const narrow=matchMedia('(max-width:760px)');
const short=matchMedia('(max-height:650px)');
let current,offline=false,index=0,pageTimer,requesting=false,lastUpdate=0;

function node(tag,text,className) {
  const element=document.createElement(tag);
  if(text) element.textContent=text;
  if(className) element.className=className;
  return element;
}
function image(element,source) {
  if(!source) {
    element.removeAttribute('src');
    element.hidden=true;
    return;
  }
  element.hidden=false;
  if(element.getAttribute('src')!==source) element.setAttribute('src',source);
}
function stored() {
  try {
    const data=JSON.parse(localStorage.getItem(cacheKey));
    return data&&Date.now()-data.receivedAt<maxCachedAge?data:undefined;
  } catch { return undefined; }
}
function persist(data) {
  try {
    if(data) localStorage.setItem(cacheKey,JSON.stringify(data));
    else localStorage.removeItem(cacheKey);
  } catch {}
}
function renderItem(item,category) {
  const card=node('article',null,'position');
  if(item.available!=null) card.dataset.available=String(item.available);
  const title=node('div',null,'name');
  title.append(node('h2',item.name));
  if(item.photo) {
    const photo=node('img',null,'menu-photo');
    photo.alt='';
    photo.src=item.photo;
    card.append(photo);
  }
  if(item.price!=null&&item.currency) {
    const price=new Intl.NumberFormat('ru-RU',{style:'currency',currency:item.currency});
    title.append(node('p',price.format(item.price),'price'));
  }
  const description=[item.breweryName,item.styleName,item.abv==null?null:number.format(item.abv)+' % ABV',
    item.ibu==null?null:number.format(item.ibu)+' IBU',item.volumeMl==null?null:number.format(item.volumeMl)+' мл',
    item.servingFormat,item.publicAverageRating==null?null:'★ '+number.format(item.publicAverageRating)].filter(Boolean);
  card.append(node('p',category,'label'),title);
  if(description.length) card.append(node('p',description.join(' · '),'metadata'));
  if(item.available!=null) card.append(node('p',item.available?'В наличии':'Нет в наличии','status'));
  return card;
}
function render() {
  clearTimeout(pageTimer);
  if(!current) {
    items.replaceChildren();
    count.textContent='';
    venue.textContent='Меню заведения';
    image(logo,null);
    menuCode.hidden=true;
    return;
  }
  root.dataset.orientation=current.orientation;
  root.dataset.resolution=current.resolution;
  const documentStyle=document.documentElement;
  documentStyle.dataset.theme=current.theme;
  const design=current.appearance;
  if(design&&['primary','accent','background'].every(key=>/^#[a-f0-9]{6}$/i.test(design[key]))) {
    documentStyle.dataset.appearance='';
    documentStyle.dataset.density=design.density;
    documentStyle.dataset.category=design.category;
    documentStyle.dataset.texture=design.texture;
    for(const key of ['primary','accent','background']) documentStyle.style.setProperty('--menu-'+key,design[key]);
    documentStyle.style.setProperty('--menu-font',menuFonts[design.font]??menuFonts.sans);
  } else delete documentStyle.dataset.appearance;
  venue.textContent=current.name;
  document.title='KraPiva TV · '+current.name;
  image(logo,current.logo);
  image(qr,current.qr);
  menuCode.hidden=false;
  const rows=current.sections.flatMap(section=>section.items.map(item=>({item,category:section.name})));
  const size=current.orientation==='portrait'||narrow.matches?(short.matches?4:6):(short.matches?6:9);
  const pages=Math.max(1,Math.ceil(rows.length/size));
  index%=pages;
  items.replaceChildren(...rows.slice(index*size,(index+1)*size).map(row=>renderItem(row.item,row.category)));
  if(!rows.length) items.append(node('p','В меню пока нет позиций.'));
  const time=date.format(new Date(lastUpdate));
  status.textContent=offline?'Нет связи · последнее обновление '+time:'Обновлено '+time;
  count.textContent=pages>1?(index+1)+' / '+pages:'';
  if(pages>1) pageTimer=setTimeout(()=>{index++;render();},current.intervalSeconds*1000);
}
async function refresh() {
  if(requesting) return;
  requesting=true;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),9000);
  try {
    const response=await fetch(endpoint,{cache:'no-store',signal:controller.signal});
    if(response.status===404 || response.status===403) {
      current=undefined;
      persist(null);
      render();
      status.textContent='Показ меню выключен или меню больше недоступно.';
      return;
    }
    if(!response.ok) throw new Error();
    const settings=await response.json();
    const changed=!current || JSON.stringify(settings)!==JSON.stringify(current);
    current=settings;
    lastUpdate=Date.now();
    persist({receivedAt:lastUpdate,menu:current});
    if(changed) index=0;
    // Keep the slide clock running if a successful poll returns the same menu.
    if(changed || offline) {
      offline=false;
      render();
    } else status.textContent='Обновлено '+date.format(new Date(lastUpdate));
  } catch {
    if(current && Date.now()-lastUpdate>=maxCachedAge) {
      current=undefined;
      persist(null);
      render();
    }
    if(current) {
      offline=true;
      status.textContent='Нет связи · последнее обновление '+date.format(new Date(lastUpdate));
    } else status.textContent='Нет связи с меню. Проверяем подключение.';
  } finally {
    clearTimeout(timeout);
    requesting=false;
  }
}
logo.addEventListener('error',()=>{logo.hidden=true;});
if(document.fullscreenEnabled&&document.documentElement.requestFullscreen) {
  fullscreen.hidden=false;
  fullscreen.addEventListener('click',()=>document.documentElement.requestFullscreen().catch(()=>{}));
}
const cached=stored();
if(cached) {
  current=cached.menu;
  lastUpdate=cached.receivedAt;
  offline=true;
  render();
}
for(const size of [narrow,short]) size.addEventListener('change',()=>{index=0;render();});
addEventListener('offline',()=>{if(current){offline=true;render();}});
addEventListener('online',refresh);
refresh();
setInterval(refresh,45_000);
