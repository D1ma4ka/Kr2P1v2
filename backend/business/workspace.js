import {posPanel} from '/business/pos.js';
import {designPanel} from '/business/menu-design.js';
import {menuImportPanel} from '/business/menu-import.js';

export function workspacePages(ui) {
  const {el,row,stack,card,text,title,heading,button,choice,input,field,api,action,form,notify,render,state,orgUrl}=ui;
  const url = (org,suffix) => orgUrl(org,suffix);
  const price = item => item.price==null?'':new Intl.NumberFormat('ru',{style:'currency',currency:item.currency}).format(item.price);
  const editable = org => org.role!=='editor';
  const empty = node => node.value.trim()||null;
  const numeric = node => node.value===''?null:Number(node.value);
  const networks = {vk:'ВКонтакте',telegram:'Telegram',ok:'Одноклассники',youtube:'YouTube',tiktok:'TikTok',dzen:'Дзен',
    instagram:'Instagram',facebook:'Facebook',x:'X'};

  async function profile() {
    const org=state.org;
    const data=await api(url(org,'/profile'));
    const details=el('textarea',{maxLength:5000,value:data.description??''});
    const address=input({value:data.address??'',maxLength:500});
    const website=input({type:'url',value:data.website??'',maxLength:1000,placeholder:'https://'});
    const hours=input({value:data.openingHours??'',maxLength:1000});
    const latitude=input({type:'number',step:'any',min:-90,max:90,value:data.latitude??''});
    const longitude=input({type:'number',step:'any',min:-180,max:180,value:data.longitude??''});
    const links=Object.entries(networks).map(([id,label])=>[id,label,input({type:'url',value:data.socialLinks[id]??'',maxLength:500})]);
    const photo=asset=>el('figure',{},el('img',{src:'/business/api'+url(org,'/images/'+asset),alt:'Фотография организации',loading:'lazy'}),
      editable(org)&&button('Убрать',action(async()=>{
        if(!confirm('Убрать фотографию из профиля?')) return;
        await api(url(org,'/images/'+asset),'DELETE');render();
      }),'danger'));
    const pictures=[...(data.imageId?[photo(data.imageId)]:[]),...data.gallery.map(photo)];
    const file=input({type:'file',accept:'image/jpeg,image/png,image/webp',required:true});
    const place=choice({cover:org.kind==='brewery'?'Логотип':'Главное фото',gallery:'Галерея'},'cover');
    const editableFields=[field('Описание',details),row(field('Адрес',address),field('Сайт',website)),
      org.kind==='venue'&&row(field('Часы работы',hours),field('Широта',latitude),field('Долгота',longitude)),
      el('details',{},el('summary',{text:'Социальные сети'}),stack(...links.map(([,label,node])=>field(label,node))))].filter(Boolean);
    return stack(title('Профиль'),card(heading(data.name),text(data.city??'','muted'),
      editable(org)?form(editableFields,'Сохранить профиль',async()=>{
        await api(url(org,'/profile'),'PUT',{version:data.version,description:empty(details),address:empty(address),website:empty(website),
          openingHours:empty(hours),latitude:numeric(latitude),longitude:numeric(longitude),
          socialLinks:Object.fromEntries(links.map(([key,,node])=>[key,empty(node)]))});
        notify('Профиль обновлён');render();
      }):text(data.description??'Описание пока не добавлено','muted')),
      card(heading('Фотографии'),el('div',{className:'photo-grid'},pictures),
        state.images&&editable(org)&&form([field('Размещение',place),field('Фотография',file)],'Загрузить фотографию',async()=>{
          await upload(org,place.value,file.files[0]);notify('Фотография добавлена');render();
        }),
        !state.images&&text('Загрузка фотографий недоступна на этом сервере.','muted')));
  }
  async function upload(org,kind,file) {
    if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)
      throw new Error('Выберите JPEG, PNG или WebP размером до 8 МБ');
    const result=await fetch('/business/api'+url(org,'/images/'+kind),{method:'POST',headers:{'content-type':file.type},body:file});
    const body=await result.json();
    if(!result.ok) throw new Error(body.error?.message??'Не удалось загрузить фотографию');
    return body.id;
  }

  async function qrDesigner(org,panel) {
    const profile=state.images?await api(url(org,'/profile')):null;
    const elements={
      paper:choice({a4:'A4',a5:'A5',a6:'A6',table:'Настольная табличка',square:'Квадрат'},'a5'),
      theme:choice({minimal:'Минимализм',dark:'Тёмный бар',craft:'Крафтовый стиль',light:'Светлый',
        krapiva:'Фирменный стиль KraPiva',custom:'Пользовательские цвета'},'krapiva'),
      pattern:choice({plain:'Без рамки',border:'Рамка',dots:'Точечная рамка'},'border'),
      qr:choice({top:'Верх',middle:'Центр',bottom:'Низ'},'middle'),
      title:input({maxLength:100,placeholder:org.name}),
      caption:input({maxLength:120,value:'Откройте актуальное меню'}),
      background:input({type:'color',value:'#ffffff'}),
      accent:input({type:'color',value:'#295b42'}),
      logo:choice({'':'Без логотипа',...(profile?.imageId?{[profile.imageId]:'Главное фото'}:{}),
        ...Object.fromEntries((profile?.gallery??[]).map((id,index)=>[id,'Галерея · '+(index+1)]))},''),
    };
    const custom=row(field('Цвет фона',elements.background),field('Цвет рамки',elements.accent));
    const image=el('img',{alt:'Предпросмотр QR-таблички',className:'qr-artwork'});
    const error=text('Не удалось создать QR-табличку.','error');
    error.setAttribute('role','alert');
    error.hidden=true;
    image.addEventListener('load',()=>{error.hidden=true;});
    image.addEventListener('error',()=>{error.hidden=false;});
    const exports=Object.fromEntries(['png','pdf','svg'].map(format=>[format,el('a',{className:'link-button',
      text:format.toUpperCase(),download:'krapiva-menu.'+format,'aria-label':'Скачать '+format.toUpperCase()})]));
    function update() {
      const parameters=new URLSearchParams(Object.entries(elements).filter(([key,input])=>key!=='logo'||input.value)
        .map(([key,input])=>[key,input.value]));
      custom.hidden=elements.theme.value!=='custom';
      const endpoint='/business/api'+url(org,'/menu/qr-studio')+'?'+parameters;
      if(image.getAttribute('src')!==endpoint) image.src=endpoint;
      for(const [kind,link] of Object.entries(exports)) link.href=endpoint+'&format='+kind+'&download=true';
    }
    const controls=stack(row(field('Бумага',elements.paper),field('Тема',elements.theme)),
      row(field('Фон',elements.pattern),field('Расположение QR',elements.qr)),custom,
      field('Название на табличке',elements.title),field('Подпись',elements.caption),field('Логотип из профиля',elements.logo),
      button('Обновить предпросмотр',update),row(...Object.values(exports)));
    for(const element of Object.values(elements)) element.addEventListener('change',update);
    panel.replaceChildren(heading('Конструктор QR-меню'),el('div',{className:'qr-designer'},controls,stack(error,image)));
    update();
    panel.hidden=false;
    panel.scrollIntoView({block:'nearest'});
  }

  function tvSettings(org,settings) {
    const orientation=choice({landscape:'16:9 · горизонтально',portrait:'9:16 · вертикально'},settings.orientation);
    const resolution=choice({'1080p':'Full HD','2160p':'4K'},settings.resolution);
    const theme=choice({light:'Светлая',dark:'Тёмная'},settings.theme);
    const interval=input({type:'number',min:5,max:120,required:true,value:settings.intervalSeconds});
    const prices=input({type:'checkbox',checked:settings.showPrices});
    const active=input({type:'checkbox',checked:settings.enabled});
    return card(heading('KraPiva TV'),
      text('Откройте ссылку в браузере телевизора или устройства, подключённого к экрану. Нажмите «На весь экран».','muted'),
      form([row(field('Формат экрана',orientation),field('Разрешение',resolution),field('Тема',theme)),
        row(field('Смена страницы, секунд',interval),field('Показывать цены',prices),field('Включить показ',active))],
      'Сохранить настройки',async()=>{
        await api(url(org,'/menu/tv'),'PUT',{revision:settings.revision,enabled:active.checked,
          orientation:orientation.value,resolution:resolution.value,theme:theme.value,
          intervalSeconds:Number(interval.value),showPrices:prices.checked});
        notify('Настройки KraPiva TV сохранены');
        render();
      }));
  }

  async function menus() {
    const org=state.org;
    const [{draft,published,history},television]=await Promise.all([
      api(url(org,'/menu')),state.tv?api(url(org,'/menu/tv')).catch(error=>{
        if(error.status===503) return null;
        throw error;
      }):null,
    ]);
    const source=draft??published;
    const sections=(source?.sections??[]).map(section=>({...section}));
    const items=(source?.items??[]).map(item=>({...item,extras:item.offers?.slice(1)??[]}));
    const list=stack(), preview=card(heading('Предпросмотр')), results=stack(), designer=card(), imports=card(), appearance=card(), pos=card();
    designer.hidden=true;
    imports.hidden=true;
    appearance.hidden=true;
    pos.hidden=true;
    preview.hidden=true;
    const sectionName=input({maxLength:120});
    const q=input({maxLength:120,id:'position-search'});
    const group=choice({});
    const bulk=choice({available:'В наличии',unavailable:'Нет в наличии',hide:'Скрыть',show:'Показать'},'available');
    const searchPanel=card(heading('Добавить позицию'),row(field('Название, пивоварня или штрихкод',q),field('Раздел',group),
      button('Найти',action(async()=>{
        const query=q.value.trim();
        if(!query) { q.focus();return; }
        const {items:found}=await api(url(org,'/catalog?'+new URLSearchParams({q:query})));
        results.replaceChildren(...(found.length?found.map(entry=>button(entry.name+' · '+entry.breweryName+
          (entry.packaging?' · '+entry.packaging:''),()=>{
          if(!group.value) { notify('Добавьте раздел меню',true);return; }
          if(items.some(item=>item.positionId===entry.id)) { notify('Позиция уже в меню',true);return; }
          items.push({positionId:entry.id,name:entry.name,breweryName:entry.breweryName,sectionId:group.value,price:null,
            currency:null,volumeMl:null,servingFormat:null,available:true,hidden:false,extras:[]});
          redraw();notify('Позиция добавлена в черновик');
        })):[text('По этому запросу ничего нет.','muted')]));
      }))),results);
    const selection=new Set();
    function redraw() {
      const current=group.value;
      const options=Object.fromEntries(sections.map(section=>[section.id,section.name]));
      group.replaceChildren(...Object.entries(options).map(([value,label])=>el('option',{value,text:label,selected:value===current})));
      list.replaceChildren(...sections.map(section=>card(row(heading(section.name),button('Убрать раздел',()=>{
        if(items.some(item=>item.sectionId===section.id)&&!confirm('Убрать раздел и все его позиции?')) return;
        sections.splice(sections.indexOf(section),1);
        for(let index=items.length-1;index>=0;index--) if(items[index].sectionId===section.id) items.splice(index,1);
        redraw();
      },'danger')),...items.filter(item=>item.sectionId===section.id).map(item=>positionRow(item,options)))));
      if(!sections.length) list.append(text('Добавьте первый раздел, например «Краны».','muted'));
    }
    function positionRow(item,options) {
      const fieldInput=(label,key,opts,parse,target=item)=>{
        const node=input({...opts,value:target[key]??''});
        node.addEventListener('input',()=>{target[key]=parse(node);});
        return field(label,node);
      };
      const checked=input({type:'checkbox',checked:selection.has(item.positionId)});
      checked.addEventListener('change',()=>checked.checked?selection.add(item.positionId):selection.delete(item.positionId));
      const availability=input({type:'checkbox',checked:item.available});
      availability.addEventListener('change',()=>{item.available=availability.checked;});
      const hidden=input({type:'checkbox',checked:item.hidden??false});
      hidden.addEventListener('change',()=>{item.hidden=hidden.checked;});
      const to=choice(options,item.sectionId);
      to.addEventListener('change',()=>{item.sectionId=to.value;redraw();});
      return el('article',{className:'menu-item stack'},row(field('Выбрать',checked),el('strong',{text:item.name}),text(item.breweryName,'muted'),
        button('Убрать',()=>{items.splice(items.indexOf(item),1);redraw();},'danger')),
        row(fieldInput('Цена','price',{type:'number',min:0,step:0.01},numeric),
          fieldInput('Валюта','currency',{maxLength:3,placeholder:'RUB'},node=>empty(node)?.toUpperCase()??null),
          fieldInput('Объём, мл','volumeMl',{type:'number',min:1,max:100000},numeric),
          fieldInput('Формат подачи','servingFormat',{maxLength:80},empty)),
        ...item.extras.map((extra,index)=>{
          const active=input({type:'checkbox',checked:extra.available});
          active.addEventListener('change',()=>{extra.available=active.checked;});
          return row(text('Порция '+(index+2)),
            fieldInput('Цена','price',{type:'number',min:0,step:0.01},numeric,extra),
            fieldInput('Валюта','currency',{maxLength:3,placeholder:'RUB'},node=>empty(node)?.toUpperCase()??null,extra),
            fieldInput('Объём, мл','volumeMl',{type:'number',min:1,max:100000},numeric,extra),
            fieldInput('Формат подачи','servingFormat',{maxLength:80},empty,extra),
            field('В наличии',active),button('Убрать порцию',()=>{item.extras.splice(index,1);redraw();},'danger'));
        }),
        button('Добавить порцию',()=>{
          if(item.extras.length>=15) { notify('До 16 порций у одной позиции',true);return; }
          item.extras.push({offerId:crypto.randomUUID(),price:null,currency:null,volumeMl:null,servingFormat:null,available:true});
          redraw();
        }),
        row(field('Раздел',to),field('В наличии',availability),field('Скрыть из меню',hidden)));
    }
    function serving(item) {
      return {offerId:item.positionId??item.offerId,price:item.price,currency:item.price===null?null:(item.currency??'RUB'),
        volumeMl:item.volumeMl,servingFormat:item.servingFormat,available:item.available};
    }
    function draftBody() {
      return {expectedRevision:draft?.revision??0,source:'KraPiva for Business',sections,items:items.map((item,ordinal)=>({
        ordinal,positionId:item.positionId,sectionId:item.sectionId,available:item.available,hidden:!!item.hidden,
        price:item.price,currency:item.price===null?null:(item.currency??'RUB'),volumeMl:item.volumeMl,servingFormat:item.servingFormat,
        offers:[serving(item),...item.extras.map(serving)],
      }))};
    }
    const save=async()=>api(url(org,'/menu'),'PUT',draftBody());
    const publish=editable(org)&&button('Опубликовать',action(async()=>{
      if(!confirm('Опубликовать текущее меню в карточке заведения?')) return;
      const result=await save();
      await api(url(org,'/menu/publish'),'POST',{expectedRevision:result.revision});
      notify('Меню опубликовано');render();
    }),'primary');
    redraw();
    const tvPanel=television&&editable(org)?tvSettings(org,television):null;
    if(tvPanel) tvPanel.hidden=true;
    return stack(title('Меню'),card(text(published?'Опубликована версия '+published.revision:'Меню ещё не опубликовано','muted'),
      row(button('Сохранить черновик',action(async()=>{await save();notify('Черновик сохранён');render();})),publish,
        button('Предпросмотр',()=>{
          preview.replaceChildren(heading('Предпросмотр'),...sections.map(section=>stack(el('h3',{text:section.name}),
            ...items.filter(item=>item.sectionId===section.id&&!item.hidden).map(item=>text(
              [item.name,...[item,...item.extras].map(value=>[value.volumeMl&&value.volumeMl+' мл',value.servingFormat,
                price(serving(value)),value.available?'':'Нет в наличии'].filter(Boolean).join(' · '))].filter(Boolean).join(' · '))))));
          preview.hidden=!preview.hidden;
          if(!preview.hidden) preview.scrollIntoView({block:'nearest'});
        }),
        published&&el('a',{className:'link-button',href:'/business/menu/'+org.id,target:'_blank',rel:'noopener',text:'Открыть публичное меню'}),
        published&&state.qr&&el('a',{className:'link-button',href:'/business/menu/'+org.id+'/qr',text:'Скачать QR-код'}),
        state.pos&&editable(org)&&button('Синхронизация с кассой',action(async()=>{
          if(!pos.hidden) { pos.hidden=true;return; }
          if(!pos.childElementCount) await posPanel(ui,org,pos);
          pos.hidden=false;
          pos.scrollIntoView({block:'nearest'});
        })),
        state.menuDesign&&editable(org)&&button('Оформление меню и TV',action(async()=>{
          if(!appearance.hidden) { appearance.hidden=true;return; }
          if(!appearance.childElementCount) await designPanel(ui,org,published,appearance);
          appearance.hidden=false;
          appearance.scrollIntoView({block:'nearest'});
        })),
        state.menuImport&&editable(org)&&button('Импортировать CSV или XLSX',action(async()=>{
          if(!imports.hidden) { imports.hidden=true;return; }
          if(!imports.childElementCount) await menuImportPanel(org,ui)(imports);
          imports.hidden=false;
          imports.scrollIntoView({block:'nearest'});
        })),
        published&&television?.enabled&&el('a',{className:'link-button',href:'/business/menu/'+org.id+'/tv',
          target:'_blank',rel:'noopener',text:'Открыть на телевизоре'}),
        published&&tvPanel&&button('Настроить KraPiva TV',()=>{
          tvPanel.hidden=!tvPanel.hidden;
          if(!tvPanel.hidden) tvPanel.scrollIntoView({block:'nearest'});
        }),
        published&&state.qrStudio&&button('Оформить QR-табличку',action(async()=>{
          if(!designer.hidden) { designer.hidden=true;return; }
          if(designer.childElementCount) { designer.hidden=false;designer.scrollIntoView({block:'nearest'});return; }
          await qrDesigner(org,designer);
        })))),
      preview,designer,tvPanel,appearance,imports,pos,searchPanel,
      card(heading('Разделы'),row(field('Название раздела',sectionName),button('Добавить раздел',()=>{
        const name=empty(sectionName);
        if(!name) { sectionName.focus();return; }
        if(sections.length>=40) { notify('Достигнут предел разделов',true);return; }
        sections.push({id:crypto.randomUUID(),name});sectionName.value='';redraw();
      })),
      items.length>0&&row(field('Действие для выбранных',bulk),button('Применить',()=>{
        if(!selection.size) { notify('Отметьте нужные позиции',true);return; }
        for(const item of items.filter(item=>selection.has(item.positionId))) {
          if(bulk.value==='hide'||bulk.value==='show') item.hidden=bulk.value==='hide';
          else { item.available=bulk.value==='available';for(const extra of item.extras) extra.available=item.available; }
        }
        redraw();
      }))),list,
      card(heading('История изменений'),...history.map(item=>text((item.action==='published'?'Опубликована':'Сохранена')+
        ' версия '+item.revision+' · '+new Date(item.createdAt).toLocaleString('ru-RU'))),
      !history.length&&text('Изменений пока нет.','muted')));
  }
  async function assortment() {
    const org=state.org;
    const {items}=await api(url(org,'/assortment'));
    const fields={name:input({required:true,maxLength:200,id:'position-name'}),styleName:input({maxLength:120}),
      packaging:input({maxLength:80}),volumeMl:input({type:'number',min:1,max:100000}),abv:input({type:'number',min:0,max:100,step:.01}),
      ibu:input({type:'number',min:0,max:1000,step:.01}),gtin:input({maxLength:14,inputMode:'numeric'}),
      source:input({required:true,maxLength:2000}),description:el('textarea',{maxLength:5000})};
    const labels={name:'Название',styleName:'Стиль',packaging:'Упаковка',volumeMl:'Объём упаковки, мл',abv:'Крепость, %',
      ibu:'Горечь, IBU',gtin:'Штрихкод',source:'Источник данных',description:'Описание'};
    const requestId=crypto.randomUUID();
    function correction(item) {
      const key=choice({name:'Название',description:'Описание',style:'Стиль',abv:'Крепость',ibu:'Горечь',
        barcode:'Штрихкод',packaging:'Упаковка',volume:'Объём'},'name');
      const value=el('textarea',{required:true,maxLength:1000});
      const note=el('textarea',{required:true,maxLength:1000});
      const id=crypto.randomUUID();
      return el('details',{},el('summary',{text:'Предложить исправление'}),form(
        [field('Поле',key),field('Новое значение',value),field('Пояснение и источник',note)],'Отправить на проверку',async()=>{
          await api(url(org,'/assortment/'+item.id+'/correction'),'POST',{requestId:id,field:key.value,value:value.value,comment:note.value});
          notify('Исправление отправлено');render();
        }));
    }
    return stack(title('Ассортимент'),
      editable(org)&&card(heading('Новая позиция'),text('Новая позиция появится в каталоге после проверки.','muted'),
        form([el('div',{className:'grid'},Object.entries(fields).filter(([key])=>key!=='description').map(([key,node])=>field(labels[key],node))),
          field(labels.description,fields.description)],'Предложить новую позицию',async()=>{
          const values=Object.fromEntries(Object.entries(fields).map(([key,node])=>[key,node.type==='number'?numeric(node):empty(node)]));
          await api(url(org,'/assortment'),'POST',{...values,requestId});
          notify('Позиция отправлена на проверку');render();
        })),
      card(heading('Позиции в каталоге'),...items.map(item=>el('article',{className:'menu-item stack'},
        el('h3',{text:item.name}),text([item.packaging,item.volumeMl&&item.volumeMl+' мл',item.abv!=null&&item.abv+'%'].filter(Boolean).join(' · '),'muted'),
        item.description&&text(item.description),item.barcodes.length>0&&text('Штрихкоды: '+item.barcodes.join(', ')),
        editable(org)&&correction(item))),!items.length&&text('Позиции пока отсутствуют.','muted')));
  }
  return {profile,menus,assortment,upload};
}
