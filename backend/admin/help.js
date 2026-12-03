const statuses={reviewing:'На рассмотрении',accepted:'Принято',planned:'Запланировано',
  working:'В разработке',completed:'Реализовано',rejected:'Отклонено'};
const destinations={'':'Без перехода',home:'Главная',settings:'Настройки',profile:'Профиль',diary:'Дневник',
  newCheckin:'Новый чекин',catalog:'Каталог',scanner:'Сканер',collections:'Подборки',social:'Лента',
  places:'Карта и заведения',pets:'Питомцы',badges:'Медали',support:'Обратная связь'};

export function helpTools({element,layout,button,message,card,api,proofForm,showAction,actionDialog}) {
  function field(label, value, options={}) {
    const input=element(options.rows?'textarea':'input',{attrs:{'aria-label':label,...options}});
    input.value=value??'';
    return input;
  }
  function select(label, options, value) {
    const input=element('select',{attrs:{'aria-label':label}},...Object.entries(options)
      .map(([key,title])=>element('option',{text:title,attrs:{value:key}})));
    if(value!==undefined) input.value=value;
    return input;
  }
  function labeled(title,input) {
    return element('label',{},element('span',{text:title}),input);
  }
  function checkbox(title,checked) {
    const input=field(title,'',{type:'checkbox'});
    input.checked=checked;
    return input;
  }
  function confirm(title,url,method,details,reload) {
    showAction(title,()=>proofForm('Подтвердите изменение учётными данными Admin.','Сохранить',async proof=>{
      await api(url,{method,body:{...proof,...details}});
      actionDialog.close();
      await reload();
    }));
  }
  function categoryEditor(item,reload) {
    const id=field('Код категории',item.id,{maxlength:40,required:''});
    id.readOnly=!!item.id;
    const title=field('Название категории',item.title,{maxlength:100,required:''});
    showAction(item.id?'Изменить категорию':'Создать категорию',()=>layout('stack-sm',
      labeled('Код латиницей',id),labeled('Название',title),button('Продолжить',()=>{
        confirm('Подтвердить категорию','/help/categories/'+encodeURIComponent(id.value.trim()),'PUT',
          {title:title.value.trim(),version:item.version??0},reload);
      })));
  }
  function articleEditor(item,categories,reload) {
    const id=field('Код статьи',item.id,{maxlength:40,required:''});
    id.readOnly=!!item.id;
    const title=field('Вопрос',item.title,{maxlength:160,required:''});
    const body=field('Ответ',item.body,{rows:7,maxlength:6000,required:''});
    const category=select('Категория',categories,item.category);
    const destination=select('Переход в приложении',destinations,item.destination??'');
    const popular=checkbox('Показывать среди популярных',!!item.popular);
    const published=checkbox('Опубликовать',!!item.published);
    showAction(item.id?'Изменить статью':'Создать статью',()=>layout('stack-sm',
      labeled('Код латиницей',id),labeled('Категория',category),labeled('Вопрос',title),labeled('Ответ',body),
      labeled('Переход в приложении',destination),labeled('Показывать среди популярных',popular),labeled('Опубликовать',published),
      button('Продолжить',()=>confirm('Подтвердить статью','/help/articles/'+encodeURIComponent(id.value.trim()),'PUT',{
        version:item.version??0,title:title.value.trim(),body:body.value.trim(),category:category.value,
        destination:destination.value||null,popular:popular.checked,published:published.checked,
      },reload))));
  }
  function inspectIdea(item,reload) {
    const status=select('Статус',statuses,item.status);
    const officialReply=field('Официальный ответ',item.officialReply,{rows:4,maxlength:2000});
    const published=checkbox('Опубликовать',item.published);
    const target=field('Идентификатор опубликованной идеи',null,{maxlength:36});
    showAction(item.title,()=>layout('stack-sm',
      message(item.description),message('Идентификатор · '+item.id),
      item.hasImage&&element('img',{attrs:{src:'/admin/api/help/ideas/'+item.id+'/image',alt:'Вложение предложения',class:'review-image'}}),
      ...(item.mergedInto?[message('Объединено с '+item.mergedInto)]:[
        labeled('Статус',status),labeled('Официальный ответ',officialReply),labeled('Опубликовать',published),
        button('Изменить предложение',()=>confirm('Подтвердить решение','/help/ideas/'+item.id,'PUT',{
          version:item.version,status:status.value,officialReply:officialReply.value.trim()||null,published:published.checked,
        },reload)),
        labeled('Идентификатор опубликованной идеи',target),
        button('Объединить предложения',()=>confirm('Подтвердить объединение','/help/ideas/'+item.id+'/merge','POST',{
          version:item.version,targetId:target.value.trim(),
        },reload)),
      ])));
  }
  async function page(container,latest,signal) {
    const panel=layout('stack-sm');
    const sort=select('Сортировка предложений',{new:'Сначала новые',popular:'Сначала популярные'},'new');
    const query=field('Поиск по статьям',null,{type:'search',placeholder:'Поиск по статьям'});
    let tab='faq',generation=0;
    container.replaceChildren(card('Справка и предложения',undefined,
      layout('toolbar',button('Статьи и категории',()=>switchTab('faq')),button('Предложения',()=>switchTab('ideas'))),
      panel));
    async function switchTab(value) {
      tab=value;
      await load();
    }
    async function load() {
      const expected=++generation;
      const isFaq=tab==='faq';
      panel.replaceChildren(message('Загружаем…'));
      try {
        const data=await api(isFaq?'/help/faq':'/help/ideas?sort='+sort.value,{signal});
        if(!latest()||generation!==expected) return;
        if(!isFaq) {
          sort.onchange=load;
          panel.replaceChildren(sort,...data.items.map(item=>card(item.title,button('Рассмотреть',()=>inspectIdea(item,load)),
            message(statuses[item.status]+' · '+item.votes+' голосов · '+new Date(item.createdAt).toLocaleDateString('ru-RU')+
              (item.published?' · Опубликовано':' · Скрыто')))));
          if(!data.items.length) panel.append(message('Предложений пока нет.'));
          return;
        }
        const categoryTitles=Object.fromEntries(data.categories.map(({id,title})=>[id,title]));
        const articles=layout('stack-sm');
        function renderArticles() {
          const term=query.value.trim().toLocaleLowerCase('ru-RU');
          articles.replaceChildren(...data.articles.filter(item=>(item.title+' '+item.body).toLocaleLowerCase('ru-RU').includes(term))
            .map(item=>card(item.title,button('Изменить статью',()=>articleEditor(item,categoryTitles,load)),
              message(categoryTitles[item.category]+(item.published?' · Опубликовано':' · Скрыто')))));
          if(!articles.childElementCount) articles.append(message('Статьи не найдены.'));
        }
        query.oninput=renderArticles;
        renderArticles();
        panel.replaceChildren(card('Категории',button('Создать категорию',()=>categoryEditor({},load)),
          layout('toolbar',...data.categories.map(item=>button(item.title,()=>categoryEditor(item,load))))),
        card('Статьи FAQ',button('Создать статью',()=>articleEditor({},categoryTitles,load)),query,articles));
      } catch(error) {
        if(latest()&&generation===expected&&error.name!=='AbortError') panel.replaceChildren(message(error.message,'notice error','alert'));
      }
    }
    await load();
  }
  return {page};
}
