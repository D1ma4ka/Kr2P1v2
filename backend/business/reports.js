const status={queued:'В очереди',sending:'Отправляется',sent:'Отправлен',failed:'Ошибка отправки',
  skipped:'Пропущен',uncertain:'Проверить доставку'};
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const shown=value=>value==null?'Нет данных':number.format(value);

export async function reportPanel(ui,org,panel) {
  const {el,row,stack,card,heading,text,button,choice,input,field,api,action,form,notify,orgUrl}=ui;
  const path=orgUrl(org,'/reports');
  const currentDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format();
  const start=new Date(Date.parse(currentDay+'T00:00:00Z')-6*86_400_000);
  const from=input({type:'date',required:true,value:start.toISOString().slice(0,10)});
  const to=input({type:'date',required:true,value:currentDay});
  const content=stack();
  const allowed=org.role!=='editor';
  function filters() {return new URLSearchParams({from:from.value,to:to.value}).toString();}
  function exports(query) {
    return allowed&&row(...['PDF','CSV'].map(format=>el('a',{className:'link-button',text:'Скачать '+format,
      href:'/business/api'+path+'.'+format.toLowerCase()+'?'+query})));
  }
  async function load() {
    const query=filters();
    const data=await api(path+'?'+query);
    const table=el('table',{},
      el('thead',{},el('tr',{},...['Показатель','Текущий период','Предыдущий период'].map(label=>el('th',{text:label,scope:'col'})))),
      el('tbody',{},data.metrics.map(item=>el('tr',{},el('th',{text:item.label,scope:'row'}),
        el('td',{text:shown(item.value)}),el('td',{text:shown(item.previous)})))));
    content.replaceChildren(text('Сравнение с периодом '+data.previous.from+' — '+data.previous.to,'muted'),
      el('div',{className:'table-wrap'},table),exports(query),
      card(heading('Популярные позиции'),...(data.popular.length?data.popular.map(item=>row(text(item.name),text(shown(item.count)))):
        [text('Нет данных','muted')]),data.menuCoverage&&text('Учёт просмотров меню начат '+data.menuCoverage,'muted')));
  }
  const preferences=stack();
  async function subscription() {
    if(!allowed) return;
    const {selected,history}=await api(path+'/preferences');
    const on=input({type:'checkbox',checked:selected.enabled});
    const cadence=choice({weekly:'Еженедельно, по понедельникам',monthly:'Ежемесячно, в первый день'},selected.cadence);
    const time=input({type:'time',required:true,value:selected.sendTime});
    const zone=input({value:selected.timezone,maxLength:100,required:true});
    const fields=[field('Присылать отчёт на подтверждённую почту',on),
      row(field('Периодичность',cadence),field('Время отправки',time),field('Часовой пояс',zone))];
    preferences.replaceChildren(card(heading('Доставка отчёта'),
      form(fields,'Сохранить доставку',async()=>{
        await api(path+'/preferences','PUT',{version:selected.version,enabled:on.checked,cadence:cadence.value,
          sendTime:time.value.slice(0,5),timezone:zone.value.trim()});
        notify('Настройки доставки сохранены');
        await subscription();
      }),selected.nextSendAt&&text('Следующая отправка '+new Intl.DateTimeFormat('ru-RU',{timeZone:selected.timezone,
        dateStyle:'short',timeStyle:'short'}).format(new Date(selected.nextSendAt)),'muted'),
      ...history.map(item=>text(item.from+' — '+item.to+' · '+status[item.state],'muted'))));
  }
  panel.replaceChildren(heading('Отчёты бизнеса'),
    form([row(field('Период с',from),field('Период по',to))],'Сформировать отчёт',load),
    content,preferences);
  await Promise.all([load(),subscription()]);
}
