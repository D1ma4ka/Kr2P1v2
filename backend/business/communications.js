export function communicationPages(ui,upload) {
  const {el,row,stack,card,text,title,heading,button,choice,input,field,api,action,form,notify,render,state,orgUrl}=ui;
  const postLabels={news:'Новость',position_update:'Обновление ассортимента',menu_update:'Обновление меню'};
  const rewardLabels={medal:'Памятная медаль',pet_shirt:'Футболка питомца',glass:'Коллекционный бокал',
    mascot:'Фигурка маскота',poster:'Постер',decoration:'Предмет интерьера'};
  const proposalStates={pending:'На рассмотрении',approved:'Одобрено',rejected:'Отклонено'};
  const postStates={draft:'Черновик',published:'Опубликована',withdrawn:'Снята'};
  const file=()=>input({type:'file',accept:'image/jpeg,image/png,image/webp'});
  function uploadOnce(org,node) {
    let cachedFile,cachedId;
    return async()=>{
      const selected=node.files[0];
      if(!selected) return null;
      if(cachedFile!==selected) {
        cachedId=await upload(org,'publication',selected);
        cachedFile=selected;
      }
      return cachedId;
    };
  }
  async function publications() {
    const org=state.org,path=orgUrl(org,'/publications'),{items}=await api(path);
    const kind=choice({news:postLabels.news,...(org.kind==='venue'?{menu_update:postLabels.menu_update}:{position_update:postLabels.position_update})},'news');
    const label=input({required:true,maxLength:160}),body=el('textarea',{required:true,maxLength:4000}),image=file();
    const id=crypto.randomUUID(),imageId=uploadOnce(org,image),canPublish=org.role!=='editor';
    const publish=input({type:'checkbox',checked:canPublish});
    const editor=form([field('Тип',kind),field('Заголовок',label),field('Текст публикации',body),
      state.images&&field('Фотография',image),canPublish&&field('Опубликовать сразу',publish)].filter(Boolean),'Сохранить публикацию',async()=>{
      await api(path,'POST',{id,kind:kind.value,title:label.value,body:body.value,imageId:await imageId(),publish:canPublish&&publish.checked});
      notify(canPublish&&publish.checked?'Публикация отправлена в ленту':'Черновик сохранён');
      render();
    });
    function change(item,publishNow) {
      return action(async()=>{
        if(!confirm(publishNow?'Опубликовать запись?':'Снять запись с публикации?')) return;
        await api(path+'/'+item.id,'PUT',{version:item.version,publish:publishNow});render();
      });
    }
    return stack(title('Публикации'),card(heading('Новая публикация'),editor),
      card(heading('История'),...items.map(item=>el('article',{className:'menu-item stack'},
        row(el('h3',{text:item.title}),text(item.hiddenAt?'Скрыта модерацией':postStates[item.state],'badge')),
        text(postLabels[item.kind],'muted'),text(item.body),
        canPublish&&!item.hiddenAt&&item.state==='draft'&&button('Опубликовать',change(item,true)),
        canPublish&&!item.hiddenAt&&item.state==='published'&&button('Снять публикацию',change(item,false),'danger'))),
      !items.length&&text('Публикаций пока нет.','muted')));
  }
  async function events() {
    const org=state.org,path=suffix=>orgUrl(org,suffix);
    const data=await api(path('/proposals'));
    const titleField=input({required:true,maxLength:120}),description=el('textarea',{required:true,maxLength:4000});
    const organizer=input({required:true,value:org.name,maxLength:300}),address=input({required:true,maxLength:1000});
    const starts=input({type:'datetime-local',required:true}),ends=input({type:'datetime-local',required:true});
    const age=input({type:'number',min:18,max:99,placeholder:'18'}),image=file();
    const eventId=crypto.randomUUID(),rewardId=crypto.randomUUID(),imageId=uploadOnce(org,image);
    const label=input({required:true,maxLength:120}),about=el('textarea',{required:true,maxLength:4000});
    const reward=choice(rewardLabels,'medal'),event=choice({'':'Выбрать позже',...Object.fromEntries(data.events.map(item=>[item.id,item.title]))},'');
    const submitEvent=form([field('Название мероприятия',titleField),field('Описание',description),
      row(field('Начало',starts),field('Окончание',ends),field('Возрастное ограничение',age)),
      field('Место проведения',address),field('Организатор',organizer),state.images&&field('Изображение',image)].filter(Boolean),
    'Предложить мероприятие',async()=>{
      await api(path('/events'),'POST',{id:eventId,title:titleField.value,description:description.value,
        startsAt:new Date(starts.value).toISOString(),endsAt:new Date(ends.value).toISOString(),address:address.value,
        organizer:organizer.value,minimumAge:age.value?Number(age.value):null,imageId:await imageId()});
      notify('Мероприятие отправлено на проверку');render();
    });
    const submitReward=form([field('Вид награды',reward),field('Название награды',label),field('Описание',about),field('Мероприятие',event),
      text('Награда может отмечать участие. Условия не должны зависеть от количества или частоты употребления алкоголя.','muted')],
    'Предложить награду',async()=>{
      await api(path('/rewards'),'POST',{id:rewardId,title:label.value,description:about.value,kind:reward.value,eventId:event.value||null});
      notify('Награда отправлена на проверку');render();
    });
    return stack(title('Мероприятия и награды'),card(heading('Ближайшие мероприятия'),...data.events.map(item=>
      row(el('strong',{text:item.title}),text(new Date(item.startsAt).toLocaleString('ru-RU'),'muted'))),
      !data.events.length&&text('Запланированных мероприятий пока нет.','muted')),
      org.role!=='editor'&&el('div',{className:'grid'},card(heading('Новое мероприятие'),submitEvent),card(heading('Партнёрская награда'),submitReward)),
      card(heading('Предложения'),...data.items.map(item=>stack(row(el('strong',{text:item.title}),text(proposalStates[item.state],'badge')),
        item.decision&&text(item.decision))),!data.items.length&&text('Предложений пока нет.','muted')));
  }
  return {publications,events};
}
