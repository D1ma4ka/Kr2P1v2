const kinds = {wear:'Одежда и аксессуары',food:'Лакомства',decor:'Интерьер'};
const rarities = {common:'Обычный',uncommon:'Необычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',exclusive:'Особый'};
const categories = {
  food:'Лакомство',wear:'Одежда',accessory:'Аксессуар',decor:'Предмет интерьера',
  room:'Стиль комнаты',trophy:'Трофей',partner:'Партнёрский предмет',
};
const slots = {
  head:'Головной убор',face:'Лицо',torso_base:'Основная одежда',torso_outer:'Верхняя одежда',neck:'Шея',
  wrist:'Запястье',accessory:'Аксессуар',effect:'Эффект',legs:'Ноги',footwear:'Обувь',
  wall_left:'Левая стена',wall_center:'Центр стены',wall_right:'Правая стена',table_top:'Стол',
  floor_left:'Пол слева',floor_right:'Пол справа',lighting:'Освещение',wallpaper:'Стены',flooring:'Пол',
  shelf_slot_01:'Полка 1',shelf_slot_02:'Полка 2',shelf_slot_03:'Полка 3',shelf_slot_04:'Полка 4',
};
const wear = ['head','face','torso_base','torso_outer','neck','wrist','accessory','effect','legs','footwear'];
const reasons = {
 starter:'Старт',checkin:'Активность',save_venue:'Сохранение заведения',wishlist:'Избранное',
 purchase:'Покупка',checkin_removal:'Отмена начисления',admin:'Корректировка',
};
const transformFields = {
  displayWidth:'Ширина',originX:'Опорная точка по горизонтали',originY:'Опорная точка по вертикали',
  scale:'Масштаб',dx:'Смещение по горизонтали',dy:'Смещение по вертикали',rotation:'Поворот',
};
const baseRender = {displayWidth:300,originX:.5,originY:.5,scale:1,dx:0,dy:0,rotation:0};

export function petShop(ui, controls) {
  const {element,layout,button,link,submit,message,api,card,proofForm,showAction,actionDialog,session,render}=ui;
  const {field,form}=controls;
  const prefix='/work/pets/shop';
  const canEdit=()=>session().editable.includes('pets');
  let manifest;
  const images=new Map();

  function bitmap(url) {
    if(images.has(url)) return images.get(url);
    const loading=new Promise((resolve,reject)=>{
      const img=new Image();
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error('Изображение недоступно'));
      img.src=url;
    }).catch(error=>{images.delete(url);throw error;});
    images.set(url,loading);
    return loading;
  }
  const artwork = hash => '/admin/api/work/pets/art/'+hash;
  function rigs() {
    if(!manifest) manifest=fetch('/admin/pet-preview/rigs.json',{credentials:'same-origin'})
      .then(response=>{
        if(!response.ok) throw new Error('Предпросмотр пока недоступен');
        return response.json();
      }).catch(error=>{manifest=undefined;throw error;});
    return manifest;
  }
  function time(date) {
    return new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session().timezone}).format(new Date(date));
  }
  async function fileData(file) {
    if(file.size>1_048_576) throw new Error('Размер изображения должен быть до 1 МБ');
    const bytes=new Uint8Array(await file.arrayBuffer());
    let raw='';
    for(let i=0;i<bytes.length;i+=8192) raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(raw);
  }

  async function page(container,latest,signal) {
    const choices=layout('stack-sm',message('Загружаем магазин…'));
    container.append(card('Магазин питомцев',canEdit()&&button('Добавить предмет',()=>edit(),'primary'),choices));
    const data=await api(prefix,{signal});
    if(!latest()) return;
    const search=element('input',{attrs:{type:'search',placeholder:'Найти предмет','aria-label':'Найти предмет'}});
    const results=layout('stack-sm');
    function refresh() {
      const normalized=search.value.trim().toLocaleLowerCase('ru');
      const items=data.items.filter(item=>item.name.toLocaleLowerCase('ru').includes(normalized));
      const rows=items.map(item=>layout('check-row',
        element('strong',{text:item.name}),
        message([kinds[item.kind],item.enabled?(item.price==null?'Вне продажи':item.price+' монет'):'Черновик'].join(' · '),'muted small'),
        layout('toolbar',item.assetHash&&button('Предпросмотр',()=>preview(item)),canEdit()&&button('Редактировать',()=>edit(item)))));
      results.replaceChildren(...(rows.length?rows:[message('Предметы не найдены.')]));
    }
    search.addEventListener('input',refresh);
    choices.replaceChildren(search,results);
    refresh();
  }

  function edit(data={},nextFits) {
    const id=data.id??'admin_'+crypto.randomUUID().replaceAll('-','');
    const definitions=[
      ['name','Название','required'],['description','Описание','memo'],['kind','Тип','select',kinds],
      ['category','Категория','select',data.category&&!Object.hasOwn(categories,data.category)?{...categories,[data.category]:'Текущая категория'}:categories],['rarity','Редкость','select',rarities],
      ['price','Цена в KrapiCoin','number'],['availableFrom','Начало продажи','datetime'],
      ['availableUntil','Окончание продажи','datetime'],['enabled','Опубликовать предмет','checkbox'],
    ];
    const values={...data,enabled:data.enabled??false};
    const controls=Object.fromEntries(definitions.map(config=>[config[0],field(config,values[config[0]])]));
    const slotBox=layout('stack-sm');
    const currentKind=controls.kind.node.querySelector('select');
    if(data.id) currentKind.disabled=true;
    let slot;
    function slotOptions() {
      const kind=controls.kind.get();
      const allowed=Object.fromEntries(Object.entries(slots).filter(([id])=>kind==='wear'?wear.includes(id):kind==='decor'&&!wear.includes(id)));
      slot=kind==='food'?null:field(['slot','Место размещения','select',allowed],data.slots?.[0]);
      const categoryOption=controls.category.node.querySelector('select');
      if (!data.category && ['food','wear','decor'].includes(kind)) categoryOption.value=kind;
      slotBox.replaceChildren(...(slot?[slot.node]:[]));
    }
    slotOptions();
    currentKind.addEventListener('change',slotOptions);
    const file=element('input',{attrs:{type:'file',accept:'.webp,image/webp','aria-label':'Изображение WebP'}});
    const rights=field(['rightsConfirmed','Я могу использовать это изображение','checkbox'],false);
    const panel=form([
      ...Object.values(controls).map(value=>value.node),slotBox,
      element('label',{text:'Изображение WebP'},file),rights.node,
      nextFits && message('Посадка обновлена. Сохраните её вместе с предметом.'),
    ],async()=>{
      const body=Object.fromEntries(Object.entries(controls).map(([name,control])=>[name,control.get()]));
      if(data.category && !body.category) body.category=data.category;
      if (!body.category) body.category=body.kind;
      const initial=slot?.get();
      const sameSlot=initial===data.slots?.[0];
      Object.assign(body,{version:data.version??'',slots:sameSlot?(data.slots??[]):initial?[initial]:[],partnerId:data.partnerId??null});
      if(nextFits) body.fits=nextFits;
      if(file.files[0]) {
        body.art=await fileData(file.files[0]);
        body.rightsConfirmed=rights.get();
      }
      showAction('Сохранить предмет',()=>proofForm(body.enabled?'Предмет будет доступен в каталоге по выбранным условиям.'
        :'Предмет будет сохранён без публикации.','Сохранить',async proof=>{
          await api(prefix+'/'+id,{method:'PUT',body:{...body,...proof}});
          actionDialog.close();
          await render('Предмет сохранён.');
        }));
    });
    showAction(data.id?'Редактировать предмет':'Добавить предмет',()=>panel);
  }

  async function draw(canvas,rig,item,parts,latest=()=>true) {
    const base=await Promise.all(rig.layers.map(async layer=>({
      ...layer,bitmap:await bitmap('/admin/pet-preview/'+layer.src),
    })));
    const gear=await Promise.all(parts.map(async part=>{
      const anchor=rig.anchors[part.anchor];
      if(!anchor) throw new Error('Этой точки крепления нет в риге');
      return {part,anchor,depth:anchor.depth,bitmap:await bitmap(artwork(part.assetHash??item.assetHash))};
    }));
    if(!latest()) return;
    const context=canvas.getContext('2d');
    context.setTransform(1,0,0,1,0,0);
    context.clearRect(0,0,canvas.width,canvas.height);
    context.scale(canvas.width/rig.canvas[0],canvas.height/rig.canvas[1]);
    for(const layer of [...base,...gear].sort((a,b)=>a.depth-b.depth)) {
      if(!layer.anchor) {
        context.drawImage(layer.bitmap,...layer.offset,...layer.size);
        continue;
      }
      const {anchor,bitmap:img,part}=layer;
      const fit={...baseRender,...item.render,...part.render};
      const width=fit.displayWidth, height=width*img.height/img.width;
      context.save();
      context.translate(anchor.position[0]+fit.dx,anchor.position[1]+fit.dy);
      context.rotate(((anchor.rotation??0)+fit.rotation)*Math.PI/180);
      context.scale((anchor.scale??1)*(anchor.scaleX??1)*fit.scale,(anchor.scale??1)*(anchor.scaleY??1)*fit.scale);
      const hem=anchor.hemScale??1;
      if(hem===1) context.drawImage(img,-width*fit.originX,-height*fit.originY,width,height);
      else {
        for(let row=0;row<24;row++) {
          const from=row/24, band=height/24;
          const expanded=width*(1+(hem-1)*from);
          context.drawImage(img,0,img.height*from,img.width,img.height/24,
            -expanded*fit.originX,height*(from-fit.originY),expanded,band+.7);
        }
      }
      context.restore();
    }
  }

  async function preview(item) {
    const panel=layout('stack-sm',message('Загружаем предпросмотр…'));
    showAction('Предпросмотр · '+item.name,()=>panel);
    if(item.kind!=='wear') {
      panel.replaceChildren(element('img',{className:'product-preview',attrs:{src:artwork(item.assetHash),alt:item.name}}));
      return;
    }
    try {
      const known=await rigs();
      const drafts=structuredClone(item.fits??{});
      const selection=element('select',{attrs:{'aria-label':'Питомец'}},Object.entries(known).map(([id,rig])=>
        element('option',{text:rig.name,attrs:{value:id}})));
      const canvas=element('canvas',{className:'pet-canvas',attrs:{width:360,height:360,'aria-label':'Посадка одежды'}});
      const notice=message('');
      const settings=layout('stack-sm');
      let painting=0;
      let dirty=false;
      function activeParts(id) {
        if(drafts[id]) return drafts[id];
        const rig=known[id], slot=item.slots.find(slot=>rig.anchors[slot]);
        return slot?[{anchor:slot,render:{...baseRender,...item.render}}]:[];
      }
      function animation() {
        const version=++painting;
        const id=selection.value, parts=activeParts(id);
        const compatible=!item.compatiblePets?.length||item.compatiblePets.includes(id);
        canvas.replaceChildren();
        notice.textContent=compatible && parts.length ? '' : 'Предмет не настроен для этого питомца.';
        void draw(canvas,known[id],item,compatible?parts:[],()=>version===painting).catch(error=>{
          if(version===painting) notice.textContent=error.message;
        });
        settings.replaceChildren();
        if(!canEdit()||!compatible) return;
        const anchorIds=Object.keys(known[id].anchors);
        const selectedAnchor=field(['anchor','Точка крепления','select',Object.fromEntries(anchorIds.map(id=>[id,slots[id]??({leg_left:'Левая нога',leg_right:'Правая нога',shoe_left:'Левая обувь',shoe_right:'Правая обувь'})[id]??'Крепление']))],parts[0]?.anchor);
        const initial={...baseRender,...item.render,...parts[0]?.render};
        const fields=Object.entries(transformFields).map(([key,label])=>[key,field([key,label,'decimal'],initial[key])]);
        settings.append(element('details',{},element('summary',{text:'Настроить посадку'}),
          form([selectedAnchor.node,layout('pet-transform',fields.map(([,control])=>control.node))],async()=>{
            const render=Object.fromEntries(fields.map(([key,control])=>[key,control.get()]));
            if(Object.values(render).some(value=>value===null)) throw new Error('Заполните параметры посадки');
            drafts[id]=[{...parts[0],anchor:selectedAnchor.get(),render},...parts.slice(1)];
            dirty=true;
            await draw(canvas,known[id],item,drafts[id]);
            notice.textContent='Посадка обновлена для '+known[id].name+'.';
          },'Примерить')));
      }
      selection.addEventListener('change',animation);
      panel.replaceChildren(element('label',{text:'Питомец'},selection),canvas,notice,settings,
        ...(canEdit()?[button('Сохранить посадку',()=>dirty?edit(item,drafts):notice.textContent='Измените и примерьте посадку перед сохранением.')]:[]));
      animation();
    } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
  }

  async function userWallet(data) {
    const content=layout('stack-sm',message('Загружаем операции…'));
    showAction('Кошелёк · '+data.name,()=>content);
    try {
      const route='/work/users/'+data.id+'/wallet';
      const history=await api(route);
      if(history.balance===null) {content.replaceChildren(message('У пользователя ещё нет кошелька.'));return;}
      content.replaceChildren(element('strong',{text:'Баланс · '+history.balance+' монет'}),
        button('Скорректировать баланс',()=>{
          const requestId=crypto.randomUUID();
          const delta=field(['delta','Изменение, монет (со знаком)','number'],null);
          const reason=element('textarea',{attrs:{'aria-label':'Причина',required:'',maxlength:500}});
          const adjustment=proofForm('Корректировка появится в журнале операций пользователя.','Подтвердить',async proof=>{
            if(!delta.get()||!reason.value.trim()) throw new Error('Укажите сумму и причину');
            await api(route,{method:'POST',body:{...proof,requestId,delta:delta.get(),reason:reason.value.trim()}});
            await userWallet(data);
          });
          adjustment.prepend(delta.node,element('label',{text:'Причина корректировки'},reason));
          showAction('Скорректировать баланс',()=>adjustment);
        },'primary'),...history.items.map(entry=>layout('check-row',
          message(time(entry.createdAt)+' · '+(reasons[entry.reason]??'Операция')),
          element('strong',{text:(entry.amount>0?'+':'')+entry.amount}))));
    } catch(error) {content.replaceChildren(message(error.message,'notice error','alert'));}
  }

  async function walletPage(container,latest,signal) {
    container.append(message('Загружаем операции…'));
    const ledger=await api('/work/wallet',{signal});
    if(!latest()) return;
    const totals=layout('checks',Object.entries({credited:'Начислено',debited:'Потрачено',balance:'Всего в кошельках'}).map(([key,label])=>
      layout('check-row',element('span',{text:label}),element('strong',{text:new Intl.NumberFormat('ru-RU').format(ledger.totals[key])}))));
    const rows=ledger.items.map(entry=>layout('check-row',link('users',entry.name,undefined,entry.userId),
      message(time(entry.createdAt)+' · '+(reasons[entry.reason]??'Операция')),
      element('strong',{text:(entry.amount>0?'+':'')+entry.amount})));
    container.replaceChildren(card('Монеты платформы',undefined,totals),
      card('Последние операции',undefined,...(rows.length?rows:[message('Операций пока нет.')])));
  }
  return {page,edit,walletPage,userWallet};
}
