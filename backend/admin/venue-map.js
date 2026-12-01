import {circleMarker,control,map as leafletMap,tileLayer} from './leaflet.js';

let stylesheet;
function loadStylesheet() {
  if (!stylesheet) {
    stylesheet = new Promise((resolve,reject)=>{
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/admin/leaflet.css';
      link.onload = resolve;
      link.onerror = ()=>{
        link.remove();
        stylesheet = undefined;
        reject(new Error('Map stylesheet unavailable'));
      };
      document.head.append(link);
    });
  }
  return stylesheet;
}

const mercatorLimit = 85.05112878;
const rounded = value => String(Number(value.toFixed(7)));

export async function mountVenueMap(ui,container,status,config,inputs) {
  await loadStylesheet();
  if (!container.isConnected || !ui.actionDialog.open) return;
  const {latitude,longitude,coordinatesSource} = inputs;
  const initial = [latitude.valueAsNumber,longitude.valueAsNumber];
  const hasLocation = Math.abs(initial[0]) <= mercatorLimit && Math.abs(initial[1]) <= 180;
  const surface = ui.element('div',{className:'venue-map',attrs:{role:'region','aria-label':'Карта выбора координат'}});
  const attribution = ui.element('a',{text:config.attribution,attrs:{href:config.attributionUrl,target:'_blank',rel:'noopener noreferrer'}});
  const map = leafletMap(surface,{attributionControl:false,zoomControl:false,scrollWheelZoom:false,worldCopyJump:true});
  control.zoom({zoomInTitle:'Приблизить',zoomOutTitle:'Отдалить'}).addTo(map);
  let marker;
  function choose(point) {
    const selected = map.wrapLatLng(point);
    latitude.value = rounded(Math.max(-mercatorLimit,Math.min(mercatorLimit,selected.lat)));
    longitude.value = rounded(selected.lng);
    coordinatesSource.value = 'Карта: '+config.attribution;
    status.textContent = `Выбрано: ${latitude.value}, ${longitude.value}. Сохраните карточку заведения.`;
    marker ??= circleMarker(selected,{radius:7,color:'#24572c',weight:3,fillColor:'#ffffff',fillOpacity:1,interactive:false}).addTo(map);
    marker.setLatLng(selected);
  }
  const center = ui.button('Выбрать центр карты',()=>choose(map.getCenter()));
  center.disabled = true;
  container.append(surface,ui.layout('toolbar',center,attribution));
  map.invalidateSize();
  map.setView(hasLocation ? initial : [30,0],hasLocation ? 13 : 2);
  ui.actionDialog.addEventListener('close',()=>map.remove(),{once:true});

  let hasTile = false;
  const tiles = tileLayer(config.tileUrl,{maxZoom:19,referrerPolicy:'strict-origin'});
  tiles.on('loading',()=>{
    hasTile = false;
    center.disabled = true;
    status.textContent = 'Загружаем карту…';
  });
  tiles.on('tileload',()=>{
    if (hasTile) return;
    hasTile = true;
    center.disabled = false;
    status.textContent = 'Выберите точку на карте или нажмите «Выбрать центр карты».';
  });
  tiles.on('load',()=>{
    if (!hasTile) status.textContent = 'Карта недоступна. Введите координаты вручную.';
  });
  map.on('click',event=>{if (hasTile) choose(event.latlng);});
  tiles.addTo(map);
}
