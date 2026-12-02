const periods={today:'Сегодня',yesterday:'Вчера',7:'7 дней',30:'30 дней'};
const statuses={new:'Новая',reviewing:'На рассмотрении',confirmed:'Подтверждена',working:'В работе',
  fixed:'Исправлена',needs_info:'Требуется уточнение',closed:'Закрыта'};
const priorities={low:'Низкий',normal:'Обычный',high:'Высокий',critical:'Критический'};
const kinds={crash:'Сбой',anr:'Зависание',network:'Сеть',operation:'Операция',loading:'Загрузка'};
const categories={account:'Аккаунт',catalog:'Каталог',diary:'Дневник',social:'Лента',pet:'Питомец',other:'Другое'};

export function supportTools(ui) {
  const {element,layout,button,message,card,api,proofForm,showAction,actionDialog,session}=ui;
  const time=value=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session().timezone}).format(new Date(value));
  function select(label, options, value) {
    const input=element('select',{attrs:{'aria-label':label}},...Object.entries(options)
      .map(([key,title])=>element('option',{text:title,attrs:{value:key}})));
    input.value=value;
    return input;
  }
  async function page(container,latest,signal) {
    const panel=layout('stack-sm');
    const period=select('Период',periods,'7');
    const filter=select('Статус',{'':'Все статусы',...statuses},'');
    const search=element('input',{attrs:{type:'search','aria-label':'Поиск по обращениям и сбоям',maxlength:100}});
    let kind='reports', request=0;
    container.replaceChildren(card('Входящие',undefined,
      layout('toolbar',button('Обращения',()=>switchTo('reports')),button('Автоматические отчёты',()=>switchTo('failures'))),
      layout('toolbar',period,filter,search,button('Показать',load)),panel));
    search.addEventListener('keydown',event=>{if(event.key==='Enter') load();});
    function switchTo(value) {kind=value;load();}
    async function load() {
      const expected=++request;
      panel.replaceChildren(message('Загружаем…'));
      const params=new URLSearchParams({period:period.value,q:search.value});
      if(filter.value) params.set('status',filter.value);
      try {
        const {items}=await api('/support/'+kind+'?'+params,{signal});
        if(!latest()||request!==expected) return;
        const diagnostic=kind==='failures';
        const cards=items.map(item=>diagnostic
          ? card(kinds[item.kind]+' · '+item.section,
            button('Открыть',()=>inspect(item,true,load)),
            message(item.occurrences+' событий · '+item.devices+' устройств · '+statuses[item.status]+' · '+priorities[item.priority]))
          : card(item.title,button('Открыть',()=>inspect(item,false,load)),
            message('№ '+item.id.slice(0,8)+' · '+categories[item.category]+' · '+statuses[item.status]+' · '+time(item.createdAt))));
        panel.replaceChildren(...(diagnostic?[button('Скачать технический отчёт',()=>download(items))]:[]),
          ...(cards.length?cards:[message('За этот период данных нет.')]));
      } catch(error) {
        if(latest()&&request===expected&&error.name!=='AbortError') panel.replaceChildren(message(error.message,'notice error','alert'));
      }
    }
    await load();
  }
  function inspect(item,diagnostic,reload) {
    const status=select('Статус',statuses,item.status);
    const priority=select('Приоритет',priorities,item.priority);
    const content=diagnostic?[
      message('Первое событие · '+time(item.firstAt)+' · последнее · '+time(item.lastAt)),
      message(item.occurrences+' событий · '+item.devices+' устройств'),
      message('Версии · '+item.versions.join(', ')),item.exception_type&&message(item.exception_type),
      element('pre',{text:item.frames?.join('\n')??''}),
    ]:[message(item.details),item.diagnostics&&message([
      item.diagnostics.appVersion,'Android '+item.diagnostics.osVersion,item.diagnostics.section,time(item.diagnostics.occurredAt),
    ].join(' · ')),item.hasScreenshot&&element('img',{attrs:{
      src:'/admin/api/support/reports/'+item.id+'/screenshot',alt:'Скриншот обращения',class:'review-image',
    }})];
    showAction(diagnostic?'Сведения о сбое':'Обращение № '+item.id.slice(0,8),()=>layout('stack-sm',...content,
      status,priority,button('Изменить статус и приоритет',()=>{
        const path='/support/'+(diagnostic?'failures/'+item.fingerprint:'reports/'+item.id);
        showAction('Подтвердить изменение',()=>proofForm('Изменение будет видно в истории обращения.','Сохранить',async proof=>{
          await api(path,{method:'PUT',body:{...proof,version:item.version,status:status.value,priority:priority.value}});
          actionDialog.close();
          await reload();
        }));
      })));
  }
  function download(rows) {
    const data=rows.map(({fingerprint,kind,section,exception_type,occurrences,devices,versions,frames,firstAt,lastAt,status,priority})=>
      ({fingerprint,kind,section,exceptionType:exception_type,occurrences,devices,versions,frames,firstAt,lastAt,status,priority}));
    const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,groups:data},null,2)],{type:'application/json'}));
    const a=element('a',{attrs:{href:url,download:'krapiva-diagnostics.json'}});
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return {page};
}
