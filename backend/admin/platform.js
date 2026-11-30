const controlLabels={social:'Социальные функции',pets:'Питомцы',nearby:'Находки рядом'};
const audienceLabels={all:'Все пользователи',verified:'С подтверждённой почтой',recent:'Зарегистрировались за последние 7 дней'};
const noticeStates={draft:'Черновик',published:'Опубликовано',cancelled:'Отменено'};
const analyticsLabels={dau:'Активные за день',wau:'Активные за 7 дней',mau:'Активные за 30 дней',
 comments:'Комментарии',reactions:'Реакции',subscriptions:'Действующие новые подписки'};
const funnelLabels={registered:'Зарегистрировались',verified:'Подтвердили почту',engaged:'Совершили первое полезное действие'};
const number=new Intl.NumberFormat('ru-RU');

export function platformTools(ui,{field,form}) {
  const {element,layout,button,message,card,api,proofForm,showAction,actionDialog,session,render}=ui;
  const timestamp=date=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session().timezone}).format(new Date(date));

  function confirmation(title,description,send) {
    const reason=element('textarea',{attrs:{'aria-label':'Причина',required:'',maxlength:1000}});
    const body=proofForm(description,title,async proof=>{
      if(!reason.value.trim()) throw new Error('Укажите причину');
      await send(proof,reason.value.trim());
      actionDialog.close();
      await render('Настройки сохранены.');
    });
    body.prepend(element('label',{text:'Причина изменения'},reason));
    showAction(title,()=>body);
  }

  async function settings(container,latest,signal) {
    container.append(message('Загружаем настройки…'));
    const {items}=await api('/settings',{signal});
    if (!latest()) return;
    const [current,...history]=items;
    const labels=Object.entries(controlLabels);
    const desc=layout('checks',labels.map(([name,label])=>layout('check-row',
      element('span',{text:label}),element('strong',{text:current[name]?'Доступно':'Выключено'}))));
    const versions=layout('checks',
      layout('check-row',element('span',{text:'Минимальная версия'}),element('strong',{text:current.minimum||'Любая'})),
      layout('check-row',element('span',{text:'Рекомендуемая версия'}),element('strong',{text:current.recommended||'Не задана'})));
    container.replaceChildren(card('Доступность функций',button('Изменить настройки',edit,'primary'),desc),
      card('Версии приложения',undefined,versions),
      card('История настроек',undefined,...(history.length?history.map(entry=>layout('check-row',
        element('span',{text:'Версия '+entry.version+' · '+timestamp(entry.createdAt)}),
        button('Восстановить',()=>confirmation('Восстановить настройки',
          'Настройки версии '+entry.version+' снова будут действовать в окружении «'+session().environment.label+'».',
          (proof,reason)=>api('/settings',{method:'POST',body:{...proof,reason,version:current.version,settings:{undoTo:entry.version}}})))))
        :[message('Предыдущих версий пока нет.')])));
    function edit() {
      const changes=[
        ...labels.map(([id,title])=>[id,title,'checkbox']),
        ['minimum','Номер минимальной версии','number'],['recommended','Номер рекомендуемой версии','number'],
      ].map(def=>[def[0],field(def,current[def[0]])]);
      const panel=form(changes.map(([,control])=>control.node),async()=>{
        const settings=Object.fromEntries(changes.map(([key,control])=>[key,control.get()??0]));
        const description='Настройки вступят в силу в окружении «'+session().environment.label+
          '». Для установленного минимума более ранние клиенты получат просьбу обновиться.';
        confirmation('Применить настройки',description,
          (proof,reason)=>api('/settings',{method:'POST',body:{...proof,reason,version:current.version,settings}}));
      },'Продолжить');
      showAction('Настройки платформы',()=>panel);
    }
  }

  async function announcements(container,latest,signal) {
    container.append(message('Загружаем объявления…'));
    const {items}=await api('/announcements',{signal});
    if(!latest()) return;
    const state=item=>item.state==='published'&&new Date(item.startsAt)>new Date()?'Запланировано':noticeStates[item.state];
    const records=items.map(item=>layout('record',layout('stack-sm',
      element('strong',{text:item.title}),message(state(item)+' · '+timestamp(item.startsAt),'muted small')),
      button('Открыть',()=>edit(item))));
    container.replaceChildren(card('Сообщения в приложении',button('Создать объявление',()=>edit(),'primary'),
      ...(records.length?records:[message('Объявлений пока нет.')])));
    function edit(data={}) {
      const id=data.id??crypto.randomUUID();
      const definitions=[
        ['title','Заголовок','required'],['body','Текст объявления','memoRequired'],
        ['required','Важное системное сообщение','checkbox'],['audience','Кому показать','select',audienceLabels],
        ['state','Состояние','select',noticeStates],['startsAt','Начало показа (время браузера)','datetimeRequired'],
        ['endsAt','Окончание показа (необязательно)','datetime'],
      ];
      const initial={required:false,startsAt:new Date().toISOString(),...data};
      const fields=definitions.map(def=>[def[0],field(def,initial[def[0]])]);
      const editor=form(fields.map(([,input])=>input.node),async()=>{
        const notice=Object.fromEntries(fields.map(([key,input])=>[key,input.get()]));
        const caption=notice.state==='published'?'Подтвердить показ':notice.state==='cancelled'?'Подтвердить отмену':'Сохранить черновик';
        showAction('Предпросмотр объявления',()=>layout('stack-sm',
          card(notice.title,undefined,element('p',{text:notice.body}),message(audienceLabels[notice.audience]+' · '+timestamp(notice.startsAt))),
          proofForm('Изменение сохранится в истории объявлений.',caption,async proof=>{
            await api('/announcements/'+id,{method:'PUT',body:{...notice,...proof,version:data.version??0}});
            actionDialog.close();
            await render('Объявление сохранено.');
          })));
      },'Предпросмотр');
      showAction(data.id?'Открыть объявление':'Создать объявление',()=>editor);
    }
  }

  function csv(rows) {
    const contents=rows.map(row=>row.map(cell=>'"'+String(cell??'').replaceAll('"','""')+'"').join(';')).join('\n');
    const url=URL.createObjectURL(new Blob(['\ufeff',contents],{type:'text/csv;charset=utf-8'}));
    element('a',{attrs:{href:url,download:'krapiva-analytics.csv'}}).click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  async function analytics(target,period,signal,latest) {
    target.replaceChildren(message('Загружаем динамику…'));
    try {
      const data=await api('/analytics/detail?'+new URLSearchParams(period),{signal});
      if (!latest()) return;
      const chart=data.chart;
      const maximum=Math.max(1,...chart.map(day=>day.active));
      const labels=Object.entries(analyticsLabels);
      const measures=layout('metrics',labels.map(([key,label])=>layout('metric',
        element('span',{className:'metric-label',text:label}),
        element('strong',{className:'metric-value',text:number.format(data[key])}))));
      const funnel=layout('checks',Object.entries(funnelLabels).map(([key,label])=>layout('check-row',
        element('span',{text:label}),element('strong',{text:number.format(data.funnel[key])}))));
      const cohorts=data.retention.map(row=>layout('check-row',element('span',{text:'День '+row.day}),
        element('strong',{text:row.eligible?number.format(row.returned/row.eligible*100)+' %':'Мало данных'}),
        message(row.eligible?row.returned+' из '+row.eligible+' пользователей':'Когорта ещё мала','muted small')));
      const comparison=layout('stack-sm');
      const compare=button('Сравнить с предыдущим периодом',async()=>{
        const {from,to}=data.range;
        if(!from) return;
        compare.disabled=true;
        comparison.replaceChildren(message('Сравниваем…'));
        const end=new Date(from+'T00:00:00Z').getTime()-86400_000;
        const span=new Date(to+'T00:00:00Z').getTime()-new Date(from+'T00:00:00Z').getTime();
        const date=value=>new Date(value).toISOString().slice(0,10);
        try {
          const other=await api('/analytics/detail?'+new URLSearchParams({period:'custom',from:date(end-span),to:date(end)}),{signal});
          if (!latest()) return;
          comparison.replaceChildren(...labels.map(([key,label])=>layout('check-row',
            element('span',{text:label}),element('strong',{text:number.format(other[key])+' → '+number.format(data[key])}))));
        } catch(error) {if(latest()) comparison.replaceChildren(message(error.message,'notice error','alert'));}
        finally {compare.disabled=false;}
      });
      const exportButton=button('Скачать CSV',()=>csv([['Показатель','Значение'],
        ...labels.map(([key,label])=>[label,data[key]]),
        ...Object.entries(funnelLabels).map(([key,label])=>[label,data.funnel[key]]),
        ...data.retention.map(row=>['Удержание '+row.day+' день',row.eligible?row.returned/row.eligible:'Нет данных']),
        ...chart.map(row=>['Активные '+row.day,row.active])]));
      target.replaceChildren(card('Активность и социальные функции',layout('toolbar',exportButton,data.range.from&&compare),measures,comparison),
        card('Активность по дням',undefined,...(chart.length?chart.map(row=>layout('analysis-row',
          element('span',{text:row.day.split('-').reverse().join('.')}),
          element('meter',{attrs:{min:0,max:maximum,value:row.active,'aria-label':'Активные '+row.day}}),
          element('span',{text:number.format(row.active)}))):[message('За период нет записей об активности.')])),
        layout('overview-pair',card('От регистрации к первому действию',undefined,funnel),card('Возвращаемость новых пользователей',undefined,cohorts)),
        message('Статистика приглашений появится после подключения их учёта.'));
    } catch(error) {
      if(latest()&&error.name!=='AbortError') target.replaceChildren(message(error.message,'notice error','alert'));
    }
  }
  return {settings,announcements,analytics};
}
