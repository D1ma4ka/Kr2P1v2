export function partnerCampaigns(ui,{field,form,lookup}) {
  const {element,layout,button,message,api,proofForm,showAction,actionDialog}=ui;
  const actions={pause:'Приостановить выдачу',resume:'Возобновить выдачу',new_code:'Выпустить новый код'};
  const types={brewery:'Пивоварня',venue:'Заведение'};

  function endpoint(event,campaign) {
    return '/work/events/'+event.id+'/campaigns'+(campaign?'/'+campaign.id:'');
  }

  async function open(event) {
    const body=layout('stack-sm',message('Загружаем кампании…'));
    showAction('Кампании партнёров',()=>body);
    try {
      const {items}=await api(endpoint(event));
      const rows=items.map(campaign=>layout('record',layout('stack-sm',element('strong',{text:campaign.title}),
        message([campaign.partnerName,campaign.itemName].filter(Boolean).join(' · ')),
        message('Участие подтверждено: '+campaign.confirmed+' · Выдано: '+campaign.issued+' из '+campaign.supply,'muted small'),
        message(event.published?(campaign.enabled?'Выдача по расписанию':'Выдача приостановлена'):'Мероприятие закрыто','muted small')),
        layout('toolbar',event.published&&button('Подтвердить участие',()=>attendance(event,campaign)),
          (campaign.enabled||event.published)&&button(actions[campaign.enabled?'pause':'resume'],()=>change(event,campaign,campaign.enabled?'pause':'resume')),
          button(actions.new_code,()=>change(event,campaign,'new_code')))));
      body.replaceChildren(...(rows.length?rows:[message('Кампаний пока нет.')]),
        event.published?button('Создать кампанию',()=>create(event),'primary'):message('Для выдачи наград опубликуйте мероприятие.'));
    } catch(error) { body.replaceChildren(message(error.message,'notice error','alert')); }
  }

  function displayCode(event,code) {
    const input=element('input',{attrs:{readonly:'','aria-label':'Код награды',value:code}});
    const result=message('','muted small','status');
    showAction('Код награды',()=>layout('stack-sm',message('Передайте код участникам. Сохраните его сейчас или выпустите новый в кампании.'),
      element('label',{text:'Код для ввода в приложении'},input),
      layout('toolbar',button('Скопировать',async()=>{
        try { await navigator.clipboard.writeText(code); result.textContent='Код скопирован.'; }
        catch { input.focus(); input.select(); result.textContent='Код выделен. Скопируйте его с клавиатуры.'; }
      },'primary'),button('К кампаниям',()=>open(event))),result));
  }

  function create(event) {
    const id=crypto.randomUUID();
    const title=field(['title','Название кампании','required']);
    const type=field(['partnerType','Тип партнёра','select',types],event.venueId?'venue':'brewery');
    const partnerBox=layout('stack-sm');
    let partner;
    function showPartners() {
      const key=type.get();
      partner=key==='venue'?lookup('partnerId','Заведение-партнёр','venues',event.venueId,event.venueName):
        lookup('partnerId','Пивоварня-партнёр','breweries',event.breweryId,event.breweryName);
      partnerBox.replaceChildren(partner.node);
    }
    type.node.addEventListener('change',showPartners);
    showPartners();
    const item=lookup('itemId','Коллекционный предмет','campaign-items',null,null);
    const starts=field(['startsAt','Начало выдачи','datetimeRequired'],event.startsAt);
    const ends=field(['endsAt','Окончание выдачи','datetimeRequired'],event.endsAt);
    const supply=field(['supply','Сколько наград выдать','number'],50);
    const reason=field(['reason','Основание','required']);
    showAction('Создать кампанию',()=>form([title.node,type.node,partnerBox,item.node,starts.node,ends.node,supply.node,reason.node],()=>{
      if(!Number.isInteger(supply.get())||supply.get()<1||supply.get()>100000) throw new Error('Укажите от 1 до 100 000 наград');
      const body={id,title:title.get(),partnerType:type.get(),partnerId:partner.get(),itemId:item.get(),
        startsAt:starts.get(),endsAt:ends.get(),supply:supply.get(),reason:reason.get()};
      showAction('Подтвердить кампанию',()=>proofForm('Каждому подтверждённому участнику доступна одна награда в установленной партии.',
        'Создать кампанию',async proof=>{
          const {code}=await api(endpoint(event),{method:'POST',body:{...body,...proof}});
          displayCode(event,code);
        }));
    },'Продолжить'));
  }

  function attendance(event,campaign) {
    const user=lookup('userId','Участник','users',null,null);
    const reason=field(['reason','Как подтверждено участие','required']);
    showAction('Подтвердить участие',()=>form([user.node,reason.node],()=>{
      const body={userId:user.get(),reason:reason.get()};
      showAction('Подтвердить участие',()=>proofForm('Проверьте, что человек участвовал в мероприятии.',
        'Подтвердить участие',async proof=>{
          await api(endpoint(event,campaign)+'/attendance',{method:'PUT',body:{...body,...proof}});
          await open(event);
        }));
    },'Продолжить'));
  }

  function change(event,campaign,action) {
    const reason=field(['reason','Причина','required']);
    const descriptions={pause:'Новые награды временно станут недоступны. Выданные предметы сохранятся.',
      resume:'Подтверждённые участники снова смогут получить награду в выбранный период.',
      new_code:'Действующий код будет заменён. Выданные предметы сохранятся.'};
    const panel=proofForm(descriptions[action],actions[action],async proof=>{
      if(!reason.get()) throw new Error('Укажите причину');
      const result=await api(endpoint(event,campaign),{method:'PUT',body:{...proof,version:campaign.version,action,reason:reason.get()}});
      if(result.code) displayCode(event,result.code);
      else if(actionDialog.open) await open(event);
    });
    panel.prepend(reason.node);
    showAction(actions[action],()=>panel);
  }
  return {open};
}
