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
      people);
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
   panel.replaceChildren(...items.map(item=>layout('stack-sm',
    element('h3',{text:item.title+' · '+item.organization}),
    message((item.kind==='event'?'Мероприятие':'Партнёрская награда')+' · '+states[item.state]),message(item.description),
    item.kind==='event'&&message([item.specification.organizer,item.specification.address,
     new Date(item.specification.startsAt).toLocaleString('ru-RU'),new Date(item.specification.endsAt).toLocaleString('ru-RU'),
     item.specification.minimumAge&&item.specification.minimumAge+'+'].filter(Boolean).join(' · ')),
    item.kind==='reward'&&message('Условие: участие в мероприятии'),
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
 return {canSee,inspect,claims,proposals,policy};


}
