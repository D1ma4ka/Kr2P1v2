const roles={owner:'Владелец',manager:'Управляющий',editor:'Редактор'};
const tiers={free:'Базовый',network_preview:'Расширенный пробный'};

export function networkPages(ui) {
  const {el,row,stack,card,heading,title,text,button,choice,input,field,api,action,form,notify,render,state,orgUrl,
    refreshOrganization,switchOrganization}=ui;
  let selected=null;
  function branchApprovals(org,items) {
    if(!items.length) return null;
    return card(heading('Запросы к филиалу '+org.name),...items.map(item=>{
      const allow=input({type:'checkbox',checked:item.allowManagement});
      async function act(decision) {
        if(!confirm(decision==='approve'?'Подтвердить участие филиала в сети '+item.name+'?':'Убрать связь филиала с сетью '+item.name+'?')) return;
        await api(orgUrl(org,'/network-requests/'+item.id),'PUT',{version:item.version,decision,allowManagement:allow.checked});
        notify('Связь с сетью обновлена');
        await refreshOrganization(org);
      }
      return stack(el('h3',{text:item.name}),field('Разрешить сотрудникам сети управлять филиалом',allow),
        row(button(item.state==='approved'?'Обновить согласие':'Подтвердить участие',action(()=>act('approve')),'primary'),
          button('Убрать связь',action(()=>act('remove')),'danger')));
    }));
  }
  function branchSearch(path,detail) {
    const query=input({required:true,maxLength:120});
    const results=stack();
    const available=new Set([...detail.branches.map(item=>item.id),...detail.pending.map(item=>item.venueId)]);
    return card(heading('Добавить филиал'),form([field('Найти подтверждённое заведение',query)],'Найти',async()=>{
      const {items}=await api('/directory?'+new URLSearchParams({kind:'venue',q:query.value.trim()}));
      results.replaceChildren(...items.filter(item=>!available.has(item.id)).map(item=>row(
        text([item.name,item.city].filter(Boolean).join(' · ')),
        button('Запросить подтверждение',action(async()=>{
          await api(path+'/branches','POST',{venueId:item.id});
          notify('Запрос доступен владельцу заведения');
          render();
        })))));
      if(!results.childElementCount) results.append(text('Подходящих заведений не найдено.','muted'));
    }),results);
  }
  function staff(path,detail) {
    const handle=input({required:true,maxLength:24,placeholder:'Имя пользователя'});
    const role=choice({manager:roles.manager,editor:roles.editor},'manager');
    return card(heading('Команда сети'),...(detail.members.length?detail.members.map(member=>row(
      text(member.name+' · '+roles[member.role]),
      detail.role==='owner'&&member.handle&&button('Отозвать',action(async()=>{
        if(!confirm('Отозвать доступ сотрудника ко всем подключённым филиалам?')) return;
        await api(path+'/members','PUT',{handle:member.handle,role:null});
        notify('Доступ отозван');
        await refreshOrganization(state.org);
      }),'danger'))):[text('В команде пока нет сотрудников.','muted')]),
    detail.role==='owner'&&form([row(field('Никнейм аккаунта',handle),field('Роль в сети',role))],'Предоставить доступ',async()=>{
      if(!confirm('Предоставить доступ к филиалам, где владельцы разрешили управление из сети?')) return;
      await api(path+'/members','PUT',{handle:handle.value.trim().replace(/^@/,''),role:role.value});
      notify('Команда сети обновлена');
      await refreshOrganization(state.org);
    }));
  }
  const pickedBranches=(branches,selectedIds)=>el('div',{className:'grid'},branches.map(branch=>{
    const checked=input({type:'checkbox'});
    checked.addEventListener('change',()=>checked.checked?selectedIds.add(branch.id):selectedIds.delete(branch.id));
    return field(branch.name,checked);
  }));
  function menuTools(path,detail) {
    const managed=detail.branches.filter(branch=>branch.managed);
    if(!managed.length||detail.role==='editor') return null;
    const branchValues=Object.fromEntries(managed.map(item=>[item.id,item.name]));
    const targets=new Set();
    const source=choice({...Object.fromEntries(managed.map(item=>['venue:'+item.id,item.name])),
      ...Object.fromEntries(detail.templates.map(item=>['template:'+item.id,'Шаблон · '+item.name]))});
    const pick=choice(branchValues);
    const name=input({required:true,maxLength:120});
    const positionSearch=input({maxLength:120,required:true});
    const positions=new Map(),positionResults=stack();
    const available=choice({yes:'В наличии',no:'Нет в наличии'},'yes');
    async function revisions() {
      if(!targets.size) throw new Error('Выберите филиалы');
      return Promise.all([...targets].map(async id=>{
        const {draft}=await api(orgUrl({kind:'venue',id},'/menu'));
        return {id,revision:draft?.revision??0};
      }));
    }
    const templates=el('details',{},el('summary',{text:'Шаблоны и копирование меню'}),
      stack(form([row(field('Филиал для шаблона',pick),field('Название шаблона',name))],'Сохранить шаблон',async()=>{
        await api(path+'/templates','POST',{name:name.value.trim(),sourceVenueId:pick.value});
        notify('Шаблон сохранён');
        render();
      }),...detail.templates.map(template=>row(text(template.name),button('Убрать шаблон',action(async()=>{
        if(!confirm('Убрать шаблон «'+template.name+'»?')) return;
        await api(path+'/templates/'+template.id,'DELETE');
        render();
      }),'danger'))),field('Источник меню',source),
      button('Скопировать в выбранные филиалы',action(async()=>{
        const [type,id]=source.value.split(':');
        if(type==='venue'&&targets.has(id)) throw new Error('Исключите исходный филиал из получателей');
        const items=await revisions();
        if(!confirm('Заменить черновики меню выбранных филиалов?')) return;
        await api(path+'/menu-copy','POST',{sourceVenueId:type==='venue'?id:null,templateId:type==='template'?id:null,targets:items,confirmed:true});
        notify('Черновики филиалов обновлены');
      }))));
    const bulk=el('details',{},el('summary',{text:'Обновить наличие позиций'}),
      stack(form([field('Поиск позиции в каталоге',positionSearch)],'Найти позиции',async()=>{
        const {items}=await api(orgUrl({kind:'venue',id:managed[0].id},'/catalog?'+new URLSearchParams({q:positionSearch.value.trim()})));
        positionResults.replaceChildren(...items.map(item=>{
          const checked=input({type:'checkbox',checked:positions.has(item.id)});
          checked.addEventListener('change',()=>checked.checked?positions.set(item.id,item.name):positions.delete(item.id));
          return field(item.name+' · '+item.breweryName,checked);
        }));
        if(!positionResults.childElementCount) positionResults.append(text('Позиции не найдены.','muted'));
      }),positionResults,field('Новое наличие',available),
      button('Обновить черновики',action(async()=>{
        if(!positions.size) throw new Error('Выберите позиции');
        const items=await revisions();
        if(!confirm('Изменить наличие в черновиках филиалов?')) return;
        const result=await api(path+'/availability','POST',{targets:items,positionIds:[...positions.keys()],available:available.value==='yes'});
        notify('Обновлено филиалов: '+result.items.length);
      }))));
    return card(heading('Меню филиалов'),text('Выберите филиалы для копирования меню или обновления наличия.','muted'),
      pickedBranches(managed,targets),templates,bulk);
  }
  function publications(path,detail) {
    const managed=detail.branches.filter(branch=>branch.managed);
    if(!managed.length||detail.role==='editor') return null;
    const picked=new Set(),subject=input({required:true,maxLength:160}),body=el('textarea',{required:true,maxLength:4000});
    const immediate=input({type:'checkbox'});
    const id=crypto.randomUUID();
    return card(heading('Общая публикация сети'),
      form([field('Заголовок',subject),field('Текст новости',body),pickedBranches(managed,picked),
        field('Опубликовать сразу',immediate)],'Подтвердить публикацию',async()=>{
        if(!picked.size) throw new Error('Выберите филиалы');
        if(!confirm(immediate.checked?'Опубликовать новость в выбранных филиалах?':'Сохранить новость как черновик в выбранных филиалах?')) return;
        await api(path+'/publications','POST',{id,venueIds:[...picked],title:subject.value.trim(),body:body.value.trim(),publish:immediate.checked});
        notify(immediate.checked?'Новость опубликована':'Черновики сохранены');
        render();
      }));
  }

  return async function networks() {
    const org=state.org;
    const [{items},requests]=await Promise.all([api('/networks'),org?.kind==='venue'&&org.role==='owner'
      ?api(orgUrl(org,'/network-requests')):null]);
    const current=items.find(item=>item.id===selected)??items[0];
    const canCreate=state.organizations.some(item=>item.kind==='venue'&&item.role==='owner');
    const networkName=input({required:true,maxLength:160});
    const description=el('textarea',{maxLength:1500});
    const create=canCreate&&el('details',{},el('summary',{text:'Создать сеть'}),
      form([field('Название новой сети',networkName),field('О сети',description)],'Создать сеть',async()=>{
        const {id}=await api('/networks','POST',{id:crypto.randomUUID(),name:networkName.value.trim(),description:description.value.trim()});
        selected=id;
        render();
      }));
    const approvals=requests&&branchApprovals(org,requests.items);
    if(!current) return stack(title('Сети заведений'),approvals,card(text('Доступных сетей пока нет.','muted'),create));
    const path='/networks/'+current.id;
    const [detail,analytics]=await Promise.all([api(path),api(path+'/analytics')]);
    selected=current.id;
    const name=input({required:true,maxLength:160,value:detail.name});
    const descriptionEdit=el('textarea',{maxLength:1500,value:detail.description});
    const choose=choice(Object.fromEntries(items.map(item=>[item.id,item.name])),current.id);
    choose.addEventListener('change',()=>{selected=choose.value;render();});
    function remove(branch) {
      return detail.role==='owner'&&button('Убрать из сети',action(async()=>{
        if(!confirm('Убрать «'+branch.name+'» из сети и отозвать сетевой доступ?')) return;
        await api(path+'/branches/'+(branch.venueId??branch.id),'DELETE',{version:branch.version});
        await refreshOrganization(state.org);
      }),'danger');
    }
    return stack(title('Сети заведений'),approvals,
      card(field('Выбранная сеть',choose),create),card(heading(detail.name),text(detail.description,'muted'),
        text((tiers[detail.tier]??detail.tier)+' · до '+detail.maxBranches+' заведений · '+roles[detail.role],'muted'),
        detail.branches.length>0&&el('a',{href:'/business/network/'+detail.id,target:'_blank',rel:'noopener',text:'Открыть публичную карточку сети'}),
        detail.role==='owner'&&el('details',{},el('summary',{text:'Изменить карточку сети'}),
          form([field('Название сети',name),field('Описание сети',descriptionEdit)],'Сохранить карточку',async()=>{
            await api(path,'PUT',{name:name.value.trim(),description:descriptionEdit.value.trim(),version:detail.version});render();
          }))),
      card(heading('Филиалы'),...detail.branches.map(branch=>row(text([branch.name,branch.city].filter(Boolean).join(' · ')),
        state.organizations.some(org=>org.id===branch.id)&&button('Открыть филиал',()=>switchOrganization(branch.id,'home')),remove(branch))),
        ...detail.pending.map(branch=>row(text(branch.name+' · '+(branch.state==='approved'?'Подтвердите повторно':'Ожидает согласия владельца'),'muted'),remove(branch))),
        !detail.branches.length&&!detail.pending.length&&text('Филиалы пока не добавлены.','muted')),
      detail.role==='owner'&&branchSearch(path,detail),staff(path,detail),
      card(heading('Аналитика сети · '+analytics.periodDays+' дней'),
        text('Подписок на филиалы: '+analytics.followers+' · публичных записей: '+analytics.checkins+
          ' · просмотров карточек: '+(analytics.views??'нет данных')),
        ...analytics.items.map(item=>row(text(item.name+' · '+item.followers+' подписок · '+item.checkins+' записей'),
          state.organizations.some(org=>org.id===item.id)&&button('Аналитика филиала',()=>switchOrganization(item.id,'analytics'))))),
      menuTools(path,detail),publications(path,detail));
  };
}
