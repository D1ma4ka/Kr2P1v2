const categories={
  friendships:'Социальная · подтверждённые дружбы',
  breweries:'Исследовательская · разные пивоварни в дневнике',
  collection:'Коллекционная · разные предметы питомца',
  anniversary:'Памятная · дни с регистрации',
  partner_redemption:'Партнёрская · получение награды кампании',
  contributions:'За вклад · принятые предложения и исправления',
};
const types={friendships:'social',breweries:'exploration',collection:'collection',
  anniversary:'memorial',partner_redemption:'partner',contributions:'catalog'};
const rarities={common:'Обычная',uncommon:'Необычная',rare:'Редкая',epic:'Эпическая',legendary:'Легендарная',exclusive:'Эксклюзивная'};

export function badgeRuleTools(ui,{field,form}) {
  const {element,layout,button,message,card,api,proofForm,showAction,actionDialog,render}=ui;
  const fieldsFor=(data)=>[
    ['title','Название','required'],['description','Описание','memoRequired'],
    ['condition','Категория и условие','select',categories],['target','Порог получения','number'],
    ['partnerRewardId','Кампания','lookupOptional','badge-rewards'],
    ['startsAt','Начало действия (время браузера)','datetimeRequired'],['endsAt','Окончание действия (время браузера)','datetimeRequired'],
    ['rarity','Редкость','select',rarities],['hidden','Скрыть до получения','checkbox'],['active','Опубликовать медаль','checkbox'],
  ].map(definition=>{
    const key=definition[0];
    return [key,field(definition,key==='partnerRewardId'?{id:data[key],title:data.partnerRewardName}:data[key])];
  });

  function edit(data={}) {
    const id=data.id??crypto.randomUUID();
    const initial={condition:'friendships',target:1,hidden:false,active:false,startsAt:new Date().toISOString(),
      endsAt:new Date(Date.now()+30*86400_000).toISOString(),...data};
    const fields=fieldsFor(initial);
    const controls=Object.fromEntries(fields);
    const previewCount=field(['count','Количество в пробном примере','number'],initial.target);
    const previewTime=field(['date','Дата пробного примера (время браузера)','datetimeRequired'],initial.startsAt);
    const partner=controls.partnerRewardId.node;
    const condition=controls.condition.node.querySelector('select');
    const showPartner=()=>{partner.hidden=condition.value!=='partner_redemption';};
    condition.addEventListener('change',showPartner);
    showPartner();
    const editor=form([...fields.map(([,control])=>control.node),element('details',{className:'stack-sm'},
      element('summary',{text:'Пробные значения'}),previewCount.node,previewTime.node)],async()=>{
      const rule=Object.fromEntries(fields.map(([key,control])=>[key,key==='partnerRewardId'&&partner.hidden?null:control.get()]));
      rule.category=types[rule.condition];
      rule.version=data.version??0;
      if(rule.target===null) throw new Error('Заполните порог получения');
      const check=await api('/work/badges/preview',{method:'POST',body:{
        rule:{...rule,active:true},count:previewCount.get()??0,at:previewTime.get(),
      }});
      const info=card(rule.title,undefined,message(rule.description),message(categories[rule.condition]+' · '+rarities[rule.rarity]),
        message(check.available?(check.awarded?'Медаль будет получена.':'Условие пока не выполнено.'):
          'Дата находится за пределами периода действия.'),message('Прогресс в примере · '+check.progress+' из '+rule.target));
      const save=proofForm(rule.active?'После подтверждения правило будет действовать в текущем окружении.':
        'Медаль сохранится в черновиках.','Подтвердить',async proof=>{
        await api('/work/badges/'+id+'/rule',{method:'PUT',body:{...rule,...proof}});
        actionDialog.close();
        if(location.hash==='#badges/'+id) await render('Медаль сохранена.');
        else location.hash='#badges/'+id;
      });
      showAction('Предпросмотр медали',()=>layout('stack-sm',info,button('Вернуться к настройкам',showEditor),save));
    },'Предпросмотр');
    function showEditor() {showAction(data.id?'Изменить правило':'Медаль по правилу',()=>editor);}
    showEditor();
  }

  function properties(data) {
    return [
      ['Название',data.title],['Описание',data.description],['Условие',categories[data.condition]],
      ['Порог получения',data.target],['Редкость',rarities[data.rarity]],['Кампания',data.partnerRewardName],
      ['Скрыта до получения',data.hidden?'Да':'Нет'],['Опубликована',data.active?'Да':'Нет'],
    ];
  }
  return {edit,properties};
}
