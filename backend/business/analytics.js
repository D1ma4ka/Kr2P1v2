import {reportPanel} from '/business/reports.js';

const dayLength=86_400_000;
const day=value=>new Date(value).toISOString().slice(0,10);
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format();
function interval(preset) {
  const end=Date.parse(today()+'T00:00:00Z');
  if(preset==='yesterday') return {from:day(end-dayLength),to:day(end-dayLength)};
  return {from:day(end-(Number(preset)-1)*dayLength),to:day(end)};
}

export function analyticsPages(ui) {
  const {el,row,stack,card,text,title,heading,button,choice,input,field,api,action,form,notify,state,orgUrl}=ui;
  const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
  const metric=value=>value==null?'Нет данных':number.format(value);
  const grid=(...children)=>el('div',{className:'grid'},children);
  const blocks=values=>el('div',{className:'grid metrics-grid'},values.map(([label,value])=>
    card(text(label,'muted'),text(metric(value),'metric'))));
  const rows=(items,render,empty='Данных за период нет.')=>items.length?stack(...items.map(render)):text(empty,'muted');
  const details=['Показатель','Этот период','Предыдущий'];
  const dateLabel=value=>new Date(value).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'});
  function table(columns,values) {
    return el('div',{className:'table-wrap'},el('table',{},
      el('thead',{},el('tr',{},columns.map(value=>el('th',{scope:'col',text:value})))),
      el('tbody',{},values.map(([label,...value])=>el('tr',{},el('th',{scope:'row',text:label}),
        value.map(item=>el('td',{text:metric(item)})))))));
  }
  async function get(org,period) {
    return api(orgUrl(org,'/analytics?'+new URLSearchParams(period)));
  }
  function context(data,org) {
    const menu=data.menuStatus?.find(item=>item.state==='published');
    const draft=data.menuStatus?.find(item=>item.state==='draft');
    const menuLabel=menu?(draft&&draft.revision!==menu.revision?'Есть неопубликованные изменения':'Опубликована версия '+menu.revision):'Меню не опубликовано';
    return grid(
      card(heading(org.kind==='venue'?'Популярное в меню':'Популярный ассортимент'),rows(data.popular,item=>row(
        el('strong',{text:item.name}),text(number.format(item.count),'badge')))),
      card(heading('Мероприятия'),text('Активные · '+data.upcomingEvents),text('Подтверждённое участие за период · '+data.eventParticipations),
        org.kind==='venue'&&text(menuLabel,'muted')),
      card(heading('Последние комментарии'),rows(data.comments,item=>stack(el('strong',{text:item.title}),
        text(item.body),text(dateLabel(item.createdAt),'muted')),'Публичных комментариев пока нет.')),
      card(heading('Уведомления и модерация'),rows(data.notices,item=>stack(el('strong',{text:item.title}),
        text(item.decision)),'Нет новых решений.')),
    );
  }
  function planCard(data,includeFree=false) {
    const {plan,trial}=data;
    if(!trial&&!includeFree) return null;
    const active=trial?.status==='active'&&plan.assignmentKind==='trial';
    const notice=active?(trial.endsSoon?'Пробный период заканчивается '+dateLabel(trial.endsAt):'Пробный период действует до '+dateLabel(trial.endsAt)):
      trial?.status==='ended'?'Пробный период завершён досрочно':trial?'Пробный период завершён '+dateLabel(trial.endsAt):null;
    return card(heading('Тариф · '+plan.name),notice&&text(notice,active&&trial.endsSoon?'badge':''),
      active&&text('Начало пробного периода '+dateLabel(trial.startedAt),'muted'),
      text('Публикации: '+(plan.publications?'до '+plan.postsPerDay+' в день':'недоступны')+
        ' · предложения на проверке: до '+plan.pendingProposals+' · экспорт: '+(plan.analyticsExport?'доступен':'недоступен')+
        (state.pos?' · кассовая синхронизация: '+(plan.posSync?'доступна':'недоступна'):''),'muted'));
  }
  async function overview(org,quick) {
    const data=await get(org,interval('7'));
    return stack(row(title(org.name),el('span',{className:'badge',text:'✓ Подтверждена'})),
      text('Данные за последние 7 дней','muted'),planCard(data),quick,
      blocks([['Активные подписчики',data.followers],['Изменение подписок',data.followerChange],
        ['Средняя оценка',data.rating],['Публичные отзывы',data.reviews],['Публичные записи',data.checkins],
        ['Просмотры карточки',data.views]]),
      text('Просмотры учитываются с '+data.viewCoverage+'.','muted'),context(data,org));
  }
  async function analytics() {
    const org=state.org;
    const preset=choice({'1':'Сегодня',yesterday:'Вчера','7':'7 дней','30':'30 дней','90':'90 дней',custom:'Свой период'},'7');
    const initial=interval('7');
    const from=input({type:'date',required:true,value:initial.from,max:today()});
    const to=input({type:'date',required:true,value:initial.to,max:today()});
    const results=stack();
    const load=async()=>refreshResults(await get(org,{from:from.value,to:to.value}));
    preset.addEventListener('change',()=>{
      if(preset.value==='custom') return;
      const next=interval(preset.value);
      from.value=next.from;to.value=next.to;
      void load().catch(error=>notify(error.message,true));
    });
    from.addEventListener('change',()=>{preset.value='custom';});
    to.addEventListener('change',()=>{preset.value='custom';});
    function refreshResults(data) {
      const exportData=org.role!=='editor'&&data.plan.analyticsExport?el('a',{className:'link-button',
        href:'/business/api'+orgUrl(org,'/analytics.csv?'+new URLSearchParams(data.period)),text:'Скачать CSV'}):null;
      results.replaceChildren(
        card(row(heading('Сравнение периодов'),exportData),
          text('Предыдущий период: '+data.previous.from+' — '+data.previous.to+' · время Москвы','muted'),
          table(details,[['Просмотры карточки',data.views,data.previousViews],['Прирост подписок',data.followerChange,data.previousFollowerChange],
            ['Новые публичные записи',data.checkins,data.previousCheckins],['Публичные отзывы',data.reviews,data.previousReviews],
            ['Средняя оценка',data.rating,data.previousRating]]),
          text('Динамика подписок доступна с '+data.followerCoverage+'. В первый день учитываются операции с момента включения.','muted'),
          text('Просмотры учитываются с '+data.viewCoverage+'.','muted')),
        context(data,org),
        grid(card(heading('Динамика аудитории'),table(['Дата','Подписались','Отписались'],data.followerDays.map(item=>[
          item.day,item.followed,item.unfollowed])),!data.followerDays.length&&text('За период нет зарегистрированных изменений.','muted')),
          card(heading('Распределение оценок'),table(['Оценка','Записей'],data.ratings.map(item=>[metric(item.rating),item.count]))),
          org.kind==='brewery'&&card(heading('Популярные стили'),table(['Стиль','Записей'],data.styles.map(item=>[item.name,item.count]))),
          org.kind==='brewery'&&card(heading('Динамика отзывов'),table(['Дата','Отзывов'],data.reviewDays.map(item=>[item.day,item.reviews])))),
        planCard(data,true));
    }
    await load();
    const reports=card();
    reports.hidden=true;
    return stack(title('Аналитика'),card(form([row(field('Период',preset),field('С даты',from),field('По дату',to))],
      'Показать',load),state.reports&&button('Отчёты и доставка',action(async()=>{
        if(!reports.hidden) {reports.hidden=true;return;}
        await reportPanel(ui,org,reports);
        reports.hidden=false;
        reports.scrollIntoView({block:'nearest'});
      }))),reports,results);
  }
  return {analytics,overview};
}
