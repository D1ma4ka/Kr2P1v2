import {platformWorkflows,reportPriorityLabels} from './workflows.js';
import {apiMetricLabels,downloadCsv} from './platform.js';
import {helpTools} from './help.js';
import {supportTools} from './support.js';
const titles = {
  overview:'Главная', analytics:'Аналитика', users:'Пользователи', catalog:'Каталог пива',
  breweries:'Пивоварни', venues:'Заведения', reports:'Жалобы', corrections:'Исправления каталога', proposals:'Предложения пива',
  events:'Мероприятия', badges:'Достижения', pets:'Питомцы', wallet:'KrapiCoin', status:'Состояние сервисов',
  maintenance:'Технические работы', advanced:'Расширенные настройки', audit:'Журнал действий', team:'Команда', settings:'Настройки платформы', announcements:'Объявления',support:'Ошибки и обратная связь',help:'Справка и предложения',
};
const groups = [
  ['', ['overview','analytics']],
  ['Платформа', ['users','catalog','breweries','venues','events','badges','pets','wallet']],
  ['Модерация', ['reports','corrections','proposals','support','help']],
  ['Управление', ['announcements','status','maintenance','settings','team','audit','advanced']],
];
const roleLabels = {
  super_admin:'Владелец', administrator:'Администратор', moderator:'Модератор',
  content_manager:'Контент-менеджер', analyst:'Аналитик',
};
const periodLabels = {
  today:'Сегодня', yesterday:'Вчера', 7:'7 дней', 30:'30 дней', 90:'90 дней', all:'Всё время', custom:'Свой период',
};
const metricLabels = {
  registrations:'Новые регистрации', users:'Зарегистрировано', catalog:'Позиций пива',
  breweries:'Пивоварен', venues:'Заведений', checkins:'Чекинов', pets:'Новых питомцев',
  reports:'Жалоб на рассмотрении', corrections:'Исправлений на рассмотрении',
};
const checks = {server:'Сервер', database:'База данных', media:'Хранилище файлов', mail:'Почта'};
const healthLabels = {ready:'Работает', unavailable:'Недоступно', unknown:'Нет проверки'};
const stateLabels = {
  active:'Активно', suspended:'Заблокирован',restricted:'Доступ ограничен',inactive:'Выключено', verified:'Подтверждено', hidden:'Скрыто',
  pending:'На рассмотрении', rejected:'Отклонено', merged:'Объединено', resolved:'Рассмотрено',
  needs_info:'Нужно уточнение', accepted:'Принято', published:'Опубликовано', draft:'Черновик', scheduled:'Запланировано', finished:'Завершено', cancelled:'Отменено', archived:'Архив',
};
const auditLabels = {
  'account.bootstrap':'Создание первого администратора',
  'account.invitation':'Приглашение в команду','account.recovery':'Восстановление доступа',
  'account.setup':'Настройка доступа','account.link_cancel':'Отмена ссылки',
  'account.role':'Изменение роли','account.revoke':'Отзыв доступа',
  'catalog.merge':'Объединение позиций','catalog.merge_restore':'Восстановление позиции',
  'catalog.import':'Загрузка каталога','catalog.import_rollback':'Отмена загрузки каталога',
  'position.save':'Сохранение позиции','brewery.save':'Сохранение пивоварни','venue.save':'Сохранение заведения',
  'menu.save':'Черновик меню','menu.publish':'Публикация меню','business.review':'Проверка организации',
  'business.representative_review':'Проверка представителя','wallet.adjust':'Корректировка KrapiCoin',
  'platform.settings.save':'Настройки платформы','platform.settings.rollback':'Восстановление настроек',
  'announcement.draft':'Черновик объявления','announcement.published':'Публикация объявления','announcement.cancelled':'Отмена объявления',
  'moderation.triage':'Обновление очереди жалоб','user.warn':'Предупреждение пользователю',
  'moderation.question':'Запрос уточнения по жалобе','catalog.proposal.reopen':'Предложение вернулось на проверку',
  'user.restrict_access':'Ограничение входа','user.restrict_publishing':'Ограничение публикаций',
  'pet_item.save':'Изменение предмета','pet_item.archive':'Обновление архива магазина','pet_definition.save':'Изменение питомца',
  'wallet.sources.save':'Изменение источников KrapiCoin','discovery.event.save':'Сохранение мероприятия','discovery.badge.save':'Сохранение медали', login:'Вход', logout:'Выход',
  'partner_campaign.create':'Создание партнёрской кампании','partner_campaign.pause':'Приостановка выдачи наград',
  'partner_campaign.resume':'Возобновление выдачи наград','partner_campaign.new_code':'Замена кода награды',
  'partner_campaign.attendance':'Подтверждение участия в событии',
  'venue.photo.add':'Добавление фото заведения','venue.photo.hide':'Скрытие фото заведения','venue.photo.restore':'Возврат фото заведения',
  'sessions.revoke':'Завершение всех сеансов', confirm:'Подтверждение личности',
  'maintenance.enable':'Включение техработ','maintenance.disable':'Завершение техработ',
  'maintenance.rollback':'Возврат к прежнему режиму','environment.check':'Проверка окружения',
};
const defaultPeriod = {period:'7'};
const searchAliases = {
  analytics:'отчёты статистика показатели', catalog:'пиво позиции сорта',
  maintenance:'техработы отключить включить приложение', status:'сервер база почта сервисы',
  reports:'модерация обращения', corrections:'ошибки предложения', advanced:'окружение настройки',
};
const $ = selector => document.querySelector(selector);
const main = $('#main');
const searchDialog = $('#search-dialog');
const actionDialog = $('#action-dialog');
const searchInput = $('#search-input');
const formatNumber = new Intl.NumberFormat('ru-RU');
let session;
let favorites = [];
let period = {...defaultPeriod};
let section = 'overview';
let generation = 0;
let searchGeneration = 0;
let searchTimer;
let searchRequest;
let viewRequest;

function element(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  if (options.attrs) for (const [key,value] of Object.entries(options.attrs)) node.setAttribute(key, value);
  for (const child of children.flat()) if (child) node.append(child);
  return node;
}

function button(text, handler, className = 'secondary', attrs = {}) {
  const control = element('button', {text,className,attrs:{type:'button',...attrs}});
  if (handler) control.addEventListener('click',handler);
  return control;
}

function submit(text, className = 'primary') {
  return element('button', {text,className,attrs:{type:'submit'}});
}

function layout(className, ...children) {
  return element('div', {className}, ...children);
}

function message(text, className = 'muted', role = 'status') {
  return element('p', {text,className,attrs:{role}});
}

function link(target, text, className, record = '') {
  return element('a', {text,className,attrs:{href:'#'+target+(record ? '/'+encodeURIComponent(record) : '')}});
}

function storeTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme').textContent = theme === 'dark' ? 'Светлая тема' : 'Тёмная тема';
  try {localStorage.setItem('krapiva-admin-theme',theme);} catch { /* storage can be disabled */ }
}

function saved(key) {
  try {return localStorage.getItem(key);} catch {return null;}
}

function favoriteKey() {
  return 'krapiva-admin-favorites:'+session.environment.id+':'+session.login;
}

function toggleFavorite(target) {
  favorites = favorites.includes(target) ? favorites.filter(value=>value!==target) : [...favorites,target];
  try {localStorage.setItem(favoriteKey(), JSON.stringify(favorites));} catch { /* use in-memory preferences */ }
  renderNavigation();
  updateStar($('#favorite'));
}

function updateStar(node) {
  if (!node) return;
  const pinned = favorites.includes(section);
  node.textContent = pinned ? '★ В избранном' : '☆ В избранное';
  node.setAttribute('aria-pressed', String(pinned));
  node.setAttribute('aria-label', pinned ? 'Убрать раздел из избранного' : 'Добавить раздел в избранное');
}

async function api(route, options = {}) {
  let response;
  try {
    response = await fetch('/admin/api'+route, {
      method:options.method ?? 'GET', credentials:'same-origin', signal:options.signal,
      ...(options.body ? {headers:{'Content-Type':'application/json'},body:JSON.stringify(options.body)} : {}),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Нет связи с панелью. Проверьте подключение и повторите.');
  }
  if (response.status === 204) return;
  const data = await response.json().catch(()=>null);
  if (response.ok && data !== null) return data;
  const error = new Error(data?.error?.message || 'Сервис временно недоступен. Повторите попытку.');
  error.status = response.status;
  if (response.status === 401 && data?.error?.code === 'UNAUTHORIZED' && session) showLogin();
  throw error;
}

function showLogin() {
  session = undefined;
  generation++;
  viewRequest?.abort();
  searchRequest?.abort();
  closeMenu();
  for (const dialog of [searchDialog,actionDialog]) if (dialog.open) dialog.close();
  $('#boot').hidden = true;
  $('#app').hidden = true;
  $('#setup').hidden = true;
  $('#login').hidden = false;
  $('#login-form').reset();
  $('#login-error').hidden = true;
}

function setSession(info) {
  session = info;
  let storedFavorites;
  try {storedFavorites = JSON.parse(saved(favoriteKey()) || '[]');} catch {storedFavorites = [];}
  favorites = Array.isArray(storedFavorites) ? storedFavorites.filter(id=>info.sections.includes(id)) : [];
  $('#boot').hidden = true;
  $('#login').hidden = true;
  $('#setup').hidden = true;
  $('#app').hidden = false;
  const env = $('#environment');
  const label = info.environment.label + (info.environment.stage === 'production' ? ' · Рабочее' : '');
  env.replaceChildren(element('span',{className:'env-dot',attrs:{'aria-hidden':'true'}}),document.createTextNode(label));
  env.dataset.stage = info.environment.stage;
  env.disabled = info.environments.length < 2;
  env.setAttribute('aria-label','Активное окружение: '+label+(env.disabled ? '' : '. Сменить окружение'));
  $('#operator').textContent = roleLabels[info.role];
  $('#operator').title = info.login;
  render();
}

function renderNavigation() {
  const nav = $('#navigation');
  const available = session.sections;
  const displayGroups = favorites.length ? [['Избранное',favorites],...groups] : groups;
  nav.replaceChildren();
  for (const [title,targets] of displayGroups) {
    const links = targets.filter(target=>available.includes(target)).map(target=>{
      const item = link(target,titles[target],'nav-item');
      if (target === section) item.setAttribute('aria-current','page');
      item.addEventListener('click',closeMenu);
      return item;
    });
    if (links.length) nav.append(layout('nav-group',title && element('h2',{text:title}),links));
  }
}

function closeMenu() {
  $('#sidebar').classList.remove('open');
  $('#menu').setAttribute('aria-expanded','false');
}

function routeFromHash() {
  const [target,record] = location.hash.slice(1).split('/');
  const allowed = session.sections.includes(target) ? target : 'overview';
  let id = '';
  try {if (record) id = decodeURIComponent(record).slice(0,64);} catch { /* invalid URL */ }
  return {target:allowed,id};
}

function heading(title, description) {
  const text = layout('',element('h1',{text:title}), description && element('p',{text:description,className:'muted'}));
  if (section === 'overview') return layout('page-head',text);
  const star = button('',()=>toggleFavorite(section),'secondary star',{id:'favorite'});
  updateStar(star);
  return layout('page-head',text,star);
}

function card(title, rhs, ...content) {
  return element('section',{className:'card stack-sm'},
    title && layout('card-heading',element('h2',{text:title}),rhs),...content);
}

function tag(text, kind) {
  return element('span',{text,className:'tag',attrs:{'data-kind':kind || 'ready'}});
}

function dateLabel(date) {
  return date.split('-').reverse().join('.');
}

function periodLabel(range, timezone) {
  const text = !range.from ? 'За всё время по '+dateLabel(range.to)
    : range.from === range.to ? dateLabel(range.to) : dateLabel(range.from)+' — '+dateLabel(range.to);
  return text+' · '+timezone.replace('Europe/Moscow','Москва');
}

function periodControls(data, onChange) {
  const controls = layout('periods', ['today','yesterday','7','30','90','all','custom'].map(value=>
    button(periodLabels[value],()=>value === 'custom' ? showCustom() : onChange({period:value}),
      'period-button',{'aria-pressed':String(period.period === value)})));
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','Период аналитики');
  const form = element('form',{className:'date-form'});
  form.hidden = period.period !== 'custom';
  const from = element('input',{attrs:{type:'date',name:'from',required:'',min:'2000-01-01',max:'9998-12-31'}});
  const to = element('input',{attrs:{type:'date',name:'to',required:'',min:'2000-01-01',max:'9998-12-31'}});
  from.value = period.from ?? data?.range?.from ?? '';
  to.value = period.to ?? data?.range?.to ?? '';
  form.append(element('label',{text:'Начало'},from),element('label',{text:'Конец'},to),submit('Показать'));
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if (from.value > to.value) {
      to.setCustomValidity('Дата окончания должна быть позже начала или совпадать с ним');
      to.reportValidity();
    } else onChange({period:'custom',from:from.value,to:to.value});
  });
  for (const input of [from,to]) input.addEventListener('input',()=>to.setCustomValidity(''));
  function showCustom() {
    form.hidden = false;
    from.focus();
  }
  return layout('period-area',controls,form);
}

function metricCards(metrics, ids) {
  return layout('metrics',ids.filter(id=>id in metrics).map(id=>{
    const metric = metrics[id];
    const children = [
      element('span',{text:metricLabels[id],className:'metric-label'}),
      element('strong',{text:formatNumber.format(metric.value),className:'metric-value'}),
      element('small',{text:metric.period ? 'За выбранный период' : 'Сейчас',className:'metric-hint'}),
    ];
    if (session.sections.includes(metric.section) && section !== metric.section) {
      const item = link(metric.section,undefined,'metric');
      item.append(...children);
      return item;
    }
    return layout('metric',children);
  }));
}

function serviceRows(data) {
  if (!data) return message('Состояние сервисов пока недоступно.');
  return layout('checks',Object.entries(checks).map(([key,label])=>
    layout('check-row',element('span',{text:label}),tag(healthLabels[data.checks[key]],data.checks[key]))));
}

function shortcut(target, title, text) {
  const item = link(target,undefined,'action-link');
  item.append(element('span',{text:title}));
  if (text) item.append(element('small',{text}));
  return item;
}

async function dashboard(container, latest, signal, target) {
  const isHome = target === 'overview';
  const metricTitle = isHome ? 'Ключевые показатели' : 'Показатели платформы';
  const metricsContent = layout('stack-sm',message('Загружаем показатели…'));
  const analyticsCard = card(metricTitle,undefined,metricsContent);
  const extra = layout('overview-pair');
  const detail = layout('stack');
  const disclosure = isHome&&session.sections.includes('analytics')&&element('details',{className:'panel overview-details'},
    element('summary',{text:'Показатели по разделам'}),detail);
  container.append(analyticsCard,isHome?extra:detail);
  if(disclosure) container.append(disclosure);
  if (isHome) {
    const quick = card('Быстрые действия',work.quick());
    const status = card('Состояние сервисов',link('status','Подробнее'),message('Проверяем доступность…'));
    extra.append(quick,status);
    void api('/status',{signal}).then(data=>{
      if (!latest()) return;
      status.lastElementChild.remove();
      if (data.maintenance) status.append(message('Технические работы включены.','notice warning'));
      status.append(serviceRows(data));
    }).catch(error=>{
      if (latest() && error.name !== 'AbortError')
        status.lastElementChild.replaceWith(message(error.message,'notice error','alert'));
    });
    const actions = [
      ['reports','Открыть жалобы','reports'],['support','Ошибки и обратная связь'],['corrections','Посмотреть исправления','corrections'],
      ['catalog','Найти позицию в каталоге'],['maintenance','Управлять техработами'],
      ['analytics','Посмотреть аналитику'],['status','Проверить сервисы'],['events','Посмотреть мероприятия'],
    ];
    const relevant = actions.filter(([destination])=>session.sections.includes(destination)).slice(0,4);
    const renderShortcuts = metrics => {
      quick.querySelector('.action-links')?.remove();
      const items = relevant.map(([destination,label,key])=>shortcut(destination,label,
        key && metrics?.[key] ? formatNumber.format(metrics[key].value)+' в очереди' : undefined));
      quick.append(layout('action-links',items));
    };
    renderShortcuts();
    if (session.sections.includes('support')) {
      const summary=card('Критические ошибки за 24 часа',shortcut('support','Открыть центр ошибок'),message('Загружаем…'));
      container.append(summary);
      api('/support/critical',{signal}).then(result=>{
        if(latest()) summary.lastElementChild.replaceWith(message(
          result.occurrences+' событий · '+result.groups+' групп ошибок'));
      }).catch(error=>{
        if(latest()&&error.name!=='AbortError') summary.lastElementChild.replaceWith(message(error.message,'notice error','alert'));
      });
    }
    analyticsCard.addEventListener('metrics:ready',event=>renderShortcuts(event.detail));
  }
  let data;
  let requestNumber = 0;
  let metricsRequest;
  let applied = period;
  if(disclosure) disclosure.addEventListener('toggle',()=>{
    if(disclosure.open&&data) readSummary(applied);
  });
  function readSummary(selection) {
    const request = requestNumber;
    return work.platform.summary(detail,selection,signal,()=>latest()&&disclosure.open&&request===requestNumber);
  }
  async function refresh(next) {
    const currentRequest = ++requestNumber;
    metricsRequest?.abort();
    metricsRequest = new AbortController();
    const currentSignal = AbortSignal.any ? AbortSignal.any([signal,metricsRequest.signal]) : signal;
    period = next;
    const focusedLabel = document.activeElement?.closest('.periods') ? document.activeElement.textContent : undefined;
    metricsContent.setAttribute('aria-busy','true');
    let controls = periodControls(data,refresh);
    metricsContent.replaceChildren(controls,message('Загружаем показатели…'));
    if (focusedLabel) [...controls.querySelectorAll('button')].find(button=>button.textContent===focusedLabel)?.focus();
    try {
      const result = await api('/'+target+'?'+new URLSearchParams(next),{signal:currentSignal});
      if (!latest() || currentRequest !== requestNumber) return;
      applied = next;
      data = result;
      const allIds = Object.keys(metricLabels);
      const mainIds = ['registrations','checkins','reports','catalog','users','pets','venues','corrections'];
      const ids = isHome ? mainIds.filter(key=>key in result.metrics).slice(0,4) : allIds;
      metricsContent.lastElementChild.replaceWith(
        layout('stack-sm',element('p',{text:periodLabel(result.range,result.timezone),className:'muted small'}),
          metricCards(result.metrics, ids)));
      const from = controls.querySelector('[name="from"]');
      const to = controls.querySelector('[name="to"]');
      if (!from.value) from.value = result.range.from ?? result.range.to;
      if (!to.value) to.value = result.range.to;
      analyticsCard.dispatchEvent(new CustomEvent('metrics:ready',{detail:result.metrics}));
      if (!isHome) void work.platform.analytics(detail,next,currentSignal,()=>latest()&&currentRequest===requestNumber);
      if(disclosure?.open) void readSummary(next);
    } catch (error) {
      if (!latest() || currentRequest !== requestNumber || error.name === 'AbortError') return;
      period = applied;
      controls = periodControls(data,refresh);
      metricsContent.replaceChildren(controls,message(error.message,'notice error','alert'),button('Повторить',()=>refresh(next)));
    } finally {
      if (latest() && currentRequest === requestNumber) metricsContent.setAttribute('aria-busy','false');
    }
  }
  await refresh(period);
}

function pagination(page, more, load) {
  return layout('page-controls',
    page > 1 && button('Назад',()=>load(page-1)),
    element('span',{text:'Страница '+page,className:'muted small'}),
    more && button('Дальше',()=>load(page+1)));
}

const listStates = {users:['active','restricted','suspended'],reports:['pending','needs_info','resolved','rejected'],
  corrections:['pending','needs_info','accepted','rejected'],proposals:['pending','accepted','rejected'],
  catalog:['verified','pending','rejected','merged'],breweries:['verified','pending','rejected','archived'],
  venues:['verified','pending','hidden'],events:['draft','published','scheduled','finished','cancelled','archived'],badges:['active','inactive']};
const listColumns={
  catalog:{breweryName:'Пивоварня',styleName:'Стиль',abv:'Крепость, %',packaging:'Упаковка',volumeMl:'Объём, мл'},
  breweries:{city:'Город',country:'Страна'},venues:{city:'Город',address:'Адрес'},
  users:{detail:'Никнейм',createdAt:'Регистрация',lastActivity:'Последняя активность',emailVerified:'Подтверждена почта'},
  reports:{priority:'Приоритет',assignedLogin:'Ответственный'},proposals:{detail:'Пивоварня'},events:{detail:'Организатор'},
};

function listing(container, target, id, latest, signal) {
  const table = card('',undefined,message('Загружаем записи…'));
  const content = layout('stack-sm');
  container.append(table);
  let search = '';
  let currentPage=null;
  const columnLabels={title:target==='users'?'Имя':'Название',...listColumns[target],state:'Статус'};
  const optional=Object.entries(columnLabels).filter(([key])=>key!=='title');
  const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session.timezone});
  const storageKey='krapiva-admin-list:'+session.environment.id+':'+session.login+':'+target;
  let preferences;
  try { preferences=JSON.parse(localStorage.getItem(storageKey)); } catch {}
  const view=element('input',{attrs:{type:'checkbox'}});
  view.checked=preferences?.table===true;
  const toggles=Object.fromEntries(optional.map(([key,label])=>{
    const control=element('input',{attrs:{type:'checkbox',name:key,'aria-label':'Столбец '+label}});
    control.checked=Array.isArray(preferences?.columns)?preferences.columns.includes(key):true;
    return [key,control];
  }));
  const canExport=['catalog','breweries','venues'].includes(target)&&['super_admin','administrator','content_manager'].includes(session.role);
  const exportPage=canExport&&button('Скачать страницу CSV',()=>{
    if(!currentPage) return;
    const columns=selectedColumns();
    const verified=currentPage.items.filter(item=>item.state==='verified');
    downloadCsv([columns.map(key=>columnLabels[key]),...verified.map(item=>columns.map(key=>columnValue(item,key)))],
      'krapiva-'+target+'-'+currentPage.page+'.csv');
  });
  if(exportPage) exportPage.disabled=true;
  const contact=target==='users'&&['super_admin','administrator'].includes(session.role);
  const searchField = element('input',{attrs:{type:'search',placeholder:contact?'Имя, никнейм или почта':'Найти в разделе',
    'aria-label':'Найти в разделе',maxlength:'100'}});
  const options=(name,values)=>element('select',{attrs:{'aria-label':name}},Object.entries(values)
    .map(([value,text])=>element('option',{text,attrs:{value}})));
  const states=listStates[target]&&options('Статус',{'':'Все статусы',
    ...Object.fromEntries(listStates[target].map(key=>[key,stateLabels[key]]))});
  const subject=target==='reports'&&options('Тип жалобы',{'':'Все типы',user:'Профили',checkin:'Чекины',
    comment:'Комментарии',photo:'Фотографии',companion:'Отметки в чекинах',venue:'Заведения',position:'Позиции'});
  const quality=target==='catalog'&&options('Качество карточек',{'':'Все карточки',incomplete:'С неполными полями',
    no_barcode:'Без подтверждённого штрихкода',no_image:'Без изображения',code_conflict:'Конфликт штрихкодов'});
  const priority=target==='reports'&&options('Приоритет',{'':'Все приоритеты',...reportPriorityLabels});
  const assignment=target==='reports'&&options('Ответственный',{'':'Все ответственные',mine:'Назначены мне',unassigned:'Без ответственного'});
  const order=target!=='reports'&&options('Сортировка',{name:'По имени',name_desc:'По имени в обратном порядке',
    ...(target==='users'?{recent:'Сначала новые',active:'По последней активности'}:{})});
  if (id) table.replaceChildren(link(target,'Все записи'),content);
  else {
    const form = element('form',{className:'list-form'},searchField,submit('Найти','secondary'));
    const filters = [states,quality,subject,priority,assignment,order].filter(Boolean);
    for (const filter of filters) filter.addEventListener('change',()=>{void load(1);});
    form.addEventListener('submit',event=>{event.preventDefault(); search = searchField.value.trim(); void load(1);});
    const actions = [form, work.add(target)].filter(Boolean);
    const columnsBox=layout('toolbar',optional.map(([key,label])=>element('label',{className:'check-field',text:label},toggles[key])));
    columnsBox.hidden=!view.checked;
    const appearance=element('details',{className:'list-appearance'},element('summary',{text:'Вид списка'}),layout('stack-sm',
      element('label',{className:'check-field',text:'Показать таблицей'},view),columnsBox,
      exportPage&&layout('toolbar',exportPage,message('В файл попадут подтверждённые записи текущей страницы.','muted small'))));
    appearance.addEventListener('change',()=>{
      columnsBox.hidden=!view.checked;
      try { localStorage.setItem(storageKey,JSON.stringify({table:view.checked,columns:selectedColumns()})); } catch {}
      if(currentPage) paint(currentPage);
    });
    table.replaceChildren(layout('toolbar list-toolbar',actions),...(filters.length?[layout('toolbar list-filters',filters)]:[]),appearance,content);
  }
  let request = 0;
  async function load(page) {
    const count = ++request;
    currentPage=null;
    if(exportPage) exportPage.disabled=true;
    content.replaceChildren(message('Загружаем записи…'));
    try {
      const query = new URLSearchParams({page:String(page),q:search,record:id});
      if(states?.value) query.set('state',states.value);
      if(quality?.value) query.set('quality',quality.value);
      if(subject?.value) query.set('subject',subject.value);
      if(priority?.value) query.set('priority',priority.value);
      if(assignment?.value) query.set('assignment',assignment.value);
      if(order?.value) query.set('sort',order.value);
      const data = await api('/sections/'+target+'?'+query,{signal});
      if (!latest() || count !== request) return;
      currentPage=data;
      paint(data);
    } catch (error) {
      if (latest() && count === request && error.name !== 'AbortError')
        content.replaceChildren(message(error.message,'notice error','alert'),button('Повторить',()=>load(page)));
    }
  }
  function selectedColumns() {
    return ['title',...Object.entries(toggles).filter(([,control])=>control.checked).map(([key])=>key)];
  }
  function columnValue(item,key) {
    switch(key) {
      case 'state': return stateLabels[item.state]??'';
      case 'emailVerified': return item.emailVerified?'Да':'Нет';
      case 'createdAt':
      case 'lastActivity': return item[key]?dateFormat.format(new Date(item[key])):'';
      case 'priority': return reportPriorityLabels[item.priority]??'';
      default: return item[key]??'';
    }
  }
  function paint(data) {
    content.replaceChildren();
    if(exportPage) exportPage.disabled=!data.items.some(item=>item.state==='verified');
    if(!data.items.length) content.append(message('Записи не найдены.'));
    else if(!id&&view.checked) {
      const columns=selectedColumns();
      const headers=columns.map(key=>element('th',{text:columnLabels[key],attrs:{scope:'col'}}));
      const rows=data.items.map(item=>element('tr',{},columns.map(key=>key==='title'
        ? element('th',{attrs:{scope:'row'}},link(target,item.title,undefined,item.id))
        : element('td',{text:columnValue(item,key)}))));
      content.append(layout('table-scroll',element('table',{attrs:{'aria-label':titles[target]}},
        element('thead',{},element('tr',{},headers)),element('tbody',{},rows))));
    } else {
      const rows=data.items.map(item=>{
        const detail=target==='reports'
          ? [item.priority==='urgent'?'Срочная':null,item.assignedLogin??'Без ответственного'].filter(Boolean).join(' · ')
          : item.detail;
        const info = layout('stack-sm',element('h3',{text:item.title}),
          detail && element('p',{text:detail,className:'muted small'}),
          target==='users'&&element('p',{text:userMeta(item),className:'muted small'}),
          id && element('p',{text:'Номер записи: '+item.id,className:'muted small'}));
        const title = info.querySelector('h3');
        if (!id) title.replaceChildren(link(target,item.title,undefined,item.id));
        return element('li',{className:'record'},info,stateLabels[item.state] && tag(stateLabels[item.state],item.state==='hidden'?'unknown':'ready'));
      });
      content.append(element('ul',{className:'record-list'},rows));
    }
    if (data.page > 1 || data.more) content.append(pagination(data.page,data.more,load));
  }
  function userMeta(item) {
    return ['Регистрация '+dateFormat.format(new Date(item.createdAt)),
      item.lastActivity?'Активность '+dateFormat.format(new Date(item.lastActivity)):null,
      item.emailVerified?'Почта подтверждена':'Почта не подтверждена'].filter(Boolean).join(' · ');
  }
  return load(1);
}

function showAction(title, build) {
  const heading = $('#action-title');
  heading.textContent = title;
  const panel = $('#action-content');
  panel.replaceChildren(build());
  if (!actionDialog.open) actionDialog.showModal();
  heading.focus();
}

function proofForm(description, submitLabel, send) {
  const form = element('form',{className:'stack-sm'});
  const password = element('input',{attrs:{type:'password',name:'password',required:'',maxlength:'128',autocomplete:'current-password'}});
  const code = element('input',{attrs:{name:'code',required:'',pattern:'[0-9]{6}',maxlength:'6',inputmode:'numeric',autocomplete:'one-time-code'}});
  const result = message('','notice error','alert');
  result.hidden = true;
  const confirm = submit(submitLabel);
  form.append(element('p',{text:description}),element('p',{text:'Возьмите новый код из приложения подтверждения.',className:'muted small'}),
    element('label',{text:'Пароль'},password), element('label',{text:'Свежий код'},code), result,confirm);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    result.hidden = true;
    confirm.disabled = true;
    try {await send({password:password.value,code:code.value});}
    catch (error) {
      code.value = '';
      result.textContent = error.message;
      result.hidden = false;
      code.focus();
    } finally {confirm.disabled = false;}
  });
  return form;
}

function chooseEnvironment() {
  showAction('Сменить окружение',()=>{
    const options = session.environments.filter(item=>item.id!==session.environment.id).map(item=>
      button(item.label+(item.stage==='production'?' · Рабочее':''),()=>selectEnvironment(item),'secondary env-choice'));
    return layout('stack-sm',element('p',{text:'Сейчас открыто окружение «'+session.environment.label+'».'}),options);
  });
}

function selectEnvironment(target) {
  const critical = target.stage === 'production' || session.environment.stage === 'production';
  const title = 'Открыть «'+target.label+'»';
  async function check(proof = {}) {
    const view = $('#action-content').firstElementChild;
    const {url} = await api('/environments/check',{method:'POST',body:{id:target.id,...proof}});
    if (!actionDialog.open || $('#action-content').firstElementChild !== view) return;
    showAction(title,()=>layout('stack-sm',
      message('Окружение доступно. Оно откроется в новой вкладке. Если возникнет ошибка, вернитесь сюда.'),
      element('a',{text:'Открыть окружение',className:'primary',
        attrs:{href:url,target:'_blank',rel:'noopener noreferrer'}})));
  }
  if (critical) {
    showAction(title,()=>proofForm('Переход затрагивает рабочее окружение. Подтвердите личность.',
      'Проверить доступность',check));
    return;
  }
  showAction(title,()=>message('Проверяем доступность…'));
  const view = $('#action-content').firstElementChild;
  void check().catch(error=> {
    if (actionDialog.open && $('#action-content').firstElementChild === view)
      showAction(title,()=>message(error.message,'notice error','alert'));
  });
}

function status(container, latest, signal) {
  const body = layout('stack-sm',message('Проверяем доступность…'));
  container.append(card('Основные сервисы',button('Проверить снова',()=>load()),body));
  let run = 0;
  async function load() {
    const current = ++run;
    body.replaceChildren(message('Проверяем доступность…'));
    try {
      const data = await api('/status',{signal});
      if (!latest() || current !== run) return;
      body.replaceChildren(serviceRows(data));
      if (data.maintenance !== null) body.append(message(data.maintenance ?
        'Технические работы включены.' : 'Приложение работает в обычном режиме.',data.maintenance ? 'notice warning' : 'muted'));
      const {diagnostics}=data;
      const date=value=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session.timezone}).format(new Date(value));
      const checks=values=>layout('checks',values.map(([label,value])=>layout('check-row',
        element('span',{text:label}),element('strong',{text:value}))));
      body.append(card('Версии',undefined,checks([
        ['Сервер',data.serverVersion],['Дистрибутив Android',data.androidRelease
          ? data.androidRelease.version+' (сборка '+data.androidRelease.build+')' : 'Нет сведений о дистрибутиве'],
        ['Минимальный номер сборки приложения',data.minimum||'Не задан'],
        ['Рекомендуемый номер сборки приложения',data.recommended||'Не задан'],
      ])),card('Фоновые задачи',undefined,checks([
        ['Удаление аккаунтов по запросу',diagnostics?.job?(
          (diagnostics.job.result==='success'?'Последний запуск успешен':'Ошибка последнего запуска')+' · '+date(diagnostics.job.finishedAt)
        ):'Нет сведений о запуске'],
      ])),card('Ошибки сервера за 48 часов',undefined,...(diagnostics?.errors.length?
        diagnostics.errors.map(error=>layout('check-row',element('span',{text:apiMetricLabels[error.metric]??'Сервис'}),
          element('strong',{text:formatNumber.format(error.failures)+' · '+date(error.hour)}))):
        [message(diagnostics?'В измеряемых запросах ошибок нет.':'Измерения недоступны.')])));
    } catch (error) {
      if (latest() && current === run && error.name !== 'AbortError')
        body.replaceChildren(message(error.message,'notice error','alert'));
    }
  }
  return load();
}

async function maintenancePage(container, latest, signal) {
  const box = card('Доступ к приложению',undefined,message('Загружаем состояние…'));
  container.append(box);
  const data = await api('/maintenance',{signal});
  if (!latest()) return;
  box.lastElementChild.remove();
  box.append(tag(data.enabled?'Технические работы включены':'Приложение доступно',data.enabled?'unknown':'ready'),
    message('Во время работ основные функции приложения временно недоступны. Вход, запрос удаления аккаунта и эта панель остаются доступны.'));
  const action = data.enabled ? 'disable' : 'enable';
  const label = data.enabled ? 'Завершить техработы' : 'Включить техработы';
  box.append(layout('toolbar',button(label,()=>confirm(action,label),'primary'),
    data.previousEnabled !== null && button('Вернуть прежний режим',()=>confirm('rollback','Вернуть прежний режим'))));
  function confirm(action, label) {
    const willEnable = action === 'enable' || action === 'rollback' && data.previousEnabled;
    const description = 'Окружение «'+session.environment.label+'». '+(willEnable
      ? 'Основные функции приложения станут временно недоступны.'
      : 'Пользователи снова смогут открыть основные функции приложения.');
    showAction(label,()=>proofForm(description,label,async proof=>{
      await api('/maintenance',{method:'POST',body:{action,version:data.version,...proof}});
      actionDialog.close();
      render(willEnable?'Технические работы включены.':'Доступ к приложению восстановлен.');
    }));
  }
}

function advanced(container) {
  const scope = session.environment;
  const envRows = session.environments.map(item=>layout('check-row',
    element('span',{text:item.label}),
    tag(item.id===scope.id?'Активное':item.stage==='production'?'Рабочее':'Доступно для проверки',
      item.stage==='production'?'unknown':'ready')));
  const timezone = session.timezone.replace('Europe/Moscow','Москва');
  container.append(card('Окружения',session.environments.length > 1 && button('Сменить окружение',chooseEnvironment),
    layout('checks',envRows)),card('Часовой пояс отчётов',undefined,element('p',{text:timezone})),
    card('Безопасность',undefined,layout('toolbar',button('Завершить все свои сеансы',()=>showAction('Завершить все сеансы',
      ()=>proofForm('Панель выйдет из вашей учётной записи на всех устройствах.','Завершить сеансы',async proof=>{
        await api('/sessions/revoke',{method:'POST',body:proof}); showLogin();
      }))))));
}

function audit(container, latest, signal) {
  const results = layout('stack-sm');
  const input = element('input',{attrs:{type:'search',placeholder:'Логин администратора','aria-label':'Логин администратора',maxlength:'100'}});
  const form = element('form',{className:'list-form'},input,submit('Найти','secondary'));
  let query = '';
  let run = 0;
  form.addEventListener('submit',event=>{event.preventDefault(); query=input.value.trim(); void load(1);});
  container.append(card('',undefined,form,results));
  async function load(page) {
    const current = ++run;
    results.replaceChildren(message('Загружаем журнал…'));
    try {
      const data = await api('/audit?'+new URLSearchParams({q:query,page:String(page)}),{signal});
      if (!latest() || current !== run) return;
      const time = new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session.timezone});
      const head = element('thead',{},element('tr',{},['Время','Администратор','Действие','Результат','Сведения']
        .map(text=>element('th',{text,attrs:{scope:'col'}}))));
      const rows = data.items.map(entry=>element('tr',{},[
        time.format(new Date(entry.createdAt)),entry.login ?? 'Система',auditLabels[entry.action] ?? 'Действие',
        entry.result === 'success' ? 'Выполнено' : 'Отклонено',
      ].map(text=>element('td',{text})),element('td',{},button('Запись',()=>showAction('Сведения о действии',()=>auditDetails(entry)),'quiet'))));
      results.replaceChildren(rows.length ? layout('table-scroll',element('table',{},head,element('tbody',{},rows)))
        : message('Записей нет.'));
      if (page > 1 || data.more) results.append(pagination(page,data.more,load));
    } catch (error) {
      if (latest() && current === run && error.name !== 'AbortError')
        results.replaceChildren(message(error.message,'notice error','alert'));
    }
  }
  return load(1);
}

function auditDetails(entry) {
  const labels={enabled:'Доступ',name:'Название',state:'Состояние',version:'Версия',status:'Статус',price:'Цена',role:'Роль',
    balance:'Баланс',social:'Социальные функции',pets:'Питомцы',nearby:'Находки рядом',minimum:'Минимальная версия',
    recommended:'Рекомендуемая версия',delta:'Корректировка',count:'Количество'};
  function state(title,value) {
    const items=Object.entries(value??{}).filter(([key,data])=>key in labels&&['boolean','number','string'].includes(typeof data))
      .map(([key,data])=>layout('check-row',element('span',{text:labels[key]}),
        element('strong',{text:typeof data==='boolean'?(data?'Да':'Нет'):roleLabels[data]??stateLabels[data]??String(data)})));
    return items.length&&card(title,undefined,...items);
  }
  return layout('stack-sm',element('p',{text:auditLabels[entry.action]??'Действие'}),
    entry.login&&message('Администратор: '+entry.login+' · '+(roleLabels[entry.role]??'')),
    entry.reason&&message('Причина: '+entry.reason),
    entry.entityId&&message('Номер записи: '+entry.entityId,'muted small'),
    state('Прежние значения',entry.before),state('Новые значения',entry.after));
}

async function render(notification) {
  if (!session) return;
  const current = ++generation;
  viewRequest?.abort();
  viewRequest = new AbortController();
  const {signal} = viewRequest;
  const latest = () => generation === current;
  const {target,id} = routeFromHash();
  section = target;
  document.title = titles[target]+' · KraPiva Admin';
  renderNavigation();
  const container = layout('stack');
  main.replaceChildren(heading(titles[target]));
  if (notification) main.append(message(notification,'notice'));
  main.append(container);
  main.setAttribute('aria-busy','true');
  try {
    if (target==='overview' || target==='analytics') await dashboard(container,latest,signal,target);
    else if (target==='status') await status(container,latest,signal);
    else if (target==='maintenance') await maintenancePage(container,latest,signal);
    else if (target==='advanced') advanced(container);
    else if (target==='pets'&&!id) await work.shop.page(container,latest,signal);
    else if (target==='settings') await work.platform.settings(container,latest,signal);
    else if (target==='announcements') await work.platform.announcements(container,latest,signal);
    else if (target==='support') await support.page(container,latest,signal);
    else if (target==='help') await help.page(container,latest,signal);
    else if (target==='wallet') await work.shop.walletPage(container,latest,signal);
    else if (target==='team') await team(container,latest,signal);
    else if (target==='audit') await audit(container,latest,signal);
    else if (id && work.handles(target)) await work.openDetail(target,id,container,latest,signal);
    else await listing(container,target,id,latest,signal);
  } catch (error) {
    if (latest() && error.name !== 'AbortError')
      container.replaceChildren(message(error.message,'notice error','alert'),button('Повторить',()=>render()));
  } finally {
    if (latest()) main.setAttribute('aria-busy','false');
  }
}

function openSearch() {
  if (!session || actionDialog.open) return;
  if (!searchDialog.open) searchDialog.showModal();
  searchInput.focus();
  renderSearch();
}

function renderSearch() {
  const current = ++searchGeneration;
  clearTimeout(searchTimer);
  searchRequest?.abort();
  const results = $('#search-results');
  const query = searchInput.value.trim();
  const normalized = query.toLocaleLowerCase('ru').replaceAll('ё','е');
  const destinations = session.sections.filter(target=>query
    ? (titles[target]+' '+(searchAliases[target] ?? '')).toLocaleLowerCase('ru').replaceAll('ё','е').includes(normalized)
    : ['overview','analytics','catalog','reports','status','maintenance'].includes(target) || favorites.includes(target));
  const matchedLinks = destinations.map(target=>searchLink(target,titles[target]));
  results.replaceChildren();
  if (matchedLinks.length) results.append(element('h3',{text:'Разделы'}),...matchedLinks);
  if (query.length < 2) {
    if (!matchedLinks.length) results.append(message('Введите ещё хотя бы один знак.'));
    return;
  }
  const records = layout('stack-sm',message('Ищем записи…'));
  results.append(records);
  searchTimer = setTimeout(async ()=>{
    searchRequest = new AbortController();
    try {
      const data = await api('/search?'+new URLSearchParams({q:query}),{signal:searchRequest.signal});
      if (current !== searchGeneration || !searchDialog.open) return;
      records.replaceChildren();
      if (!data.items.length && !matchedLinks.length) records.append(message('Ничего не найдено.'));
      if (data.items.length) records.append(element('h3',{text:'Записи'}),...data.items.map(item=>
        searchLink(item.section,item.title,item.id,[titles[item.section],item.detail].filter(Boolean).join(' · '))));
    } catch (error) {
      if (current === searchGeneration && searchDialog.open && error.name !== 'AbortError')
        records.replaceChildren(message(error.message,'notice error','alert'));
    }
  },250);
}

function searchLink(target, title, id, subtitle) {
  const item = link(target,undefined,'action-link',id);
  item.append(element('span',{text:title}));
  if (subtitle) item.append(element('small',{text:subtitle}));
  item.addEventListener('click',()=>{searchDialog.close(); closeMenu();});
  return item;
}

$('#login-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const form = event.currentTarget;
  const control = form.querySelector('button');
  const result = $('#login-error');
  result.hidden = true;
  control.disabled = true;
  try {
    await api('/login',{method:'POST',body:Object.fromEntries(new FormData(form))});
    form.reset();
    setSession(await api('/session'));
    main.focus();
  } catch (error) {
    result.textContent = error.message;
    result.hidden = false;
    form.elements.code.value = '';
    form.elements.code.focus();
  } finally {control.disabled = false;}
});

$('#logout').addEventListener('click',async ()=>{
  try {await api('/session',{method:'DELETE'}); showLogin();}
  catch (error) {if (session) showAction('Выход',()=>message(error.message,'notice error','alert'));}
});
$('#menu').addEventListener('click',()=>{
  const open = $('#sidebar').classList.toggle('open');
  $('#menu').setAttribute('aria-expanded',String(open));
});
$('#theme').addEventListener('click',()=>storeTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
$('#environment').addEventListener('click',chooseEnvironment);
$('#open-search').addEventListener('click',openSearch);
searchInput.addEventListener('input',renderSearch);
searchDialog.addEventListener('close',()=>{
  clearTimeout(searchTimer);
  searchRequest?.abort();
  searchInput.value = '';
});
actionDialog.addEventListener('close',()=>{
  if (!actionDialog.open) $('#action-content').replaceChildren();
});
for (const dialog of [searchDialog,actionDialog])
  dialog.querySelector('[data-close]').addEventListener('click',()=>dialog.close());
document.addEventListener('keydown',event=>{
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='k' && session && !actionDialog.open) {
    event.preventDefault(); openSearch();
  }
  if (event.key==='Escape') closeMenu();
});
window.addEventListener('hashchange',()=>{
  if (location.hash.startsWith('#setup/')) {void enrollment(location.hash.slice(7)); return;}
  render();
  if (session) main.focus();
});

const help = helpTools({element,layout,button,message,card,api,proofForm,showAction,actionDialog});
const support = supportTools({element,layout,button,message,card,api,proofForm,showAction,actionDialog,session:()=>session});
const work = platformWorkflows({element,layout,button,submit,message,link,api,card,proofForm,showAction,actionDialog,
  session:()=>session,render});
storeTheme(saved('krapiva-admin-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'));
async function boot() {
  if (location.hash.startsWith('#setup/')) {await enrollment(location.hash.slice(7)); return;}
  try {setSession(await api('/session'));}
  catch (error) {
    if (error.status === 401) showLogin();
    else $('#boot').replaceChildren(message(error.message,'notice error','alert'),button('Повторить',boot));
  }
}
void boot();

function roleSelect(value = 'administrator', label = 'Роль') {
  const select = element('select',{attrs:{name:'role','aria-label':label}},Object.entries(roleLabels).map(([id,label])=>
    element('option',{text:label,attrs:{value:id}})));
  select.value = value;
  return select;
}

function showAccessLink(title, response) {
  const url = new URL('/admin/#setup/'+response.token,location.origin).href;
  showAction(title,()=>{
    const field = element('input',{attrs:{readonly:'',value:url,'aria-label':'Одноразовая ссылка'}});
    const feedback = message('');
    const copy = button('Скопировать ссылку',async()=>{
      try {
        await navigator.clipboard.writeText(url);
        feedback.textContent = 'Ссылка скопирована.';
      } catch {
        field.select();
        feedback.textContent = 'Скопируйте выделенную ссылку.';
      }
    },'primary');
    const expires = new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:session.timezone})
      .format(new Date(response.expiresAt));
    return layout('stack-sm',element('p',{text:'Передайте ссылку только нужному человеку. Она действует до '+expires+'.'}),
      field,layout('toolbar',copy),feedback);
  });
}

async function team(container, latest, signal) {
  const content = layout('stack-sm',message('Загружаем команду…'));
  container.append(card('Доступ к панели',button('Пригласить',invite,'primary'),content));
  async function load() {
    const data = await api('/team',{signal});
    if (!latest()) return;
    const records = data.items.map(item=>{
      const state = item.kind === 'invitation' ? 'Ожидает приглашения'
        : item.kind === 'recovery' ? 'Ожидает восстановления' : item.active ? 'Доступ открыт' : 'Доступ закрыт';
      const name = item.login === session.login ? item.login+' · Вы' : item.login;
      const info = layout('stack-sm',element('h3',{text:name}),element('p',{text:roleLabels[item.role],className:'muted small'}));
      return element('li',{className:'record'},
        info,layout('toolbar',tag(state,item.active?'ready':'unknown'),item.login!==session.login &&
          button('Управлять',()=>manage(item),'secondary',{'aria-label':'Управлять доступом '+item.login})));
    });
    content.replaceChildren(element('ul',{className:'record-list'},records));
  }
  function invite() {
    const login = element('input',{attrs:{name:'login',minlength:'3',maxlength:'48',required:'',pattern:'[a-z0-9][a-z0-9_.\\-]{2,47}',autocapitalize:'none'}});
    const role = roleSelect();
    const form = proofForm('Новый администратор сам задаст пароль и подключит приложение для кодов.',
      'Создать ссылку',async proof=>{
        const response = await api('/team/invite',{method:'POST',body:{...proof,login:login.value,role:role.value}});
        showAccessLink('Приглашение готово',response);
        await load();
      });
    form.prepend(element('label',{text:'Логин нового администратора'},login),element('label',{text:'Роль'},role));
    showAction('Пригласить администратора',()=>form);
  }
  function manage(item) {
    const actions = item.kind === 'invitation' ? [['cancel','Отменить приглашение']]
      : item.active ? [['role','Сменить роль'],['recover','Восстановить пароль и коды'],['revoke','Закрыть доступ']]
      : [['restore','Выдать новую ссылку'],...(item.kind==='recovery'?[['cancel','Отменить ссылку']]:[])];
    showAction('Доступ · '+item.login,()=>layout('stack-sm',actions.map(([id,label])=>
      button(label,()=>decide(item,id,label)))));
  }
  function decide(item,action,label) {
    const role = roleSelect(item.role,'Новая роль');
    const description = action === 'cancel' ? 'Получатель больше не сможет открыть прежнюю ссылку.'
      : 'Действие относится к '+item.login+'. Открытые сеансы этой учётной записи завершатся.';
    const form = proofForm(description,label,async proof=>{
      const response = await api('/team/'+encodeURIComponent(item.login)+'/access',{method:'POST',body:{
        ...proof,action,...(action==='role'?{role:role.value}:{}),
      }});
      if (response.token) showAccessLink('Ссылка для восстановления',response);
      else actionDialog.close();
      await load();
    });
    if (action === 'role') form.prepend(element('label',{text:'Новая роль'},role));
    showAction(label,()=>form);
  }
  await load();
}

async function enrollment(token) {
  const box = $('#setup-content');
  $('#boot').hidden = true;
  $('#login').hidden = true;
  $('#app').hidden = true;
  $('#setup').hidden = false;
  function returnToLogin() {
    history.replaceState(null,'',location.pathname);
    $('#setup').hidden = true;
    showLogin();
  }
  box.replaceChildren(element('h1',{text:'Настройка доступа'}),message('Проверяем ссылку…'));
  try {
    const data = await api('/setup/options',{method:'POST',body:{token}});
    const password = element('input',{attrs:{type:'password',name:'password',required:'',minlength:'16',maxlength:'128',autocomplete:'new-password'}});
    const code = element('input',{attrs:{name:'code',required:'',pattern:'[0-9]{6}',maxlength:'6',inputmode:'numeric',autocomplete:'one-time-code'}});
    const buttonSubmit = submit('Подтвердить доступ');
    const errorLine = message('','notice error','alert');
    errorLine.hidden = true;
    const secret = element('input',{attrs:{value:data.key,readonly:'','aria-label':'Ключ для приложения кодов'}});
    const form = element('form',{className:'stack-sm'},
      element('p',{text:data.login+' · '+roleLabels[data.role]}),
      element('p',{text:'Добавьте ключ в приложение одноразовых кодов. Выберите код по времени, 6 цифр и 30 секунд.'}),
      element('label',{text:'Ключ для приложения кодов'},secret),
      element('label',{text:'Новый пароль (от 16 символов)'},password),
      element('label',{text:'Код из приложения'},code),errorLine,buttonSubmit);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      buttonSubmit.disabled = true;
      errorLine.hidden = true;
      try {
        await api('/setup/finish',{method:'POST',body:{token,password:password.value,code:code.value}});
        box.replaceChildren(element('h1',{text:'Доступ готов'}),message('Дождитесь нового кода в приложении и войдите.'),
          button('Перейти ко входу',returnToLogin,'primary'));
        history.replaceState(null,'',location.pathname);
      } catch (error) {
        errorLine.textContent = error.message;
        errorLine.hidden = false;
      } finally {
        buttonSubmit.disabled = false;
      }
    });
    box.replaceChildren(element('h1',{text:'Настройка доступа'}),form,button('Вернуться ко входу',returnToLogin,'quiet'));
  } catch (error) {
    box.replaceChildren(element('h1',{text:'Настройка доступа'}),message(error.message,'notice error','alert'),
      button('Вернуться ко входу',returnToLogin));
  }
}
