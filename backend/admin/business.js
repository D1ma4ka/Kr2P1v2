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
 return {canSee,inspect};
}
