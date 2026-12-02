const kinds = {wear:'Одежда и аксессуары',food:'Лакомства',decor:'Интерьер'};
const rarities = {common:'Обычный',uncommon:'Необычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',exclusive:'Особый'};
const categories = {
  food:'Лакомство',wear:'Одежда',accessory:'Аксессуар',decor:'Предмет интерьера',
  room:'Стиль комнаты',trophy:'Трофей',partner:'Партнёрский предмет',
  wall_decor:'Украшение стены',floor_decor:'Украшение пола',furniture:'Мебель',
  glass:'Бокал',cup:'Кубок',mug:'Кружка',figurine:'Фигурка',keepsake:'Памятный предмет',
};
const slots = {
  head:'Головной убор',face:'Лицо',torso_base:'Основная одежда',torso_outer:'Верхняя одежда',neck:'Шея',
  wrist:'Запястье',accessory:'Аксессуар',effect:'Эффект',legs:'Ноги',footwear:'Обувь',
  wall_left:'Левая стена',wall_center:'Центр стены',wall_right:'Правая стена',table_top:'Стол',
  floor_left:'Пол слева',floor_right:'Пол справа',lighting:'Освещение',wallpaper:'Стены',flooring:'Пол',
  shelf_slot_01:'Полка 1',shelf_slot_02:'Полка 2',shelf_slot_03:'Полка 3',shelf_slot_04:'Полка 4',
};
const wear = ['head','face','torso_base','torso_outer','neck','wrist','accessory','effect','legs','footwear'];
// Match the positions in KraRoom.kt so the artwork can be checked before publishing.
const roomAreas = {
  shelf_slot_01:[49,84,44,37],shelf_slot_02:[135,84,51,37],shelf_slot_03:[78,127,46,37],shelf_slot_04:[185,127,48,37],
  wall_left:[6,133,35,67],wall_center:[113,35,132,41],wall_right:[282,46,57,70],table_top:[27,247,35,37],
  floor_left:[6,348,65,57],floor_right:[283,339,65,63],lighting:[151,0,64,35],wallpaper:[0,0,360,282],flooring:[0,282,360,138],
};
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
  const {field,form,lookup}=controls;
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
      const rows=items.map(item=>{
        const status=item.archivedAt?'В архиве':item.requiredClientBuild?'Ждёт выпуска приложения':
          item.enabled?(item.price==null?'Вне продажи':item.price+' монет'):'Черновик';
        return layout('check-row',element('strong',{text:item.name}),
          message([kinds[item.kind],status].join(' · '),'muted small'),
          layout('toolbar',item.assetHash&&button('Предпросмотр',()=>preview(item)),canEdit()&&button('Редактировать',()=>edit(item)),
            canEdit()&&(item.enabled||item.archivedAt)&&button(item.archivedAt?'Вернуть из архива':'В архив',()=>archive(item))));
      });
      results.replaceChildren(...(rows.length?rows:[message('Предметы не найдены.')]));
    }
    search.addEventListener('input',refresh);
    choices.replaceChildren(search,results);
    refresh();
    container.append(card('Стартовые питомцы',undefined,layout('stack-sm',data.pets.map(pet=>layout('check-row',
      layout('stack-sm',element('strong',{text:pet.name}),message(pet.personality,'muted small')),
      message(pet.enabled?'Доступен новым пользователям':'Скрыт при выборе'),
      layout('toolbar',canEdit()&&button('Редактировать',()=>editStarter(pet)),
        button('Характер и фразы',()=>openPersonality(pet))))))));
  }

  const phraseContexts={greet:'Приветствие',touch:'Прикосновение',treat:'Лакомство',wardrobe:'Наряд',room:'Комната'};
  const motions={greet:'Приветствие',react:'Реакция',look:'Взгляд',stretch:'Разминка',yawn:'Сонливость',
    adjust_clothes:'Поправить одежду',adjust_hat:'Поправить головной убор',eat:'Лакомство'};
  async function gesturePreview(pet) {
    const [manifest, response]=await Promise.all([rigs(),fetch('/admin/pet-preview/motions.json',{credentials:'same-origin'})]);
    if(!response.ok) throw new Error('Предпросмотр недоступен');
    const rig=manifest[pet.id], preview=(await response.json())[pet.id];
    const canvas=element('canvas',{attrs:{width:240,height:240,role:'img','aria-label':'Предпросмотр движения питомца'}});
    await draw(canvas,rig,{},[],false,()=>true);
    let animation;
    const play=Object.entries(preview.clips).map(([name,clip])=>button(motions[name],()=>{
      animation?.cancel();
      if(matchMedia('(prefers-reduced-motion: reduce)').matches||!clip.keys.length) return;
      canvas.style.transformOrigin=(preview.pivot[0]/rig.canvas[0]*100)+'% '+(preview.pivot[1]/rig.canvas[1]*100)+'%';
      animation=canvas.animate(clip.keys.map(frame=>({
        offset:frame.time/clip.duration,
        transform:'translate('+((frame.x??0)*240/rig.canvas[0])+'px,'+((frame.y??0)*240/rig.canvas[1])+
          'px) rotate('+(frame.rotation??0)+'deg) scale('+(frame.scaleX??1)+','+(frame.scaleY??1)+')',
      })),{duration:clip.duration,iterations:1});
    }));
    return layout('stack-sm',canvas,layout('toolbar',...play));
  }

  async function openPersonality(pet) {
    const resource='/work/pets/personality/'+pet.id;
    const panel=layout('stack-sm',message('Загружаем настройки характера…'));
    showAction(pet.name+' · характер и фразы',()=>panel);
    try {
      const current=await api(resource);
      const context=field(['context','Сценарий','select',phraseContexts],'greet');
      const search=element('input',{attrs:{type:'search',placeholder:'Найти фразу','aria-label':'Найти фразу'}});
      const rows=layout('stack-sm');
      function filter() {
        const query=search.value.trim().toLocaleLowerCase('ru');
        const phrases=current.phrases.filter(line=>line.context===context.get()&&line.phrase.toLocaleLowerCase('ru').includes(query));
        rows.replaceChildren(...(phrases.length?phrases.map(line=>layout('check-row',
          message(line.phrase),message(line.enabled?'Доступна':'Скрыта','muted small'),
          canEdit()&&button('Изменить',()=>editPhrase(line)))):[message('Фразы не найдены')]));
      }
      function confirmChange(title,send) {
        showAction(title,()=>proofForm('Изменение применяется при следующем открытии комнаты.', 'Сохранить',async proof=>{
          await send(proof);
          actionDialog.close();
          await openPersonality(pet);
        }));
      }
      function editPhrase(line={context:context.get(),version:0,enabled:true}) {
        const id=line.id??crypto.randomUUID();
        const fields=[
          ['phrase','Фраза','required'],
          ['context','Сценарий','select',phraseContexts],
          ['enabled','Доступна','checkbox'],
        ].map(def=>[def[0],field(def,line[def[0]])]);
        showAction('Редактировать фразу',()=>form(fields.map(([,control])=>control.node),()=>{
          const body=Object.fromEntries(fields.map(([key,control])=>[key,control.get()]));
          confirmChange('Сохранить фразу',proof=>api(resource+'/phrases/'+id,{method:'PUT',body:{...body,...proof,version:line.version}}));
        },'Продолжить'));
      }
      function editOptions() {
        const fields=[
          ['idleSeconds','Пауза перед случайной реакцией, секунды','number'],
          ['touch','Прикосновение','checkbox'],['treat','Лакомство','checkbox'],
          ['wardrobe','Изменение одежды','checkbox'],['room','Предметы комнаты','checkbox'],
          ['idle','Случайные реакции','checkbox'],
        ].map(def=>[def[0],field(def,current[def[0]])]);
        showAction('Настройки реакций',()=>form(fields.map(([,control])=>control.node),()=>{
          const body=Object.fromEntries(fields.map(([key,control])=>[key,control.get()]));
          confirmChange('Сохранить настройки',proof=>api(resource,{method:'PUT',body:{...body,...proof,version:current.version}}));
        },'Продолжить'));
      }
      const preview=layout('stack-sm');
      panel.replaceChildren(
        message('Эмоции: радость, любопытство, удивление, спокойствие, сонливость, вдохновение, игривость, удовлетворение.'),
        layout('toolbar',canEdit()&&button('Настроить реакции',editOptions),canEdit()&&button('Добавить фразу',()=>editPhrase()),
          button('Предпросмотр движений',async()=>{
            try { preview.replaceChildren(await gesturePreview(pet)); }
            catch(error) { preview.replaceChildren(message(error.message,'notice error','alert')); }
          })),
        preview,context.node,search,rows,
      );
      context.node.addEventListener('change',filter);
      search.addEventListener('input',filter);
      filter();
    } catch(error) { panel.replaceChildren(message(error.message,'notice error','alert')); }
  }

  function archive(item) {
    const archived=!item.archivedAt;
    const title=archived?'Перенести предмет в архив':'Вернуть предмет из архива';
    showAction(title,()=>proofForm(archived?'Предмет исчезнет из продажи. Владельцы смогут пользоваться им и дальше.':
      'Предмет вернётся в каталог по сохранённым условиям продажи.',title,async proof=>{
      await api(prefix+'/'+item.id+'/archive',{method:'PUT',body:{...proof,version:item.version,archived}});
      actionDialog.close();
      await render('Статус предмета обновлён.');
    }));
  }

  function editStarter(pet) {
    const name=field(['name','Имя','required'],pet.name);
    const personality=field(['personality','Характер','memo'],pet.personality);
    const enabled=field(['enabled','Доступен новым пользователям','checkbox'],pet.enabled);
    showAction('Редактировать питомца',()=>form([name.node,personality.node,enabled.node],()=>{
      const body={name:name.get(),personality:personality.get(),enabled:enabled.get(),version:pet.version};
      showAction('Сохранить питомца',()=>proofForm('Изменения вступят в силу при следующем открытии списка питомцев. Уже выбранный питомец останется у владельца.',
        'Сохранить',async proof=>{
          await api('/work/pets/starters/'+pet.id,{method:'PUT',body:{...body,...proof}});
          actionDialog.close();
          await render('Питомец обновлён.');
        }));
    }));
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
    const partner=lookup('partnerId','Партнёр','pet-partners',data.partnerId,data.partnerName??data.partnerId,true);
    const event=lookup('eventId','Мероприятие','events',data.eventId,data.eventName,true);
    const build=field(['requiredClientBuild','Номер будущей сборки Android','number'],data.requiredClientBuild);
    const links=element('details',{className:'stack-sm'},element('summary',{text:'Мероприятие, партнёр или будущая версия'}),
      layout('stack-sm',event.node,partner.node,build.node,message('Предмет для будущей версии сохраните как черновик.')));
    const panel=form([
      ...Object.values(controls).map(value=>value.node),slotBox,
      element('label',{text:'Изображение WebP'},file),rights.node,links,
      nextFits && message('Посадка обновлена. Сохраните её вместе с предметом.'),
    ],async()=>{
      const body=Object.fromEntries(Object.entries(controls).map(([name,control])=>[name,control.get()]));
      if(data.category && !body.category) body.category=data.category;
      if (!body.category) body.category=body.kind;
      const initial=slot?.get();
      const sameSlot=initial===data.slots?.[0];
      Object.assign(body,{version:data.version??'',slots:sameSlot?(data.slots??[]):initial?[initial]:[],
        eventId:event.get(),partnerId:partner.get(),requiredClientBuild:build.get()});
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

  async function draw(canvas,rig,item,parts,alphaMask,latest) {
    const base=alphaMask?[]:await Promise.all(rig.layers.map(async layer=>({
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
    if(alphaMask) {
      context.save();
      context.setTransform(1,0,0,1,0,0);
      context.globalCompositeOperation='source-in';
      context.fillStyle='#354735';
      context.fillRect(0,0,canvas.width,canvas.height);
      context.restore();
    }
  }

  async function preview(item) {
    const panel=layout('stack-sm',message('Загружаем предпросмотр…'));
    showAction('Предпросмотр · '+item.name,()=>panel);
    if(item.kind==='decor') {
      try { await previewRoom(panel,item); }
      catch(error) { panel.replaceChildren(message(error.message,'notice error','alert')); }
      return;
    }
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
      const mask=field(['alphaMask','Маска прозрачности','checkbox'],false);
      const notice=message('');
      const settings=layout('stack-sm');
      let painting=0;
      let dirty=false;
      function activeParts(id) {
        if(drafts[id]) return drafts[id];
        const rig=known[id], slot=item.slots.find(slot=>rig.anchors[slot]);
        return slot?[{anchor:slot,render:{...baseRender,...item.render}}]:[];
      }
      function repaint(id,parts) {
        const version=++painting;
        const alpha=mask.get();
        canvas.classList.toggle('alpha-mask',alpha);
        return draw(canvas,known[id],item,parts,alpha,()=>version===painting);
      }
      function updatePreview() {
        const id=selection.value, parts=activeParts(id);
        const compatible=!item.compatiblePets?.length||item.compatiblePets.includes(id);
        notice.textContent=compatible && parts.length ? '' : 'Предмет не настроен для этого питомца.';
        const result=repaint(id,compatible?parts:[]);
        const version=painting;
        void result.catch(error=>{
          if(version===painting) notice.textContent=error.message;
        });
        return {id,parts,compatible};
      }
      function animation() {
        const {id,parts,compatible}=updatePreview();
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
            await repaint(id,drafts[id]);
            notice.textContent='Посадка обновлена для '+known[id].name+'.';
          },'Примерить')));
      }
      selection.addEventListener('change',animation);
      mask.node.addEventListener('change',updatePreview);
      panel.replaceChildren(element('label',{text:'Питомец'},selection),mask.node,canvas,notice,settings,
        ...(canEdit()?[button('Сохранить посадку',()=>dirty?edit(item,drafts):notice.textContent='Измените и примерьте посадку перед сохранением.')]:[]));
      animation();
    } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
  }

  async function previewRoom(panel,item) {
    const artworkImage=await bitmap(artwork(item.assetHash));
    const positions=item.slots.filter(slot=>Object.hasOwn(roomAreas,slot));
    if(!positions.length) throw new Error('В карточке предмета укажите место размещения');
    const selector=field(['slot','Место в комнате','select',Object.fromEntries(positions.map(slot=>[slot,slots[slot]]))],positions[0]);
    const canvas=element('canvas',{className:'pet-canvas',attrs:{width:360,height:420,'aria-label':'Размещение в комнате'}});
    const context=canvas.getContext('2d');
    function paint() {
      const current=selector.get();
      const [x,y,width,height]=roomAreas[current];
      const surface=current==='wallpaper'||current==='flooring';
      context.fillStyle='#b9bca3';
      context.fillRect(0,0,360,282);
      context.fillStyle='#ad8865';
      context.fillRect(0,282,360,138);
      if(surface) {
        context.save();
        context.beginPath();
        context.rect(x,y,width,height);
        context.clip();
        const tileHeight=72*artworkImage.height/artworkImage.width;
        for(let top=y;top<y+height;top+=Math.max(1,tileHeight)) {
          for(let left=x;left<width;left+=72) context.drawImage(artworkImage,left,top,72,tileHeight);
        }
        context.restore();
      }
      context.fillStyle='#684b3a';
      context.fillRect(44,121,215,5);
      context.fillRect(44,164,215,6);
      context.fillRect(17,284,83,8);
      context.fillRect(28,292,5,50);
      context.fillRect(84,292,5,50);
      context.fillRect(278,134,74,191);
      if(!surface) {
        const scale=Math.min(width/artworkImage.width,height/artworkImage.height);
        const w=artworkImage.width*scale,h=artworkImage.height*scale;
        context.drawImage(artworkImage,x+(width-w)/2,y+height-h,w,h);
      }
      context.strokeStyle='#2e4935';
      context.strokeRect(x+.5,y+.5,width-1,height-1);
    }
    panel.replaceChildren(positions.length>1?selector.node:message(slots[positions[0]]),canvas,
      message('Схема показывает место и размер предмета в комнате.','muted small'));
    selector.node.addEventListener('change',paint);
    paint();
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
    const totals=layout('checks wallet-totals',Object.entries({credited:'Начислено',debited:'Потрачено',balance:'Всего в кошельках'}).map(([key,label])=>
      layout('check-row',element('span',{text:label}),element('strong',{text:new Intl.NumberFormat('ru-RU').format(ledger.totals[key])}))));
    const row=(entry,description)=>layout('check-row',link('users',entry.name,undefined,entry.userId),
      message(time(entry.createdAt)+' · '+description),
      element('strong',{text:(entry.amount>0?'+':'')+entry.amount}));
    const rows=ledger.items.map(entry=>row(entry,reasons[entry.reason]??'Операция'));
    const flagged=ledger.transactions.map(entry=>row(entry,entry.flag==='large'?'От 1 000 монет':'Три корректировки за день или больше'));
    const purchases=ledger.purchases.map(item=>layout('check-row',element('strong',{text:item.name}),
      message(item.price===null?'Вне продажи':item.price+' монет'),message('Покупок за 30 дней: '+item.purchases)));
    const labels={checkin:'Первая запись дня',savedVenue:'Первое сохранение заведения',wishlist:'Первое добавление в список «Хочу попробовать»'};
    const sources=Object.entries(labels).map(([key,label])=>layout('check-row',message(label),
      element('strong',{text:ledger.sources[key]?'Включено':'Выключено'})));
    container.replaceChildren(card('Монеты платформы',undefined,totals),
      card('Источники начислений',session().editable.includes('wallet')&&button('Настроить',()=>editSources(ledger.sources,labels)),sources),
      card('Популярные покупки',undefined,purchases.length?purchases:message('Покупок пока нет.')),
      card('Операции для проверки',undefined,flagged.length?flagged:message('Крупных и повторных корректировок за 30 дней не найдено.')),
      card('Последние операции',undefined,rows.length?rows:message('Операций пока нет.')));
  }

  function editSources(current,labels) {
    const fields=Object.entries(labels).map(([name,label])=>[name,field([name,label,'checkbox'],current[name])]);
    const reason=field(['reason','Причина изменения','required']);
    showAction('Настроить начисления',()=>form([...fields.map(([,control])=>control.node),reason.node],()=>{
      const changes=Object.fromEntries(fields.map(([name,control])=>[name,control.get()]));
      const body={...changes,version:current.version,reason:reason.get()};
      showAction('Подтвердить изменение начислений',()=>proofForm('Новые правила вступят в силу сразу. Существующие балансы и дневной предел сохранятся.',
        'Сохранить',async proof=>{
          await api('/work/wallet/sources',{method:'PUT',body:{...body,...proof}});
          actionDialog.close();
          await render('Источники начислений обновлены.');
        }));
    }));
  }
  return {page,edit,walletPage,userWallet};
}
