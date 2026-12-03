import {organizationReview} from './business.js';
import {platformTools} from './platform.js';
import {petShop} from './pet-shop.js';
import {catalogImporter} from './catalog-import.js';
import {badgeRuleTools} from './badge-rules.js';
import {partnerCampaigns} from './partner-campaigns.js';
const catalogFields = [
  ['name','Название','required'],['breweryId','Пивоварня','lookup','breweries'],['styleName','Стиль'],
  ['abv','Крепость, %','decimal'],['ibu','Горечь, IBU','decimal'],['description','Описание','memo'],
  ['packaging','Упаковка'],['volumeMl','Объём, мл','number'],['edition','Издание'],['variant','Вариант'],
  ['barcodes','Штрихкоды, по одному в строке','codes'],['source','Источник сведений','required'],
  ['published','Опубликовать в каталоге','checkbox'],
];
const operatingLabels={unknown:'Не указан',open:'Работает',temporary_closed:'Временно закрыто',closed:'Закрыто'};
const directoryLabels={telegram:'Telegram',vk:'ВКонтакте',youtube:'YouTube',untappd:'Untappd'};
const businessStates={pending:'Ожидает подтверждения',verified:'Подтверждена',rejected:'Отклонена',archived:'В архиве'};
const organizationSections=new Set(['venues','breweries']);
const venueFields = [
  ['name','Название','required'],['type','Тип заведения','select',{bar:'Бар',beer_shop:'Пивной магазин',brewery:'Площадка пивоварни'}],
  ['city','Город','required'],['country','Страна'],['address','Адрес'],['openingHours','Время работы'],
  ['contacts','Контактные данные'],['description','Описание','memo'],['operatingState','Работа заведения','select',operatingLabels],
  ['latitude','Широта','decimal'],['longitude','Долгота','decimal'],
  ['coordinatesSource','Источник координат'],['menuNotice','Примечание к меню'],['source','Источник сведений','required'],
  ['verified','Опубликовать карточку','checkbox'],
];
const breweryFields = [
  ['name','Название','required'],['country','Страна'],['city','Город'],['address','Адрес'],
  ['website','Сайт'],['description','Описание','memo'],['source','Источник сведений','required'],
  ['verified','Подтвердить карточку каталога','checkbox'],
];
const timedFields = [
  ['title','Название','required'],['venueId','Заведение','lookup','venues'],['description','Описание','memoRequired'],
  ['startsAt','Начало (время браузера)','datetimeRequired'],['endsAt','Окончание (время браузера)','datetimeRequired'],
];
const editors = {
  events:{title:'Мероприятие',add:'Добавить мероприятие',fields:[
    ...timedFields.map(definition=>definition[0]==='venueId'?['venueId','Заведение','lookupOptional','venues']:definition),
    ['breweryId','Пивоварня','lookupOptional','breweries'],['organizer','Организатор'],['address','Адрес проведения'],
    ['minimumAge','Возраст от','number'],['availableFrom','Показать с (время браузера)','datetime'],
    ['availableUntil','Показать до (время браузера)','datetime'],
    ['collectionItemId','Коллекционный предмет','lookupOptional','event-items'],['source','Источник сведений','required'],
    ['adminState','Состояние','select',{draft:'Черновик',published:'Опубликовано',cancelled:'Отменено',archived:'Архив'}]]},
  badges:{title:'Медаль за участие',add:'Добавить медаль',fields:[...timedFields,
    ['eventId','Мероприятие (по желанию)','lookupOptional','events'],['active','Доступна участникам','checkbox']]},

  catalog:{title:'Позиция пива', add:'Добавить пиво',fields:catalogFields},
  breweries:{title:'Пивоварня',add:'Добавить пивоварню',fields:breweryFields},
  venues:{title:'Заведение',add:'Добавить заведение',fields:venueFields},
};
const restricted = new Set(['users','reports','corrections','proposals']);
const moderationLabels = {
  'user.hide':'Аккаунт заблокирован','user.restore':'Блокировка снята','user.warn':'Предупреждение',
  'user.restrict_access':'Изменено ограничение входа','user.restrict_publishing':'Изменено ограничение публикаций',
  'user.revoke':'Сеансы завершены','moderation.hide':'Ограничение по жалобе',
  'user.deletion.review':'Рассмотрен запрос удаления',
  'moderation.restore':'Пересмотр жалобы','moderation.dismiss':'Жалоба отклонена','moderation.triage':'Обновлена очередь жалоб',
  'moderation.question':'Отправлен вопрос автору',submitted:'Исправление отправлено',accepted:'Исправление применено',
  rejected:'Исправление отклонено',needs_info:'Отправлен запрос уточнения',clarified:'Автор ответил',restored:'Значение восстановлено',
  'catalog.accept':'Предложение принято','catalog.reject':'Предложение отклонено','catalog.link':'Предложение связано с карточкой',
  'catalog.proposal.submitted':'Предложение отправлено','catalog.proposal.edit':'Автор изменил предложение',
  'catalog.proposal.reopen':'Предложение возвращено на проверку',
};
export const reportPriorityLabels = {low:'Низкий',normal:'Обычный',urgent:'Срочный'};
const correctionLabels = {
  name:'Название', abv:'Крепость', ibu:'Горечь', style:'Стиль', description:'Описание', image:'Фотография',
  logo:'Логотип', gtin:'Штрихкод', packaging:'Упаковка', volume:'Объём',
  address:'Адрес', contacts:'Контакты', website:'Сайт', source:'Источник',
};

export function platformWorkflows(ui) {
  const {element,layout,button,submit,message,link,api,card,proofForm,showAction,actionDialog,session,render} = ui;
  const importer = catalogImporter(ui);
  const shop = petShop(ui,{field,form,lookup});
  const platform = platformTools(ui,{field,form});
  const business = organizationReview(ui,{field,form,lookup});
  const badgeRules=badgeRuleTools(ui,{field,form});
  const campaigns=partnerCampaigns(ui,{field,form,lookup});
  const mayEdit = section => session().editable.includes(section);
  const route = (section,id) => '/work/'+section+'/'+id;

  function field(descriptor,initial) {
    const [name,label,kind,args] = descriptor;
    if (['lookup','lookupOptional'].includes(kind)) return lookup(name,label,args,initial?.id,initial?.title,kind==='lookupOptional');
    const attrs = {name,'aria-label':label};
    let input;
    if (kind === 'select') {
      input = element('select',{attrs},Object.entries(args).map(([value,text])=>element('option',{text,attrs:{value}})));
    } else if (['memo','memoRequired','codes'].includes(kind)) {
      input = element('textarea',{attrs:{...attrs,rows:kind==='codes'?3:4}});
    } else {
      const type = ['number','decimal'].includes(kind) ? 'number' : kind === 'checkbox' ? 'checkbox'
        : kind?.startsWith('datetime') ? 'datetime-local' : 'text';
      input = element('input',{attrs:{...attrs,type,...(kind==='decimal'?{step:'any'}:type==='datetime-local'?{step:'1'}:{})}});

    }
    if (kind === 'required'||kind?.endsWith('Required')) input.required=true;
    if (kind === 'checkbox') input.checked = initial ?? true;
    else if (kind === 'codes') input.value = initial?.join('\n') ?? '';
    else if (kind?.startsWith('datetime')&&initial) {
      const value=new Date(initial);
      input.value=new Date(value.getTime()-value.getTimezoneOffset()*60_000).toISOString().slice(0,19);
    } else if (initial !== null && initial !== undefined && (kind!=='select'||Object.hasOwn(args,initial))) input.value = String(initial);
    const get = () => {
      if (kind === 'checkbox') return input.checked;
      if (kind?.startsWith('datetime')) return input.value ? new Date(input.value).toISOString() : null;
      if (kind === 'codes') return input.value.split(/[\n,;]+/).map(line=>line.trim()).filter(Boolean);
      if (['number','decimal'].includes(kind)) return input.value === '' ? null : +input.value;
      return input.value.trim() || null;
    };
    return {node:element('label',{text:label,className:kind==='checkbox'?'check-field':''},input),get};
  }

  function lookup(name,label,section,initialId,initialTitle,optional=false) {
    const control = element('input',{attrs:{name,autocomplete:'off',placeholder:'Введите часть названия','aria-label':label}});
    const items = layout('lookup-results');
    let id = initialId || '';
    let generation = 0;
    control.value = initialTitle ?? '';
    control.required = !optional;
    control.addEventListener('input',()=>{id=''; control.setCustomValidity(''); items.replaceChildren(); void search();});
    control.addEventListener('focus',()=>{if(!id && !items.childElementCount) void search();});
    async function search() {
      const attempt = ++generation;
      const q = control.value.trim();
      try {
        const path=section==='pet-partners'?'/work/pets/partners':
          ['event-items','badge-rewards','campaign-items'].includes(section)?'/work/'+section:'/sections/'+section;
        const data = await api(path+'?'+new URLSearchParams({q}));
        if (attempt !== generation) return;
        const allowed=section==='events'?['published','scheduled','draft']:
          ['users','event-items','badge-rewards','pet-partners','campaign-items'].includes(section)?['active']:['verified'];
        const choices = data.items.filter(item=>allowed.includes(item.state)).slice(0,8);
        items.replaceChildren(...choices.map(item=>button([item.title,item.detail].filter(Boolean).join(' · '),()=>{
          id = item.id;
          control.value = item.title;
          control.setCustomValidity('');
          items.replaceChildren();
        },'quiet lookup-choice')));
        if (!choices.length) items.append(message('Подходящих подтверждённых записей нет.'));
      } catch (error) {
        if (attempt === generation) items.replaceChildren(message(error.message,'notice error','alert'));
      }
    }
    return {node:layout('stack-sm',element('label',{text:label},control),items),get:()=>{
      if (id) return id;
      if (optional&&!control.value.trim()) return null;
      control.setCustomValidity('Выберите запись из списка');
      control.reportValidity();
      throw new Error('Выберите запись из списка');
    }};
  }

  function form(fields,onSubmit,title='Сохранить') {
    const result = message('','notice error','alert');
    result.hidden = true;
    const save = submit(title);
    const control = element('form',{className:'stack-sm'},fields, result,layout('toolbar',save));
    control.addEventListener('submit',async event=>{
      event.preventDefault();
      result.hidden = true;
      save.disabled = true;
      try { await onSubmit(); }
      catch (error) {
        result.textContent = error.message;
        result.hidden = false;
      } finally {save.disabled=false;}
    });
    return control;
  }

  function editor(section,data={},variantOf) {
    const details = editors[section];
    const id = variantOf ? crypto.randomUUID() : data.id ?? crypto.randomUUID();
    const fields = details.fields.map(definition=>{
      const key = definition[0];
      const initial = ['lookup','lookupOptional'].includes(definition[2])
        ? {id:data[key],title:data[key.replace(/Id$/,'Name')]} : data[key];
      return [key,field(definition,initial)];
    });
    if (variantOf) {
      for (const [key,field] of fields) if (['packaging','volumeMl','edition','variant','barcodes'].includes(key)) {
        const input = field.node.querySelector('input,textarea');
        if (input) input.value = '';
      }
    }
    const links=organizationSections.has(section)?Object.entries(directoryLabels).map(([name,label])=>
      [name,field([name,label],data.socialLinks?.[name])]):[];
    const social=links.length?element('details',{className:'stack-sm'},
      element('summary',{text:'Социальные сети'}),layout('stack-sm',links.map(([,control])=>control.node))):null;
    const body = form([...fields.map(([,control])=>control.node),...(social?[social]:[])],async()=>{
      const values = Object.fromEntries(fields.map(([name,control])=>[name,control.get()]));
      if(links.length) values.socialLinks=Object.fromEntries(links.map(([name,control])=>[name,control.get()]));
      if (section==='venues') Object.assign(values,{
        version:data.version ?? 0, imageAssetId:data.imageAssetId ?? null,imageSource:data.imageSource??null,
        testOnly:data.testOnly??false,rightsConfirmed:Boolean(data.imageAssetId),
      });
      else if (section==='events'||section==='badges') values.version=data.version??0;
      else values.version = variantOf ? '' : data.version ?? '';
      if (variantOf) values.newVariantOf=variantOf;
      const save = async (proof={})=>{
        await api(route(section,id),{method:'PUT',body:{...values,...proof}});
        actionDialog.close();
        if (location.hash==='#'+section+'/'+id) await render('Сохранено.');
        else location.hash='#'+section+'/'+id;
      };
      if(section==='catalog' && !variantOf && data.published && !values.published) {
        showAction('Отправить в архив',()=>proofForm('Позиция будет скрыта в каталоге.',
          'Отправить в архив',save));
      } else if(section==='events'&&data.published&&values.adminState!=='published') {
        showAction('Снять мероприятие с публикации',()=>proofForm('Мероприятие исчезнет из приложения.',
          'Снять с публикации',save));
      } else await save();
    });
    const mapConfig = section==='venues' && session().venueMap;
    if (mapConfig) {
      const inputs = Object.fromEntries(fields.map(([name,control])=>[name,control.node.querySelector('input')]));
      const mapPanel = layout('stack-sm');
      const open = button('Выбрать координаты на карте',async()=>{
        open.disabled = true;
        const status = message('Загружаем карту…','muted small','status');
        mapPanel.replaceChildren(status);
        try {
          const {mountVenueMap} = await import('./venue-map.js');
          if (mapPanel.isConnected && actionDialog.open) await mountVenueMap(ui,mapPanel,status,mapConfig,inputs);
        } catch {
          status.textContent = 'Карта недоступна. Введите координаты вручную.';
          open.disabled = false;
        }
      });
      inputs.coordinatesSource.closest('label').after(open,mapPanel);
    }
    if(section==='badges') body.prepend(message('Медаль выдаётся после подтверждения участия в выбранном месте или мероприятии.'));
    if (section==='catalog' && data.variants>1 && !variantOf)
      body.prepend(message('Название, стиль и описание относятся ко всем упаковкам этого выпуска.','notice warning'));
    showAction(variantOf ? 'Новая упаковка' : data.id ? 'Редактировать · '+details.title : details.add,()=>body);
  }

  function commitAction(title,description,action,needsProof,{fields=[],noteLabel='Причина решения',submitLabel=title}={}) {
    const note = element('textarea',{attrs:{name:'reason',rows:3,required:'',maxlength:1500,'aria-label':noteLabel}});
    const noteField = element('label',{text:noteLabel},note);
    const save = async proof=>{
      if (!note.value.trim()) throw new Error('Укажите причину решения');
      await action(note.value.trim(),proof);
      actionDialog.close();
      await render('Решение сохранено.');
    };
    const content = needsProof ? proofForm(description,submitLabel,save) : form([message(description)],()=>save({}),submitLabel);
    content.prepend(...fields,noteField);
    showAction(title,()=>content);
  }

  function listValues(values) {
    const visible = values.filter(([,value])=>value !== null && value !== undefined && value !== '');
    const list = element('dl',{className:'attribute-list'});
    for (const [label,value] of visible)
      list.append(element('dt',{text:label}),element('dd',{text:String(value)}));
    return list;
  }

  function localTime(value) {
    if (!value) return null;
    return new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session().timezone}).format(new Date(value));
  }

  function userDetail(data) {
    const actions = [];
    if (mayEdit('users') && !data.eraseAfter) {
      const suspended = data.status==='suspended';
      const blocking = suspended?'Снять блокировку':'Заблокировать аккаунт';
      if (!suspended) actions.push(button('Временные ограничения',restrict,'primary'));
      actions.push(button(blocking,()=>decide(suspended?'restore':'hide',blocking),suspended?'primary':'secondary'));
      if (!suspended) actions.push(button('Завершить сеансы',()=>decide('revoke','Завершить сеансы')));
      actions.push(button('Предупредить',()=>decide('warn','Отправить предупреждение')));
    }
    if(data.eraseAfter&&['super_admin','administrator'].includes(session().role))
      actions.push(button('Рассмотреть запрос удаления',()=>commitAction('Отметить как рассмотренный',
        'Проверка записывается в журнал. Удаление выполняется по сроку, указанному в карточке.',
        reason=>api(route('users',data.id)+'/deletion-review',{method:'POST',body:{reason}}),false)));
    function decide(action,title) {
      const description = action==='warn' ? 'Пользователь получит этот текст в центре уведомлений.'
        : 'Действие применяется к профилю «'+data.name+'» в текущем окружении.';
      commitAction(title,description,(reason,proof)=>
        api(route('users',data.id),{method:'POST',body:{action,expectedStatus:data.status,reason,...proof}}),true,
        action==='warn'?{noteLabel:'Сообщение для пользователя'}:undefined);
    }
    function restrict() {
      const scope=field(['scope','Что ограничить','select',{access:'Вход в аккаунт',publishing:'Чекины и комментарии'}],'access');
      const period=field(['hours','Срок','select',{
        24:'1 день',72:'3 дня',168:'7 дней',720:'30 дней',clear:'Снять ограничение',
      }],'24');
      commitAction('Временные ограничения','Ограничение входа завершает действующие сеансы. При ограничении публикаций личный дневник остаётся доступен.',
        (reason,proof)=>api(route('users',data.id)+'/restrictions',{method:'POST',body:{
          scope:scope.get(),hours:period.get()==='clear'?null:Number(period.get()),version:data.restrictionVersion,reason,...proof,
        }}),true,{fields:[scope.node,period.node],submitLabel:'Подтвердить'});
    }
    if(session().sections.includes('wallet')&&data.balance!==null)
      actions.push(button('Кошелёк KrapiCoin',()=>shop.userWallet(data)));
    const avatar=data.hasAvatar&&session().catalogImages&&element('img',{className:'profile-avatar',attrs:{
      src:'/admin/api'+route('users',data.id)+'/avatar',alt:'Аватар пользователя',
    }});
    return [
      card(data.name,layout('toolbar',actions),avatar,listValues([
        ['Никнейм',data.handle],['Почта',data.email],['Почта подтверждена',data.emailVerified ? 'Да':'Нет'],
        ['Статус',data.status==='active'?'Аккаунт активен':'Аккаунт заблокирован'],
        ['Вход ограничен до',localTime(data.accessRestrictedUntil)],['Публикации ограничены до',localTime(data.publishingRestrictedUntil)],
        ['Регистрация',localTime(data.createdAt)],
        ['Последняя активность',localTime(data.lastActivity)],['Последний вход',localTime(data.lastSession)],['Чекины',data.checkins],
        ['Публичные комментарии',data.comments],['Друзья',data.friends],['Жалобы',data.reports],
        ['Питомец',data.pet],['Монеты',data.balance],['Удаление ожидается',localTime(data.eraseAfter)],
      ])),
      card('История модерации',undefined,data.history.length
        ? layout('stack-sm',data.history.map(item=>layout('check-row',
          element('span',{text:(moderationLabels[item.action]??'Действие модерации')+' · '+localTime(item.createdAt)}),
          element('span',{text:item.reason??'',className:'muted small'}))))
        : message('Записей пока нет.')),
    ];
  }

  async function editTriage(data) {
    const content=layout('stack-sm',message('Загружаем сотрудников…'));
    showAction('Приоритет и ответственный',()=>content);
    try {
      const {items}=await api('/work/report-reviewers');
      const priority=field(['priority','Приоритет','select',reportPriorityLabels],data.priority);
      const reviewer=field(['reviewer','Ответственный','select',
        {'':'Без ответственного',...Object.fromEntries(items.map(item=>[item.id,item.login]))}],data.assignedAdminId);
      content.replaceChildren(form([priority.node,reviewer.node],async()=>{
        await api(route('reports',data.id)+'/triage',{method:'PUT',body:{
          version:data.version,priority:priority.get(),assignedAdminId:reviewer.get(),
        }});
        actionDialog.close();
        await render('Очередь обновлена.');
      },'Сохранить'));
    } catch (error) {
      content.replaceChildren(message(error.message,'notice error','alert'));
    }
  }

  function moderationDetail(section,data) {
    const proposal = data.proposal??{};
    const previous = data.previous && Object.values(data.previous).filter(value=>typeof value==='string'||typeof value==='number').join(' · ');
    const title = data.preview?.title??data.name??proposal.name??'Обращение';
    const values = section==='reports'
      ? [['Жалоба',data.reason],['Что опубликовано',data.preview?.detail],['Получена',localTime(data.createdAt)],
        ['Приоритет',reportPriorityLabels[data.priority]],['Ответственный',data.assignedLogin??'Без ответственного']]
      : section==='corrections' ? [['Что исправить',correctionLabels[data.field]??'Сведения карточки'],
        ['Сейчас',previous],['Предложено',data.proposed],['Комментарий',data.comment]]
        : [['Пивоварня',proposal.breweryName],['Стиль',proposal.styleName],['Упаковка',proposal.packaging],
          ['Крепость',proposal.abv],['Объём, мл',proposal.volumeMl],['Штрихкод',proposal.gtin],['Источник',proposal.source],
          ['Описание',proposal.description]];
    const actions = [];
    function act(action,label,proof=false) {
      const description = proof ? 'Действие изменит доступность или данные, которые видят пользователи.' : 'Решение сохранится в истории.';
      if (action==='link') {
        const choice=lookup('position','Позиция в каталоге','catalog');
        const note=element('input',{attrs:{required:'',maxlength:1500,'aria-label':'Причина'}});
        showAction(label,()=>form([choice.node,element('label',{text:'Причина'},note)],async()=>{
          await api(route(section,data.id),{method:'POST',body:{action,reason:note.value.trim(),version:data.version,positionId:choice.get()}});
          actionDialog.close(); await render('Решение сохранено.');
        },label));
        return;
      }
      commitAction(label,description,(reason,credentials)=>
        api(route(section,data.id),{method:'POST',body:{version:data.version,action,reason,...credentials}}),proof);
    }
    if (mayEdit(section)) {
      if (section==='reports') {
        actions.push(button('Приоритет и ответственный',()=>editTriage(data)));
        if(data.status==='pending'&&!data.questions.some(item=>!item.answeredAt))
          actions.push(button('Запросить уточнение',()=>commitAction('Запросить уточнение',
            'Вопрос увидит автор жалобы в центре уведомлений.',
            question=>api(route(section,data.id)+'/questions',{method:'POST',body:{version:data.version,question}}),
            false,{noteLabel:'Вопрос автору жалобы'})));
        actions.push(button('Отклонить жалобу',()=>act('dismiss','Отклонить жалобу')));
        const hiddenLabel={photo:'Скрыть фотографию',user:'Заблокировать аккаунт',companion:'Скрыть отметку'}[data.subjectType]??'Скрыть материал';
        const restoreLabel={photo:'Восстановить фотографию',user:'Снять блокировку',companion:'Вернуть отметку'}[data.subjectType]??'Восстановить материал';
        if (data.subjectHidden) actions.push(button(restoreLabel,()=>act('restore',restoreLabel,true)));
        else if(data.preview) actions.push(button(hiddenLabel,()=>act('hide',hiddenLabel,true),'primary'));
      } else if (section==='corrections') {
        if (['pending','needs_info'].includes(data.status)) actions.push(
          button('Применить исправление',()=>act('accepted','Применить исправление'),'primary'),
          button('Запросить уточнение',()=>act('needs_info','Запросить уточнение')),
          button('Отклонить',()=>act('rejected','Отклонить исправление')));
        if (data.status==='accepted') actions.push(button('Вернуть прежнее значение',()=>act('restored','Вернуть прежнее значение',true)));
      } else if (data.status==='pending') actions.push(
        button('Добавить в каталог',()=>act('accept','Добавить в каталог'),'primary'),
        button('Связать с позицией',()=>act('link','Связать с позицией')),
        button('Отклонить',()=>act('reject','Отклонить предложение')));
      else if(data.status==='rejected') actions.push(button('Вернуть на проверку',()=>commitAction('Вернуть на проверку',
        'Предложение снова появится в очереди модерации.',
        (reason,proof)=>api(route(section,data.id)+'/reopen',{method:'POST',body:{version:data.version,reason,...proof}}),true)));
    }
    let details=listValues([...values,['Решение',data.decision]]);
    if(section==='reports'&&data.subjectType==='photo'&&data.preview) {
      const photo=element('img',{className:'record-photo',attrs:{
        src:'/admin/api'+route('reports',data.id)+'/photo',alt:'Фотография, на которую поступила жалоба',loading:'lazy',
      }});
      photo.addEventListener('error',()=>photo.replaceWith(message('Фотография недоступна.')));
      details=layout('stack-sm',photo,details);
    }
    const cards=[card(title,layout('toolbar',actions),details)];
    if(section==='reports'&&data.questions.length) cards.push(card('Уточнения по жалобе',undefined,
      layout('stack-sm',data.questions.map(item=>layout('stack-sm',
        listValues([['Вопрос',item.question],['Отправлен',localTime(item.createdAt)],
          ['Ответ',item.answer??(data.status==='pending'?'Ожидаем ответа':'Обращение закрыто')]]))))));
    if(data.history.length) cards.push(card('История рассмотрения',undefined,
      layout('stack-sm',data.history.map(item=>layout('check-row',
        element('span',{text:[moderationLabels[item.action]??'Действие модерации',item.actor,localTime(item.createdAt)].filter(Boolean).join(' · ')}),
        element('span',{text:item.reason??'',className:'muted small'}))))));
    return cards;
  }

  async function similar(data) {
    const criteria = new URLSearchParams({name:data.name,breweryName:data.breweryName});
    if (data.barcodes?.[0]) criteria.set('gtin',data.barcodes[0]);
    for (const key of ['styleName','abv','volumeMl','packaging']) if(data[key]!==null&&data[key]!==undefined&&data[key]!=='') criteria.set(key,data[key]);
    const region = layout('stack-sm',message('Ищем похожие позиции…'));
    showAction('Похожие позиции',()=>region);
    try {
      const matches = (await api('/work/similar?'+criteria)).items.filter(item=>item.id!==data.id);
      region.replaceChildren(...(matches.length ? matches.map(item=>{
        const choice = link('catalog',item.name,'action-link',item.id);
        choice.addEventListener('click',()=>actionDialog.close());
        const detail=[item.breweryName,item.styleName,item.abv!=null?item.abv.toLocaleString('ru-RU')+' %':null,
          item.packaging,item.volumeMl&&item.volumeMl+' мл',item.match==='barcode'?'Совпадает штрихкод':null].filter(Boolean).join(' · ');
        return layout('check-row',layout('stack-sm',choice,message(detail,'muted small')),
          mayEdit('catalog')&&button('Проверить объединение',()=>checkMerge(data,item.id)));
      }) : [message('Похожие карточки не найдены.')]));
    } catch (error) {region.replaceChildren(message(error.message,'notice error','alert'));}
  }

  async function checkMerge(source,target) {
    const destination=route('catalog',source.id)+'/merge';
    const body=layout('stack-sm',message('Проверяем связанные записи…'));
    showAction('Проверка объединения',()=>body);
    try {
      const preview=await api(destination+'?'+new URLSearchParams({target}));
      const names={checkins:'Чекины',wishlist:'Записи в избранном',barcodes:'Штрихкоды',proposals:'Предложения',aliases:'Прежние объединения'};
      const totals=listValues(Object.entries(names).map(([key,label])=>[label,preview.counts[key]]));
      body.replaceChildren(message(preview.source.name+' → '+preview.target.name),totals,
        button('Продолжить',()=>commitAction('Объединить позиции',
          'Связанные записи будут доступны в основной позиции. Откат возможен, пока связанные записи не изменены.',
          (reason,proof)=>api(destination,{method:'POST',body:{reason,...proof,target,review:preview.review}}),true),'primary'));
    } catch(error) {body.replaceChildren(message(error.message,'notice error','alert'));}
  }

  function editImage(section,data) {
    imageEditor('Изображение карточки',data.imageSource,async body=>{
      await api(route(section,data.id)+'/image',{method:'POST',body});
      actionDialog.close();
      await render('Изображение сохранено.');
    });
  }

  function imageEditor(title,initialSource,save) {
    const file=element('input',{attrs:{type:'file',accept:'image/jpeg,image/png,image/webp',required:'','aria-label':'Файл изображения'}});
    const source=field(['source','Источник изображения','required'],initialSource);
    const rights=field(['rights','У меня есть право использовать изображение','checkbox'],false);
    showAction(title,()=>form([element('label',{text:'Файл изображения'},file),source.node,rights.node],async()=>{
      const selected=file.files[0];
      if(!selected||selected.size>5*1024*1024) throw new Error('Выберите изображение до 5 МБ');
      if(!rights.get()) throw new Error('Подтвердите права на использование изображения');
      if(!source.get()) throw new Error('Укажите источник изображения');
      const bytes=new Uint8Array(await selected.arrayBuffer());
      let text='';
      for(let i=0;i<bytes.length;i+=8192) text+=String.fromCharCode(...bytes.subarray(i,i+8192));
      await save({contentType:selected.type,source:source.get(),file:btoa(text),rightsConfirmed:true});
    },'Сохранить изображение'));
  }

  async function venuePhotos(venue) {
    const path=route('venues',venue.id)+'/photos';
    const body=layout('stack-sm',message('Загружаем фотографии…'));
    showAction('Фотографии заведения',()=>body);
    try {
      const {items,version,editable}=await api(path);
      const canChange=editable&&mayEdit('venues');
      const images=items.map((item,index)=>layout('record',
        element('img',{className:'venue-photo-thumb',attrs:{src:'/admin/api'+path+'/'+item.assetId,alt:'Фото заведения '+(index+1)}}),
        layout('stack-sm',message(item.source),message(item.hiddenAt?'Скрыто':'В галерее','muted small')),
        canChange&&button(item.hiddenAt?'Вернуть в галерею':'Скрыть фотографию',()=>change(item))));
      const add=canChange&&items.filter(item=>!item.hiddenAt).length<8&&button('Добавить фото',()=>imageEditor('Добавить фото',null,async details=>{
        await api(path,{method:'POST',body:{...details,version}});
        await updated('Фото добавлено.');
      }),'primary');
      const mainPhoto=canChange&&button(venue.imageAssetId?'Заменить главное фото':'Добавить главное фото',()=>editImage('venues',venue));
      body.replaceChildren(layout('toolbar',add,mainPhoto),...(images.length?images:[message('Дополнительных фотографий пока нет.')]));
      function change(item) {
        const hidden=!item.hiddenAt;
        const title=hidden?'Скрыть фотографию':'Вернуть фотографию';
        showAction(title,()=>proofForm(hidden?'Фото пропадёт из карточки заведения. Его можно вернуть в галерею.':
          'Фото снова будет видно в карточке заведения.',title,async proof=>{
          await api(path+'/'+item.assetId,{method:'PUT',body:{...proof,version,hidden}});
          await updated(hidden?'Фото скрыто.':'Фото возвращено.');
        }));
      }
      async function updated(notification) {
        await render(notification);
        if(actionDialog.open) await venuePhotos(venue);
      }
    } catch(error) {body.replaceChildren(message(error.message,'notice error','alert'));}
  }

  function recordSummary(section,data) {
    const actions = [];
    if (mayEdit(section) && !['merged','hidden'].includes(data.status) && (section!=='badges'||data.metric==='local_attendance'||data.editorRule))
      actions.push(button('Редактировать',()=>data.editorRule?badgeRules.edit(data):editor(section,data),'primary'));
    if (section==='catalog') {
      if(data.status!=='merged') actions.push(button('Похожие позиции',()=>similar(data)));
      if(data.canRestore) actions.push(button('Вернуть отдельную позицию',()=>commitAction('Вернуть отдельную позицию',
        'Панель восстановит прежние связи, если их ещё не меняли.',(reason,proof)=>
          api(route('catalog',data.id)+'/merge/restore',{method:'POST',body:{reason,...proof}}),true),'primary'));
      if (mayEdit(section) && data.published) actions.push(button('Добавить другую упаковку',()=>editor(section,data,data.id)));
    }
    if (section==='venues' && data.verified) actions.push(button('Меню заведения',()=>menu(data)));
    if(section==='events'&&session().role==='super_admin') actions.push(button('Кампании партнёров',()=>campaigns.open(data)));
    if(section==='events'&&data.venueId&&mayEdit('badges'))
      actions.push(button('Добавить памятную медаль',()=>editor('badges',{
        venueId:data.venueId,venueName:data.venueName,eventId:data.id,eventName:data.title,
        startsAt:data.startsAt,endsAt:data.endsAt,active:true,
      })));
    if (['venues','breweries'].includes(section)&&business.canSee())
      actions.push(button('Проверка организации',()=>business.inspect(section,data.id)));
    const imageAllowed=session().catalogImages&&(['catalog','breweries','venues','events'].includes(section)||
      section==='badges'&&(data.editorRule||data.metric==='local_attendance'));
    if(section==='venues'&&imageAllowed) actions.push(button('Фотографии',()=>venuePhotos(data)));
    if(section!=='venues'&&imageAllowed&&mayEdit(section)&&!['merged','hidden'].includes(data.status)&&data.adminState!=='archived')
      actions.push(button(data.imageAssetId?'Заменить изображение':'Добавить изображение',()=>editImage(section,data)));
    const img=imageAllowed&&data.imageAssetId&&element('img',{className:'record-photo',
      attrs:{src:'/admin/api'+route(section,data.id)+'/image',alt:data.name??data.title}});
    const properties=data.editorRule?[...badgeRules.properties(data),['Начало',localTime(data.startsAt)],['Окончание',localTime(data.endsAt)]]:
      editors[section].fields.map(([key,label,kind,values])=>[label,
        kind==='checkbox'?data[key]?'Да':'Нет':kind==='select'?values[data[key]]
          : ['lookup','lookupOptional'].includes(kind)?data[key.replace(/Id$/,'Name')]
            : kind?.startsWith('datetime')?localTime(data[key]):data[key]]);
    if(organizationSections.has(section)) properties.push(
      ['Подписчики',data.followers],['Средняя публичная оценка',data.rating===null?'Нет оценок':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(data.rating)],
      ['Проверка организации',businessStates[data.businessStatus]??'Карточка каталога'],
      ...Object.entries(directoryLabels).map(([key,label])=>[label,data.socialLinks?.[key]]));
    if(section==='events'&&data.badgeTitles.length) properties.push(['Памятные медали',data.badgeTitles.join(', ')]);
    return card(data.name??data.title,layout('toolbar',actions),img,listValues(properties));
  }

  function linkedRecords(section,data) {
    const venue=section==='venues';
    const target=venue?'events':'catalog';
    return card(venue?'События':'Позиции каталога',undefined,...(data.related.length?
      data.related.map(item=>link(target,[item.name,item.packaging].filter(Boolean).join(' · '),undefined,item.id)):
      [message('Связанных записей пока нет.')]));
  }

  function cardHistory(items) {
    const labels={'position.save':'Позиция сохранена','catalog.image':'Изображение обновлено','catalog.merge':'Позиции объединены',
      'catalog.merge_restore':'Позиции разделены','venue.save':'Карточка заведения сохранена','brewery.save':'Карточка пивоварни сохранена',
      'business.review':'Статус проверки организации изменён','business.representative_review':'Полномочия представителя проверены',
      'venue.photo.add':'Фото добавлено','venue.photo.hide':'Фото скрыто','venue.photo.restore':'Фото восстановлено'};
    return card('История изменений',undefined,...items.map(item=>layout('check-row',
      element('span',{text:(labels[item.action]??'Карточка обновлена')+' · '+localTime(item.createdAt)}),
      element('span',{text:item.reason??'',className:'muted small'}))));
  }

  async function openDetail(target,id,container,latest,signal) {
    container.append(message('Загружаем карточку…'));
    const data = await api(route(target,id),{signal});
    if(target==='catalog'&&data.status==='merged'&&mayEdit(target))
      Object.assign(data,await api(route(target,id)+'/merge',{signal}));
    if (!latest()) return;
    const content = target==='users' ? userDetail(data) : restricted.has(target) ? moderationDetail(target,data) : [recordSummary(target,data)];
    if(organizationSections.has(target)) content.push(linkedRecords(target,data));
    if(target==='breweries') content.push(card('События пивоварни',undefined,...(data.events.length?
      data.events.map(item=>link('events',item.name,undefined,item.id)):[message('Связанных событий пока нет.')])));
    if((organizationSections.has(target)||target==='catalog')&&data.history?.length) content.push(cardHistory(data.history));
    if(target==='badges'&&data.versions?.length) content.push(card('Версии правила',undefined,
      ...data.versions.map(row=>message('Версия '+row.version+' · '+localTime(row.createdAt)))));
    container.replaceChildren(link(target,'Все записи'),...content);
  }

  async function menu(venue) {
    const body = layout('stack-sm',message('Загружаем меню…'));
    showAction('Меню · '+venue.name,()=>body);
    try {
      const {draft,published} = await api(route('venues',venue.id)+'/menu');
      renderMenu(body,venue,draft,published);
    } catch (error) {body.replaceChildren(message(error.message,'notice error','alert'));}
  }

  function renderMenu(body,venue,draft,published) {
    const editable = mayEdit('venues');
    const version = draft?.revision ?? 0;
    const sample = draft??published;
    const sections = (sample?.sections??[]).map(data=>({...data}));
    const items = (sample?.items??[]).map(data=>({...data}));
    const source = element('input',{attrs:{name:'source',required:'',value:sample?.source??'','aria-label':'Источник меню'}});
    const groups = layout('stack-sm');
    const rows = layout('stack-sm');
    const description = published ? 'Опубликовано '+localTime(published.updatedAt)+'.' : 'Меню ещё не опубликовано.';
    const renderRows = () => {
      groups.replaceChildren(...sections.map(section=>layout('toolbar',element('span',{text:section.name}),
        editable && button('Удалить раздел',()=>{
          const index=sections.indexOf(section);
          sections.splice(index,1);
          for(let i=items.length-1;i>=0;i--) if(items[i].sectionId===section.id) items.splice(i,1);
          renderRows();
        },'quiet'))));
      rows.replaceChildren(...items.map(item=>layout('check-row',
        element('span',{text:item.name+(item.price===null?'':' · '+item.price+' '+item.currency)}),
        editable && button('Изменить',()=>editItem(item),'quiet'),editable && button('Убрать',()=>{
          items.splice(items.indexOf(item),1);renderRows();
        },'quiet'),
        message(item.available?'В наличии':'Нет в наличии','muted small'))));
    };
    function editItem(item) {
      if (!sections.length) {groups.prepend(message('Сначала добавьте раздел меню.','notice warning'));return;}
      const holder=layout('stack-sm');
      const selected = !item && lookup('positionId','Позиция в каталоге','catalog');
      const def = [
        ['sectionId','Раздел','select',Object.fromEntries(sections.map(({id,name})=>[id,name]))],
        ['price','Цена','decimal'],['currency','Валюта','select',{'':'По цене не указано',RUB:'Рубли',EUR:'Евро',USD:'Доллары',TRY:'Лиры'}],
        ['volumeMl','Объём подачи, мл','number'],['servingFormat','Формат подачи'],
        ['available','В наличии','checkbox'],
      ];
      const values = def.map(config=>[config[0],field(config,item?.[config[0]])]);
      holder.append(form([selected && selected.node,...values.map(([,entry])=>entry.node)],async()=>{
        const entry=Object.fromEntries(values.map(([name,control])=>[name,control.get()]));
        if(item) Object.assign(item,entry);
        else {
          const positionId = selected.get();
          if (items.some(item=>item.positionId===positionId)) throw new Error('Эта позиция уже есть в меню');
          const position=await api(route('catalog',positionId));
          items.push({...entry,positionId,name:position.name});
        }
        holder.remove(); renderRows();
      },'Применить'));
      rows.after(holder);
    }
    const addSection = element('input',{attrs:{maxlength:120,'aria-label':'Название раздела',placeholder:'Название раздела'}});
    const controls = layout('toolbar',addSection,button('Добавить раздел',()=>{
      const name=addSection.value.trim();
      if(!name) return;
      sections.push({id:crypto.randomUUID(),name}); addSection.value=''; renderRows();
    }));
    const save = editable && form([element('label',{text:'Источник меню'},source)],async()=>{
      if (!sections.length) throw new Error('Добавьте хотя бы один раздел');
      const bodyItems = items.map(({sectionId,positionId,price,currency,volumeMl,servingFormat,available},ordinal)=>
        ({sectionId,positionId,price,currency,volumeMl,servingFormat,available,ordinal}));
      await api(route('venues',venue.id)+'/menu',{method:'PUT',body:{expectedRevision:version,source:source.value.trim(),sections,items:bodyItems}});
      await menu(venue);
    },'Сохранить черновик');
    const publish = draft && editable && button('Опубликовать сохранённое меню',()=>{
      showAction('Опубликовать меню',()=>proofForm('Пользователи увидят сохранённый черновик меню.',
        'Опубликовать',async proof=>{
          await api(route('venues',venue.id)+'/menu/publish',{method:'POST',body:{version,...proof}});
          await menu(venue);
        }));
    });
    renderRows();
    body.replaceChildren(message(description),groups,editable?controls:layout(''),rows,
      ...(editable?[button('Добавить позицию',()=>editItem()),save]:[]),...(publish?[publish]:[]));
  }

  function create(section) {
    if(section!=='badges') return editor(section);
    showAction('Добавить медаль',()=>layout('stack-sm',
      button('За участие в событии',()=>editor('badges')),
      button('По условию',()=>badgeRules.edit(),'primary')));
  }

  async function moderationCheckins() {
    const search=element('input',{attrs:{type:'search',maxlength:'100','aria-label':'Поиск по публичным чекинам'}});
    const results=layout('stack-sm');
    let active=0;
    const controls=form([search],()=>load(1),'Найти');
    showAction('Публичные чекины',()=>layout('stack-sm',controls,results));
    await load(1);
    async function load(page) {
      const request=++active;
      results.replaceChildren(message('Загружаем чекины…'));
      try {
        const {items,more}=await api('/work/moderation/checkins?'+new URLSearchParams({q:search.value.trim(),page:String(page)}));
        if(request!==active) return;
        const rows=items.map(item=>{
          const report=item.reportId&&link('reports','Открыть жалобу',undefined,item.reportId);
          report?.addEventListener('click',()=>actionDialog.close());
          return layout('check-row',layout('stack-sm',element('strong',{text:item.position}),
            message(item.author+' · '+localTime(item.occurredAt),'muted small'),item.detail&&message(item.detail)),report);
        });
        results.replaceChildren(...(rows.length?rows:[message('Публичные чекины не найдены.')]),
          (page>1||more)?layout('toolbar',page>1&&button('Назад',()=>load(page-1)),message('Страница '+page),
            more&&button('Дальше',()=>load(page+1))):layout(''));
      } catch(error) {
        if(request===active) results.replaceChildren(message(error.message,'notice error','alert'));
      }
    }
  }
  return {
    handles:section=>section in editors || restricted.has(section),
    shop,
    platform,
    quick:()=>{
      const choices=Object.entries(editors).filter(([id])=>['catalog','events','badges'].includes(id)&&mayEdit(id))
        .map(([section,info])=>button(info.add,()=>create(section)));
      if(mayEdit('pets')) choices.push(button('Добавить предмет',()=>shop.edit()));
      return choices.length&&button('Добавить',()=>showAction('Что добавить',()=>layout('stack-sm',choices)),'secondary');
    },
    add:(section)=>{
      if(section==='reports') return layout('toolbar',button('Публичные чекины',moderationCheckins),
        session().sections.includes('corrections')&&link('corrections','Исправления'),
        session().sections.includes('proposals')&&link('proposals','Предложения'));
      const details=editors[section];
      if (!details || !mayEdit(section)) return undefined;
      return layout('toolbar',button(details.add,()=>create(section),'primary'),
        ['venues','breweries'].includes(section)&&business.canSee()&&button('Заявки бизнеса',business.claims),
        ['venues','breweries'].includes(section)&&session().role==='super_admin'&&button('Тарифы бизнеса',()=>business.plans()),
        section==='venues'&&business.canSee()&&button('Сети заведений',business.networks),
        section==='venues'&&business.canSee()&&button('Шаблоны меню',business.designPresets),
        section==='events'&&button('Очередь публикаций',business.publicationQueue),
        section==='events'&&button('Предложения бизнеса',business.proposals),
        section==='events'&&session().role==='super_admin'&&button('Настройки публикаций бизнеса',business.policy),
        section==='catalog' && button('Загрузить каталог',importer.show));
    },
    openDetail,
  };
}
