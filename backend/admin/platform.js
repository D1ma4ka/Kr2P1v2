const controlLabels={social:'Социальные функции',pets:'Питомцы',nearby:'Находки рядом'};
const actionLabels={catalogSubmissions:'Новые предложения и исправления каталога',shopSales:'Новые покупки в магазине питомцев',
 comments:'Новые комментарии',companionInvites:'Новые отметки друзей',organizationFollows:'Новые подписки на организации',
 tasteCompatibility:'Сравнение вкусов друзей',experienceTraining:'Знакомство и подсказки в приложении',homeWidgets:'Персональные домашние виджеты Android',petExpressions:'Настроение и фразы питомцев',customerSupport:'Обратная связь и диагностика',helpCenter:'Справочный центр и предложения',businessMenuQr:'Конструктор QR-меню',businessTv:'KraPiva TV',businessMenuImport:'Импорт меню CSV и XLSX',businessNetworks:'Сети заведений',businessScheduling:'Планировщик публикаций бизнеса',businessMenuDesign:'Оформление меню и TV',businessReports:'Отчёты и просмотры меню бизнеса',businessTrials:'Пробные бизнес-тарифы',businessPos:'Синхронизация меню с кассами'};
const audienceLabels={all:'Все пользователи',verified:'С подтверждённой почтой',recent:'Зарегистрировались за последние 7 дней'};
const releaseTypes={optional:'Необязательное',recommended:'Рекомендуемое',required:'Обязательное'};
const releasePackages={'ru.krapiva.app':'Основное приложение','ru.krapiva.app.debug':'Проверочная сборка',
 'ru.krapiva.app.staging':'Стендовая сборка'};
const noticeStates={draft:'Черновик',published:'Опубликовано',cancelled:'Отменено'};
const noticeKinds={custom:'Своё объявление',maintenance:'Технические работы',release:'Обновление приложения',
 rules:'Изменение правил сообщества',feature:'Новая возможность',event:'Событие KraPiva'};
const noticeTemplates={
 maintenance:'Укажите время начала и окончания работ и какие разделы будут недоступны.',
 release:'Кратко опишите изменения и где можно получить обновление.',
 rules:'Укажите, какие правила изменились и когда они вступят в силу.',
 feature:'Опишите, где найти новую возможность и как ей пользоваться.',
 event:'Укажите дату, место и условия участия.',
};
const analyticsLabels={dau:'Активные за день',wau:'Активные за 7 дней',mau:'Активные за 30 дней',
 returning:'Возвращались в разные дни',comments:'Комментарии',reactions:'Реакции',subscriptions:'Действующие новые подписки'};
const funnelLabels={registered:'Зарегистрировались',verified:'Подтвердили почту',engaged:'Совершили первое полезное действие'};
const socialRateLabel='Социальные действия, отклонённые по лимиту частоты';
const invitationLabels={invitations:'Выданные ссылки-приглашения',invited:'Подтверждённые регистрации по приглашению'};
const invitationRows=social=>Object.entries(invitationLabels).map(([key,label])=>[label,social[key]]);
const sectionLabels={home:'Главная',catalog:'Каталог',diary:'Дневник',social:'Лента',pets:'Питомцы',profile:'Профиль',venues:'Заведения',badges:'Достижения'};
export const apiMetricLabels={api_home:'Главная',api_catalog:'Каталог',api_barcode:'Штрихкоды',api_diary:'Дневник',
 api_social:'Лента',api_places:'Места рядом',api_pets:'Питомцы',api_shop:'Магазин'};
const number=new Intl.NumberFormat('ru-RU');

export function downloadCsv(rows,filename) {
  const cells=rows.map(row=>row.map(cell=>{
    const text=String(cell??'');
    const safe=typeof cell==='string'&&/^\s*[=+@-]/.test(text)?"'"+text:text;
    return '"'+safe.replaceAll('"','""')+'"';
  }).join(';')).join('\n');
  const url=URL.createObjectURL(new Blob(['\ufeff',cells],{type:'text/csv;charset=utf-8'}));
  const download=document.createElement('a');
  download.href=url;
  download.download=filename;
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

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

  async function posStatus() {
    const panel=layout('stack-sm',message('Загружаем состояние…'));
    showAction('Состояние кассовых интеграций',()=>panel);
    try {
      const {items}=await api('/business/pos-status');
      const labels={file:'Файл CSV/XLSX',fixture:'Тестовый адаптер',iiko:'iiko',rkeeper:'r_keeper',quickresto:'Quick Resto'};
      panel.replaceChildren(...items.map(item=>layout('stack-sm',
        element('h3',{text:labels[item.provider]??item.provider}),
        message((item.enabled?'Подключены':'Отключены')+' · '+item.integrations+' · сохранено за 30 дней: '+
          item.applied+' · конфликтов: '+item.conflicts),
        item.latestRun&&message('Последнее действие · '+timestamp(item.latestRun)))));
      if(!items.length) panel.append(message('Активных и сохранённых подключений пока нет.'));
    } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
  }
  async function reportStatus() {
    const panel=layout('stack-sm',message('Загружаем состояние…'));
    showAction('Доставка отчётов бизнеса',()=>panel);
    try {
      const status=await api('/business/report-operations');
      const labels={queued:'В очереди',sending:'Отправляются',sent:'Отправлены',failed:'Ошибки',
        skipped:'Пропущены',uncertain:'Требуют проверки'};
      panel.replaceChildren(message('Включённых подписок · '+status.enabled),
        message(status.job?'Последний запуск · '+timestamp(status.job.finishedAt)+' · '+(status.job.result==='success'?'выполнен':'ошибка'):
          'Фоновая обработка пока не запускалась.'),
        ...status.deliveries.map(item=>message((labels[item.state]??item.state)+' · '+item.count)));
    } catch(error) {panel.replaceChildren(message(error.message,'notice error','alert'));}
  }
  async function settings(container,latest,signal) {
    container.append(message('Загружаем настройки…'));
    const {items}=await api('/settings',{signal});
    if (!latest()) return;
    const [current,...history]=items;
    const labels=Object.entries(controlLabels);
    const optional=Object.entries(actionLabels);
    const desc=layout('checks',labels.map(([name,label])=>layout('check-row',
      element('span',{text:label}),element('strong',{text:current[name]?'Доступно':'Выключено'}))));
    const versions=layout('checks',
      layout('check-row',element('span',{text:'Минимальная версия'}),element('strong',{text:current.minimum||'Любая'})),
      layout('check-row',element('span',{text:'Рекомендуемая версия'}),element('strong',{text:current.recommended||'Не задана'})));
    const actions=element('details',{className:'stack-sm'},element('summary',{text:'Отдельные действия'}),
      layout('checks',optional.map(([name,label])=>layout('check-row',message(label),
        element('strong',{text:current[name]?'Доступно':'Приостановлено'})))));
    actions.open=optional.some(([key])=>!current[key]);
    const release=current.androidUpdate;
    const releaseSummary=release?layout('checks',
      layout('check-row',message('Выпуск Android'),element('strong',{text:release.versionName+' · '+release.build})),
      layout('check-row',message('Тип обновления'),element('strong',{text:releaseTypes[release.type]})),
      layout('check-row',message('Дата публикации'),element('strong',{text:timestamp(release.publishedAt)}))):
      message('Сведения о выпуске Android пока не заданы.');
    container.replaceChildren(card('Доступность функций',button('Изменить настройки',edit,'primary'),desc,actions),
      card('Версии приложения',button('Настроить Android-выпуск',editRelease),versions,releaseSummary),
      card('Отчёты бизнеса',button('Состояние доставки',reportStatus),message('Настройка доступности находится среди отдельных действий.')),
      card('Кассовые интеграции',button('Состояние синхронизаций',posStatus)),
      card('История настроек',undefined,...(history.length?history.map(entry=>layout('check-row',
        element('span',{text:'Версия '+entry.version+' · '+timestamp(entry.createdAt)}),
        button('Восстановить',()=>confirmation('Восстановить настройки',
          'Настройки версии '+entry.version+' снова будут действовать в окружении «'+session().environment.label+'».',
          (proof,reason)=>api('/settings',{method:'POST',body:{...proof,reason,version:current.version,settings:{undoTo:entry.version}}})))))
        :[message('Предыдущих версий пока нет.')])));
    function editRelease() {
      const currentRelease=release??{minimumSdk:26,type:'optional',packageName:'ru.krapiva.app'};
      const definitions=[
        ['versionName','Актуальная версия','required'],['build','Номер сборки выпуска','number'],
        ['minimumName','Имя минимальной версии','text'],['minimum','Номер минимальной сборки','number'],
        ['recommendedName','Имя рекомендуемой версии','text'],['recommended','Номер рекомендуемой сборки','number'],
        ['type','Тип обновления','select',releaseTypes],['packageName','Пакет Android','select',releasePackages],
        ['source','Доверенная ссылка обновления','required'],['publishedAt','Дата публикации по времени браузера','datetimeRequired'],
        ['notes','Что нового','memoRequired'],['minimumSdk','Минимальный API Android','number'],
        ['checksum','SHA-256 APK','text'],['certificate','SHA-256 сертификата подписи','text'],
      ];
      const initial={...currentRelease,minimum:current.minimum,recommended:current.recommended};
      const controls=definitions.map(def=>[def[0],field(def,initial[def[0]])]);
      const platform={social:current.social,pets:current.pets,nearby:current.nearby};
      const save=body=>confirmation('Сохранить выпуск Android',
        'Обязательное обновление применяется только для технической несовместимости или критического исправления.',
        (proof,reason)=>api('/settings',{method:'POST',body:{...proof,reason,version:current.version,settings:body}}));
      const panel=form(controls.map(([,control])=>control.node),()=>{
        const {minimum,recommended,...androidUpdate}=Object.fromEntries(controls.map(([id,control])=>[id,control.get()]));
        save({...platform,minimum:minimum??0,recommended:recommended??0,androidUpdate});
      },'Продолжить');
      if(release) panel.append(button('Снять сведения о выпуске',()=>save({...platform,minimum:current.minimum,
        recommended:current.recommended,androidUpdate:null})));
      showAction('Настроить Android-выпуск',()=>panel);
    }
    function edit() {
      const changes=[
        ...labels.map(([id,title])=>[id,title,'checkbox']),
        ['minimum','Номер минимальной версии','number'],['recommended','Номер рекомендуемой версии','number'],
      ].map(def=>[def[0],field(def,current[def[0]])]);
      const individual=optional.map(([name,title])=>[name,field([name,title,'checkbox'],current[name])]);
      const controls=element('details',{className:'stack-sm'},element('summary',{text:'Отдельные действия'}),
        layout('stack-sm',...individual.map(([,control])=>control.node)));
      const panel=form([...changes.map(([,control])=>control.node),controls],async()=>{
        const settings=Object.fromEntries([...changes,...individual].map(([key,control])=>[key,control.get()??0]));
        const paused=optional.filter(([key])=>current[key]&&!settings[key]).map(([,label])=>label).join(', ');
        const description='Настройки вступят в силу в окружении «'+session().environment.label+
          '». Для установленного минимума более ранние клиенты получат просьбу обновиться.'+
          (paused?' Будут приостановлены следующие действия: '+paused+'. Уже созданные записи и покупки сохранятся.':'');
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
    function state(item) {
      if(item.state!=='published') return noticeStates[item.state];
      if(new Date(item.startsAt)>new Date()) return 'Запланировано';
      return item.endsAt&&new Date(item.endsAt)<=new Date()?'Показ завершён':'Опубликовано';
    }
    const records=items.map(item=>layout('record',layout('stack-sm',
      element('strong',{text:item.title}),message(state(item)+' · '+timestamp(item.startsAt),'muted small')),
      layout('toolbar',button('Открыть',()=>edit(item)),button('История',()=>history(item)))));
    container.replaceChildren(card('Сообщения в приложении',button('Создать объявление',()=>edit(),'primary'),
      ...(records.length?records:[message('Объявлений пока нет.')])));
    async function history(item) {
      const body=layout('stack-sm',message('Загружаем историю…'));
      showAction('История отправки',()=>body);
      try {
        const {items}=await api('/announcements/'+item.id+'/history');
        const versions=items.map(entry=>layout('check-row',
          layout('stack-sm',element('strong',{text:state(entry)}),message(timestamp(entry.createdAt)+(entry.login?' · '+entry.login:''),'muted small')),
          message(entry.count===null?'Выдача не зафиксирована':'Получили в центре уведомлений: '+number.format(entry.count))));
        body.replaceChildren(message('Учитывается выдача каждой версии из центра уведомлений один раз для каждого аккаунта.'),
          ...(versions.length?versions:[message('История пока пуста.')]));
      } catch(error) { body.replaceChildren(message(error.message,'notice error','alert')); }
    }
    function edit(data={}) {
      const id=data.id??crypto.randomUUID();
      const definitions=[
        ['kind','Шаблон','select',noticeKinds],
        ['title','Заголовок','required'],['body','Текст объявления','memoRequired'],
        ['required','Важное системное сообщение','checkbox'],['audience','Кому показать','select',audienceLabels],
        ['state','Состояние','select',noticeStates],['startsAt','Начало показа (время браузера)','datetimeRequired'],
        ['endsAt','Окончание показа (необязательно)','datetime'],
      ];
      const initial={kind:'custom',required:false,startsAt:new Date().toISOString(),...data};
      const fields=Object.fromEntries(definitions.map(def=>[def[0],field(def,initial[def[0]])]));
      const templateHelp=message('','muted small');
      templateHelp.hidden=!noticeTemplates[initial.kind];
      templateHelp.textContent=noticeTemplates[initial.kind]??'';
      let prior=initial.kind;
      fields.kind.node.addEventListener('change',()=>{
        const selected=fields.kind.get();
        const title=fields.title.node.querySelector('input');
        if(selected!=='custom'&&(!title.value.trim()||prior!=='custom'&&title.value===noticeKinds[prior])) title.value=noticeKinds[selected];
        templateHelp.textContent=noticeTemplates[selected]??'';
        templateHelp.hidden=!templateHelp.textContent;
        prior=selected;
      });
      const controls=Object.entries(fields).flatMap(([key,input])=>key==='kind'?[input.node,templateHelp]:[input.node]);
      const editor=form(controls,async()=>{
        const notice=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.get()]));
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

  const display=value=>value===null||value===undefined?'Нет данных':typeof value==='number'?number.format(value):value;
  const rows=values=>layout('checks',values.map(([label,value])=>layout('check-row',
    element('span',{text:label}),element('strong',{text:display(value)}))));
  const entries=list=>list.length?rows(list.map(item=>[item.name,item.value])):message('За выбранный период записей нет.','muted small');

  const share=(count,total)=>total?number.format(count/total*100)+' %':null;
  const catalogRows=catalog=>[
    ['Уникальные активные позиции',catalog.canonical],['Подтверждённые в базе',catalog.verified],
    ['Подтверждённые с неполными полями',catalog.withMissingFields],
    ['Подтверждённые штрихкоды',catalog.barcodes],
    ['Доля позиций со штрихкодом',share(catalog.withBarcodes,catalog.verified)],
    ['Доля позиций с изображением',share(catalog.verified-catalog.missingImages,catalog.verified)],
    ['Пивоварни',catalog.breweries],['Возможные дубли',catalog.duplicateCandidates],
    ['Конфликтующие штрихкоды',catalog.barcodeConflicts],['Предложения на проверке',catalog.pendingProposals],
    ['Отклонённые позиции',catalog.rejected],['Последнее обновление',catalog.lastUpdate?timestamp(catalog.lastUpdate):null],
  ];
  const scanRows=metrics=>[
    ['Поиски штрихкода с камеры',metrics.scanner_camera?.events],
    ['Сканирования с карточкой',metrics.scanner_found?.events],
    ['Сканирования без карточки',metrics.scanner_unmatched?.events],
    ['Некорректные коды с камеры',metrics.scanner_invalid?.events],
  ];

  function summaryCards(data,home=false) {
    const {accounts,catalog,social,pets,moderation,measurements}=data;
    const cohort=data.retention.map(row=>['Удержание на '+row.day+'-й день',row.eligible?number.format(row.returned/row.eligible*100)+' %':null]);
    return layout('overview-pair',
      card('Пользователи',undefined,rows([
        ...(home?[...Object.keys(analyticsLabels).slice(0,4).map(key=>[analyticsLabels[key],data[key]]),...cohort]:[]),
        ['Заблокированы сейчас',accounts.blocked],['Завершено удалений',accounts.erased],
      ])),
      card('Качество каталога',undefined,
        message('Снимок текущей базы. Подтверждение происхождения ведётся в реестре источников.','muted small'),
        rows(home?catalogRows(catalog).slice(0,6):catalogRows(catalog))),
      ...(!home?[
        card('Страны производителей',undefined,entries(catalog.topCountries)),
        card('Стили пива',undefined,entries(catalog.topStyles)),
      ]:[]),
      card('Социальные функции',undefined,rows([
        ...(home?Object.entries(analyticsLabels).slice(4).map(([key,label])=>[label,data[key]]):[]),
        ['Публичные чекины',social.publishedCheckins],['Сохранившиеся новые дружбы',social.friendships],
        ...invitationRows(social),[socialRateLabel,measurements.social_rate_limited?.events],
      ]),social.invitationTrackingSince&&message('Учёт приглашений с '+timestamp(social.invitationTrackingSince)+'.','muted small'),
      message('Срабатывания лимита помогают заметить автоматизированную активность. Причина превышения требует проверки.','muted small')),
      card('Модерация',undefined,rows([
        ['Новые жалобы',moderation.reports],['Новые исправления',moderation.corrections],
        ['Необработанные обращения сейчас',moderation.pending],['Рассмотрено за период',moderation.reviewed],
        ['Среднее время рассмотрения, ч',moderation.meanHours],
      ])),
      card('Питомцы и KrapiCoin',undefined,rows([
        ['Пользователи модуля с учётом по UTC',pets.active],['Начислено KrapiCoin',pets.received],['Списано KrapiCoin',pets.spent],
      ]),element('h3',{text:'Выбор персонажей'}),entries(pets.characters??[])),
      card('Популярные предметы',undefined,element('h3',{text:'Одежда и аксессуары сейчас'}),entries(pets.wear),
        element('h3',{text:'Интерьер сейчас'}),entries(pets.decor),element('h3',{text:'Покупки за период'}),entries(pets.purchases)),
      ...(!home?[
        card('Каталог и сканер',undefined,rows([
          ['Поиски с результатами',measurements.search_found?.events??(measurements.search_empty?0:null)],
          ['Поиски без результатов',measurements.search_empty?.events??(measurements.search_found?0:null)],
          ...scanRows(measurements),
        ])),
        card('Открытия разделов в приложении',undefined,rows(Object.entries(sectionLabels).map(([key,label])=>
          [label,measurements['section_'+key]?.events]))),
        card('Скорость основных запросов',undefined,...Object.entries(apiMetricLabels).filter(([key])=>measurements[key]).map(([key,label])=>{
          const item=measurements[key];
          return layout('check-row',element('span',{text:label}),element('strong',{text:display(item.average)+' мс в среднем'}),
            message(display(item.events)+' запросов · '+display(item.failures)+' ошибок сервера','muted small'));
        }),...(!Object.keys(apiMetricLabels).some(key=>measurements[key])?[message('Измерения ещё не поступили.')]:[])),
      ]:[]));
  }

  async function summary(target,period,signal,latest) {
    target.replaceChildren(message('Загружаем показатели…'));
    try {
      const data=await api('/analytics/detail?'+new URLSearchParams(period),{signal});
      if(latest()) target.replaceChildren(summaryCards(data,true));
    } catch(error) {
      if(latest()&&error.name!=='AbortError') target.replaceChildren(message(error.message,'notice error','alert'));
    }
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
      const exportButton=button('Скачать CSV',()=>downloadCsv([['Показатель','Значение'],
        ...labels.map(([key,label])=>[label,data[key]]),
        ...Object.entries(funnelLabels).map(([key,label])=>[label,data.funnel[key]]),
        ...data.retention.map(row=>['Удержание '+row.day+' день',row.eligible?row.returned/row.eligible:'Нет данных']),
        ['Заблокированы сейчас',data.accounts.blocked],['Завершено удалений',data.accounts.erased],
        ['Публичные чекины',data.social.publishedCheckins],...invitationRows(data.social),
        [socialRateLabel,data.measurements.social_rate_limited?.events],
        ...catalogRows(data.catalog),['Пользователи модуля питомцев',data.pets.active],
        ['Начислено KrapiCoin',data.pets.received],['Списано KrapiCoin',data.pets.spent],
        ['Новые жалобы',data.moderation.reports],['Новые исправления',data.moderation.corrections],
        ['Рассмотрено за период',data.moderation.reviewed],['Среднее время рассмотрения, ч',data.moderation.meanHours],
        ['Поиски с результатами',data.measurements.search_found?.events],
        ['Поиски без результатов',data.measurements.search_empty?.events],
        ...scanRows(data.measurements),
        ...Object.entries(sectionLabels).map(([key,label])=>['Открытия раздела «'+label+'»',data.measurements['section_'+key]?.events]),
        ...Object.entries(apiMetricLabels).filter(([key])=>data.measurements[key]).flatMap(([key,label])=>[
          [label+' · запросы',data.measurements[key].events],[label+' · среднее время, мс',data.measurements[key].average],
          [label+' · ошибки сервера',data.measurements[key].failures]]),
        ...chart.map(row=>['Активные '+row.day,row.active])],'krapiva-analytics.csv'));
      target.replaceChildren(card('Активность и социальные функции',layout('toolbar',exportButton,data.range.from&&compare),measures,comparison),
        card('Активность по дням',undefined,...(chart.length?chart.map(row=>layout('analysis-row',
          element('span',{text:row.day.split('-').reverse().join('.')}),
          element('meter',{attrs:{min:0,max:maximum,value:row.active,'aria-label':'Активные '+row.day}}),
          element('span',{text:number.format(row.active)}))):[message('За период нет записей об активности.')])),
        layout('overview-pair',card('От регистрации к первому действию',undefined,funnel),card('Возвращаемость новых пользователей',undefined,cohorts)),
        summaryCards(data));
    } catch(error) {
      if(latest()&&error.name!=='AbortError') target.replaceChildren(message(error.message,'notice error','alert'));
    }
  }
  return {settings,announcements,analytics,summary};
}
