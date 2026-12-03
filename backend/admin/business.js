const states={
  pending:'На проверке',verified:'Подтверждена',rejected:'Отклонена',archived:'В архиве',
};
const reviewStates={pending:'На проверке',confirmed:'Проверен',rejected:'Отклонён',revoked:'Отозван'};
const duties={owner:'Владелец организации',manager:'Управляющий',editor:'Редактор'};

export function organizationReview(ui,{field,form,lookup}) {
 const {element,layout,button,message,api,proofForm,showAction,actionDialog,session}=ui;
 const canDecide=()=>session().role==='super_admin';
 const canSee=()=>['super_admin','administrator'].includes(session().role);

 async function inspect(section,id) {
   const route='/organizations/'+section+'/'+id+'/review';
   const content=layout('stack-sm',message('Загружаем проверку…'));
   showAction('Проверка организации',()=>content);
   try {
    const data=await api(route);
    if (!actionDialog.open||!content.isConnected) return;
    const review=data.review;
    const people=layout('stack-sm',element('h3',{text:'Представители'}),...data.people.map(person=>
      layout('check-row',element('span',{text:person.name+' · '+duties[person.proposedRole]}),
        message(reviewStates[person.state],'muted small'),canDecide()&&button('Рассмотреть',()=>personEditor(person),'quiet'))));
    if(!data.people.length) people.append(message('Проверок представителей пока нет.'));
    content.replaceChildren(
      element('p',{text:data.organization.name}),
      message('Статус: '+(review?states[review.state]:'Карточка каталога')+'. Подписчики: '+data.followers+'.'),
      ...(review?[message('Источник: '+review.source)]:[]),
      canDecide()?layout('toolbar',button('Рассмотреть организацию',edit,'primary'),
        review&&button('Добавить представителя',()=>personEditor())):layout(''),
      people,rowHistory());
    function rowHistory() {
      const type=section==='venues'?'venue':'brewery';
      return layout('toolbar',button('Журнал бизнеса',()=>history(type,id)),
        canDecide()&&button('Тарифы бизнеса',()=>plans({kind:type,id})));
    }
    function edit() {
      const fields=[
        ['state','Статус проверки','select',states],
        ['source','Источник полномочий организации','required'],
        ['note','Причина решения','memoRequired'],
      ].map(definition=>[definition[0],field(definition,review?.[definition[0]])]);
      showAction('Рассмотреть организацию',()=>form(fields.map(([,entry])=>entry.node),async()=>{
        const values=Object.fromEntries(fields.map(([key,entry])=>[key,entry.get()]));
        showAction('Подтвердить проверку',()=>proofForm(
          'Изменение относится к подтверждению организации. Существующая карточка и подписки сохраняются.',
          'Подтвердить',async proof=>{
            await api(route,{method:'PUT',body:{...values,...proof,version:review?.version??0}});
            await inspect(section,id);
          }));
      },'Продолжить'));
    }
    function personEditor(person) {
      const personField=person?null:lookup('user','Пользователь KraPiva','users');
      const fields=[
        ['state','Статус проверки','select',reviewStates],
        ['proposedRole','Предлагаемые полномочия','select',duties],
        ['reason','Причина решения','memoRequired'],
      ].map(definition=>[definition[0],field(definition,person?.[definition[0]])]);
      showAction('Проверка представителя',()=>form([personField?.node,...fields.map(([,entry])=>entry.node)],async()=>{
        const values=Object.fromEntries(fields.map(([key,entry])=>[key,entry.get()]));
        const userId=person?.userId??personField.get();
        showAction('Подтвердить решение по представителю',()=>proofForm(
          'Результат проверки будет доступен в истории организации.',
          'Подтвердить',async proof=>{
            await api(route+'/people/'+userId,{method:'PUT',body:{...values,...proof,version:person?.version??0}});
            await inspect(section,id);
          }));
      },'Продолжить'));
    }
   } catch(error) {content.replaceChildren(message(error.message,'notice error','alert'));}
 }
 async function claims() {
   const content=layout('stack-sm',message('Загружаем заявки…'));
   showAction('Заявки KraPiva for Business',()=>content);
   try {
    const {items}=await api('/business/claims');
    const status={pending:'На рассмотрении',approved:'Одобрена',rejected:'Отклонена'};
    content.replaceChildren(...items.map(item=>layout('stack-sm',
      element('h3',{text:item.name+' · '+item.city}),
      message(status[item.state]+' · '+item.applicant),
      message('Контакт: '+item.contact),message(item.evidence),
      item.hasEvidence&&element('a',{text:'Открыть подтверждение',attrs:{href:'/admin/api/business/claims/'+item.id+'/evidence',
        target:'_blank',rel:'noopener'}}),
      item.decision&&message(item.decision),
      item.state==='pending'&&canDecide()&&button('Рассмотреть',()=>decide(item),'primary'))));
    if(!items.length) content.append(message('Заявок пока нет.'));
   } catch(error) {content.replaceChildren(message(error.message,'notice error','alert'));}
 }
 function decide(item) {
   const choice=field(['state','Решение','select',{approved:'Одобрить',rejected:'Отклонить'}],'rejected');
   const reason=field(['reason','Основание решения','memoRequired']);
   const target=item.organizationId?null:field(['organizationId','UUID действующей карточки для одобрения','text']);
   showAction('Рассмотреть заявку',()=>form([choice.node,target?.node,reason.node],async()=>{
    const approve=choice.get()==='approved';
    const organizationId=approve?(item.organizationId??target.get()):null;
    showAction('Подтвердить решение',()=>proofForm('При одобрении заявитель получает роль владельца действующей карточки.',
     'Подтвердить',async proof=>{
      await api('/business/claims/'+item.id,{method:'PUT',body:{...proof,approve,organizationId,reason:reason.get()}});
      await claims();
     }));
   },'Продолжить'));
 }
 async function proposals() {
  const panel=layout('stack-sm',message('Загружаем предложения…'));
  showAction('Предложения бизнеса',()=>panel);
  try {
   const {items}=await api('/business/proposals');
   const states={pending:'На рассмотрении',approved:'Одобрено',rejected:'Отклонено'};
   const rewards={medal:'Памятная медаль',pet_shirt:'Футболка питомца',glass:'Коллекционный бокал',
    mascot:'Фигурка маскота',poster:'Постер',decoration:'Предмет интерьера'};
   panel.replaceChildren(...items.map(item=>layout('stack-sm',
    element('h3',{text:item.title+' · '+item.organization}),
    message((item.kind==='event'?'Мероприятие':'Партнёрская награда')+' · '+states[item.state]),message(item.description),
    item.kind==='event'&&message([item.specification.organizer,item.specification.address,
     new Date(item.specification.startsAt).toLocaleString('ru-RU'),new Date(item.specification.endsAt).toLocaleString('ru-RU'),
     item.specification.minimumAge&&item.specification.minimumAge+'+'].filter(Boolean).join(' · ')),
    item.kind==='reward'&&message(rewards[item.specification.kind]+' · За участие в мероприятии'),
    item.decision&&message(item.decision),
    item.state==='pending'&&canDecide()&&button('Рассмотреть',()=>reviewProposal(item),'primary'))));
   if(!items.length) panel.append(message('Предложений пока нет.'));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
 }
 function reviewProposal(item) {
  const decision=field(['state','Решение','select',{rejected:'Отклонить',approved:'Одобрить'}],'rejected');
  const reason=field(['reason','Основание решения','memoRequired']);
  const campaign=item.kind==='reward'?field(['campaign','UUID кампании из конструктора наград','text']):null;
  showAction('Рассмотреть предложение',()=>form([decision.node,campaign?.node,reason.node].filter(Boolean),async()=>{
   const approve=decision.get()==='approved';
   showAction('Подтвердите решение',()=>proofForm('Решение появится в кабинете организации. Одобренное мероприятие появится в KraPiva.',
    'Подтвердить',async proof=>{
     await api('/business/proposals/'+item.id,{method:'PUT',body:{...proof,approve,reason:reason.get(),campaignId:campaign?.get()||null}});
     await proposals();
    }));
  },'Продолжить'));
 }
 async function policy() {
  const panel=layout('stack-sm',message('Загружаем настройки…'));
  showAction('Публикации организаций',()=>panel);
  try {
   const current=await api('/business/policy');
   const switches={yes:'Разрешены',no:'Остановлены'};
   const news=field(['news','Новости','select',switches],current.news?'yes':'no');
   const marketing=field(['marketing','Обновления меню и ассортимента','select',switches],current.marketing?'yes':'no');
   const reason=field(['reason','Основание изменения','memoRequired']);
   panel.replaceChildren(form([news.node,marketing.node,reason.node],async()=>{
    showAction('Подтвердите настройки публикаций',()=>proofForm('Настройки действуют в ленте подписок и уведомлениях.',
     'Подтвердить',async proof=>{
      await api('/business/policy',{method:'PUT',body:{...proof,news:news.get()==='yes',marketing:marketing.get()==='yes',reason:reason.get()}});
      await policy();
     }));
   },'Продолжить'));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
 }
 async function history(kind,id) {
  const panel=layout('stack-sm',message('Загружаем историю…'));
  showAction('Журнал действий бизнеса',()=>panel);
  try {
   const {items}=await api('/business/'+kind+'/'+id+'/history');
   const labels={'ownership.granted':'Выдано владение','ownership.transferred':'Передано владение',
    'staff.invited':'Приглашён сотрудник','staff.accepted':'Принято приглашение','staff.revoked':'Отозван доступ',
    'menu.saved':'Сохранён черновик меню','menu.published':'Опубликовано меню','post.published':'Опубликована запись',
    'profile.updated':'Обновлён профиль','plan.assigned':'Назначен тестовый тариф'};
   panel.replaceChildren(...items.map(item=>layout('toolbar',message(labels[item.action]??item.action),
    message(new Date(item.createdAt).toLocaleString('ru-RU'),'muted'))));
   if(!items.length) panel.append(message('Записей пока нет.'));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
 }
 async function designPresets() {
  const panel=layout('stack-sm',message('Загружаем шаблоны…'));
  showAction('Шаблоны меню и TV',()=>panel);
  try {
   const {items}=await api('/business/menu-presets');
   panel.replaceChildren(canDecide()&&button('Добавить шаблон',()=>edit(), 'primary'),
    ...items.map(item=>layout('stack-sm',element('h3',{text:item.name}),
     message(item.published?'Доступен в кабинете':'Скрыт'),canDecide()&&button('Изменить',()=>edit(item)))));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
  function edit(item) {
   const defaults={primary:'#183128',accent:'#235b42',background:'#edf4ec',
    font:'sans',density:'extended',category:'plain',texture:'plain'};
   const descriptors=[
    ['primary','Основной цвет, HEX','required'],['accent','Дополнительный цвет, HEX','required'],['background','Цвет фона, HEX','required'],
    ['font','Типографика','select',{sans:'Без засечек',serif:'С засечками',condensed:'Узкий'}],
    ['density','Плотность','select',{compact:'Компактное',extended:'Расширенное'}],
    ['category','Категории меню','select',{plain:'Без рамки',line:'Линия',card:'Плашка'}],
    ['texture','Фоновый узор','select',{plain:'Однотонный',grid:'Сетка',stripe:'Диагональ'}],
   ].map(options=>[options[0],field(options,(item?.style??defaults)[options[0]])]);
   const id=field(['id','Код латиницей','required'],item?.id);
   if(item) id.node.querySelector('input').readOnly=true;
   const name=field(['name','Название','required'],item?.name),published=field(['published','Доступен','checkbox'],item?.published);
   const reason=field(['reason','Основание','memoRequired']);
   showAction(item?.name??'Новый шаблон',()=>form([id.node,name.node,...descriptors.map(([,control])=>control.node),published.node,reason.node],
    async()=>{
     showAction('Подтвердите изменения шаблона',()=>proofForm('Шаблон появится в кабинете после публикации.','Подтвердить',async proof=>{
      await api('/business/menu-presets/'+encodeURIComponent(id.get()),{method:'PUT',body:{...proof,name:name.get(),
       version:item?.version??0,published:published.get(),reason:reason.get(),
       style:Object.fromEntries(descriptors.map(([key,control])=>[key,control.get()]))}});
      await designPresets();
     }));
    },'Продолжить'));
  }
 }
 async function publicationQueue() {
  const panel=layout('stack-sm',message('Загружаем очередь…'));
  const states={scheduled:'Запланирована',pending_review:'Ожидает модерации',published:'Опубликована',cancelled:'Отменена',failed:'Ошибка'};
  showAction('Очередь публикаций бизнеса',()=>panel);
  try {
   const {items,job}=await api('/business/publication-queue');
   panel.replaceChildren(job?message('Последняя проверка · '+new Date(job.finishedAt).toLocaleString('ru-RU')+
     (job.result==='success'?' · выполнена':' · ошибка')):message('Фоновая обработка пока не запускалась.'),
    ...items.map(item=>layout('stack-sm',element('h3',{text:item.title}),
     message(item.organization+' · '+states[item.state]+' · '+new Date(item.dueAt).toLocaleString('ru-RU')),
     item.state==='pending_review'&&message(item.body),
     item.lastError&&message(item.lastError,'muted'),
     item.state==='pending_review'&&canDecide()&&layout('toolbar',
      button('Одобрить',()=>review(item,true)),button('Отклонить',()=>review(item,false))))));
   if(!items.length) panel.append(message('Запланированных публикаций пока нет.'));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
  function review(item,approve) {
   const reason=field(['reason','Основание','memoRequired']);
   showAction(item.title,()=>form([reason.node],async()=>{
    showAction(approve?'Подтвердите одобрение':'Подтвердите отклонение',()=>proofForm(
     'При выполнении очереди права автора и действующий тариф проверяются повторно.','Подтвердить',async proof=>{
      await api('/business/publication-queue/'+item.id,{method:'PUT',body:{...proof,version:item.version,approve,reason:reason.get()}});
      await publicationQueue();
     }));
   },'Продолжить'));
  }
 }
 async function networks() {
  const panel=layout('stack-sm',message('Загружаем сети…'));
  showAction('Сети заведений',()=>panel);
  try {
   const {items}=await api('/business/networks');
   panel.replaceChildren(...items.map(network=>layout('stack-sm',
    element('h3',{text:network.name}),
    message((network.active?'Действует':'Приостановлена')+' · филиалов '+network.branches+' из '+network.maxBranches),
    canDecide()&&button('Управлять сетью',()=>{
     const active=field(['active','Сеть активна','checkbox'],network.active);
     const tier=field(['tier','Тариф сети','select',{free:'Базовый',network_preview:'Расширенный пробный'}],network.tier);
     const reason=field(['reason','Основание','memoRequired']);
     showAction(network.name,()=>form([active.node,tier.node,reason.node],async()=>{
      showAction('Подтвердите изменения сети',()=>proofForm('Приостановленная сеть недоступна на публичном сайте и в кабинете.',
       'Подтвердить',async proof=>{
        await api('/business/networks/'+network.id,{method:'PUT',body:{...proof,version:network.version,
         active:active.get(),tier:tier.get(),reason:reason.get()}});
        await networks();
       }));
     },'Продолжить'));
    }))));
   if(!items.length) panel.append(message('Сети пока не созданы.'));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
 }
 async function trials(target) {
  const panel=layout('stack-sm',message('Загружаем пробные периоды…'));
  const labels={active:'Действует',expired:'Истёк',ended:'Завершён досрочно'};
  showAction('Пробные периоды',()=>panel);
  try {
   const {items,policy}=await api('/business/trials');
   const selected=target&&items.find(item=>item.organizationId===target.id&&item.kind===target.kind);
   panel.replaceChildren(message('Срок по умолчанию · '+policy.defaultDays+' дней. Предельный срок · '+policy.maxDays+' дней.'),
    layout('toolbar',button('Срок по умолчанию',()=>editPolicy(policy)),
     target&&!selected&&button('Назначить пробный период',()=>activate(target,policy),'primary')),
    ...items.map(item=>layout('stack-sm',element('h3',{text:item.name}),
     message(labels[item.status]+' · '+new Date(item.startedAt).toLocaleDateString('ru-RU')+
      ' — '+new Date(item.endsAt).toLocaleDateString('ru-RU')),
     item.status==='active'&&layout('toolbar',button('Изменить срок',()=>modify(item,'change')),
      button('Продлить',()=>modify(item,'extend')),button('Завершить досрочно',()=>modify(item,'end'))))));
   if(!items.length) panel.append(message('Пробных назначений пока нет.'));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
  function verified(label,controls,send) {
   const reason=field(['reason','Основание','memoRequired']);
   showAction(label,()=>form([...controls.map(control=>control.node),reason.node],async()=>{
    showAction(label,()=>proofForm('Изменение применяется к организации и попадёт в журнал.','Подтвердить',async proof=>{
     await send({...proof,reason:reason.get()});
     await trials(target);
    }));
   },'Продолжить'));
  }
  function editPolicy(policy) {
   const days=field(['defaultDays','Дней по умолчанию','number'],policy.defaultDays);
   verified('Изменить срок по умолчанию',[days],proof=>api('/business/trial-policy',{method:'PUT',body:{
    ...proof,defaultDays:days.get(),version:policy.version}}));
  }
  function activate(org,policy) {
   const days=field(['durationDays','Срок в днях','number'],policy.defaultDays);
   verified('Назначить пробный период',[days],proof=>api('/business/'+org.kind+'/'+org.id+'/trial',{method:'POST',
    body:{...proof,...(days.get()===null?{}:{durationDays:days.get()})}}));
  }
  function modify(item,action) {
   const ends=field(['endsAt','Новая дата окончания','datetimeRequired'],action==='change'?item.endsAt:undefined);
   const name=action==='end'?'Завершить пробный период':action==='extend'?'Продлить пробный период':'Изменить дату окончания';
   verified(name,action==='end'?[]:[ends],proof=>api('/business/trials/'+item.id,{method:'PUT',body:{
    ...proof,version:item.version,action,...(action==='end'?{}:{endsAt:ends.get()})}}));
  }
 }
 async function plans(target) {
  const panel=layout('stack-sm',message('Загружаем тарифы…'));
  showAction('Тарифы бизнеса',()=>panel);
  try {
   const {items,testAssignments}=await api('/business/plans');
   panel.replaceChildren(layout('toolbar',button('Добавить тариф',()=>editPlan(null,target),'primary'),
    button('Пробные периоды',()=>trials(target))),
    ...items.map(plan=>layout('stack-sm',element('h3',{text:plan.name}),
     message('Версия '+plan.version+' · Публикаций в день: '+plan.postsPerDay+
      ' · Предложений на проверке: '+plan.pendingProposals+' · Экспорт: '+(plan.analyticsExport?'доступен':'отключён')+
      ' · Кассовая синхронизация: '+(plan.posSync?'доступна':'отключена')),
     layout('toolbar',button('Изменить',()=>editPlan(plan,target)),
      testAssignments&&target&&button('Назначить на тестовом стенде',()=>assignPlan(plan,target))))));
  } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
 }
 function editPlan(plan,target) {
  const inputs=[
   ['code','Код тарифа','required'],['name','Название','required'],['publications','Публикации','checkbox'],
   ['analyticsExport','Экспорт аналитики','checkbox'],['posSync','Синхронизация меню с кассой','checkbox'],['postsPerDay','Публикаций в день','number'],
   ['pendingProposals','Предложений на проверке','number'],['reason','Основание','memoRequired'],
  ].map(item=>[item[0],field(item,plan?.[item[0]]??(['postsPerDay','pendingProposals'].includes(item[0])?0:item[0]==='posSync'?false:null))]);
  if(plan) inputs[0][1].node.querySelector('input').readOnly=true;
  showAction('Изменить тариф',()=>form(inputs.map(([,input])=>input.node),async()=>{
   const {code:planCode,...values}=Object.fromEntries(inputs.map(([key,input])=>[key,input.get()]));
   showAction('Подтвердите тариф',()=>proofForm('Изменения сохранятся отдельной версией.',
    'Подтвердить',async proof=>{
     await api('/business/plans',{method:'PUT',body:{...proof,...values,planCode,version:plan?.version??0}});
     await plans(target);
    }));
  },'Продолжить'));
 }
 function assignPlan(plan,target) {
  const endsAt=field(['endsAt','Действует до','datetimeRequired']);
  const reason=field(['reason','Основание','memoRequired']);
  showAction('Назначить тестовый тариф',()=>form([endsAt.node,reason.node],async()=>{
   showAction('Подтвердите назначение',()=>proofForm('Назначение действует только на изолированном стенде.',
    'Подтвердить',async proof=>{
     await api('/business/'+target.kind+'/'+target.id+'/plan',{method:'PUT',body:{...proof,
      planCode:plan.code,version:plan.version,endsAt:endsAt.get(),reason:reason.get()}});
     await plans(target);
    }));
  },'Продолжить'));
 }
 return {canSee,inspect,claims,proposals,policy,plans,networks,publicationQueue,designPresets};



}
