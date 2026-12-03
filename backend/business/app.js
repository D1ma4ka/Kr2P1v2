import {networkPages} from '/business/networks.js';
import {analyticsPages} from '/business/analytics.js';
import {communicationPages} from '/business/communications.js';
import {workspacePages} from '/business/workspace.js';
const $ = selector => document.querySelector(selector);
const view = $('#view');
const roles = {owner:'Владелец',manager:'Управляющий',editor:'Редактор'};
const kinds = {venue:'Заведение',brewery:'Пивоварня'};
const claimStates = {pending:'На рассмотрении',approved:'Одобрена',rejected:'Отклонена'};
const state = {organizations:[],org:null,page:'home',signedIn:false};
const pendingInvite = new URLSearchParams(location.hash.slice(1)).get('invite');
const date = value => new Date(value).toLocaleDateString('ru-RU');

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key,value] of Object.entries(props)) {
    if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2),value);
    else if (key in node && !key.startsWith('aria')) node[key] = value;
    else node.setAttribute(key,value);
  }
  node.append(...children.flat().filter(value => value != null && value !== false));
  return node;
}
const row = (...nodes) => el('div',{className:'row'},nodes);
const stack = (...nodes) => el('div',{className:'stack'},nodes);
const card = (...nodes) => el('section',{className:'card'},nodes);
const text = (value,className='') => el('p',{text:value,className});
const title = value => el('h1',{text:value});
const heading = value => el('h2',{text:value});
const button = (label,action,className='') => el('button',{type:'button',text:label,className,onclick:action});
const choice = (values,selected) => el('select',{},Object.entries(values).map(([value,label]) =>
  el('option',{value,text:label,selected:value===selected})));
const input = (props={}) => el('input',props);
const field = (label,control) => {
  control.setAttribute('aria-label',label);
  return el('label',{},el('span',{text:label}),control);
};
const equalsOrg = (one,two) => one?.id===two?.id && one?.kind===two?.kind;
const orgUrl = (org,suffix) => '/organizations/'+org.kind+'/'+org.id+suffix;

async function api(url,method='GET',body) {
  const response=await fetch('/business/api'+url,{method,headers:body===undefined?{}:{'content-type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)});
  if(response.status===204) return null;
  const data=await response.json();
  if(!response.ok) {
    const error=new Error(data.error?.message??'Запрос не выполнен');
    error.status=response.status;
    throw error;
  }
  return data;
}

let messageTimer;
function notify(message,isError=false) {
  clearTimeout(messageTimer);
  const target=$('#notice');
  target.className='card '+(isError?'error':'');
  target.textContent=message;
  target.hidden=false;
  messageTimer=setTimeout(()=>{target.hidden=true;},6500);
}
function action(fn) {
  return async event => {
    const target=event.currentTarget;
    if(target.disabled) return;
    target.disabled=true;
    try { await fn(); } catch(error) {
      if(error.status===401) {
        state.signedIn=false;
        state.org=null;
        render();
      }
      notify(error.message,true);
    } finally { target.disabled=false; }
  };
}
function form(nodes,label,onSubmit) {
  const submit=el('button',{type:'submit',className:'primary',text:label});
  const run=action(onSubmit);
  return el('form',{className:'stack',onsubmit:event=>{
    event.preventDefault();
    void run({currentTarget:submit});
  }},nodes,row(submit));
}

const themeLabels={system:'Тема системы',light:'Светлая тема',dark:'Тёмная тема'};
function controls() {
  const current=document.documentElement.dataset.theme;
  const theme=button(themeLabels[current],()=>{
    const next={system:'light',light:'dark',dark:'system'}[current];
    document.documentElement.dataset.theme=next;
    localStorage.setItem('krapiva-business-theme',next);
    controls();
    $('#account-controls button').focus();
  });
  const signOut=state.signedIn&&button('Выйти',action(async()=>{
    await api('/logout','POST');
    Object.assign(state,{organizations:[],org:null,page:'home',signedIn:false});
    render();
  }));
  $('#account-controls').replaceChildren(theme,...(signOut?[signOut]:[]));
}

function login() {
  const identifier=input({required:true,autocomplete:'username',maxLength:254});
  const password=input({type:'password',required:true,autocomplete:'current-password',maxLength:128});
  const panel=card(title('Вход в кабинет'),text('Используйте аккаунт KraPiva.','muted'),
    form([field('Почта или имя пользователя',identifier),field('Пароль',password)],'Войти',async()=>{
      await api('/login','POST',{identifier:identifier.value.trim(),password:password.value});
      await refresh();
    }));
  panel.classList.add('auth');
  view.replaceChildren(panel);
}
async function refresh(preferred=state.org) {
  const {items,images,qr,qrStudio,tv,menuImport,networks,scheduling,menuDesign,reports,pos}=await api('/organizations');
  state.images=images;state.qr=qr;state.qrStudio=qrStudio;state.tv=tv;state.menuImport=menuImport;state.networks=networks;state.scheduling=scheduling;state.menuDesign=menuDesign;state.reports=reports;state.pos=pos;
  state.organizations=items;
  state.org=items.find(org=>equalsOrg(org,preferred))??items[0]??null;
  state.signedIn=true;
  render();
}
function navigate(page,focus) {
  state.page=page;
  state.focus=focus;
  render();
}
const pagesUI={el,row,stack,card,text,title,heading,button,choice,input,field,api,action,form,notify,render,state,orgUrl};
const workspace=workspacePages(pagesUI);
const communications=communicationPages(pagesUI,workspace.upload);
const stats=analyticsPages(pagesUI);
function switchOrganization(id,page) {
  const target=state.organizations.find(item=>item.id===id);
  if(target) {
    state.org=target;
    navigate(page);
  }
}
const networkPage=networkPages({...pagesUI,refreshOrganization:refresh,switchOrganization});
const pages = {networks:['Сети заведений',networkPage,'network'],home:['Главная',home],menu:['Меню',workspace.menus,'venue'],assortment:['Ассортимент',workspace.assortment,'brewery'],
  analytics:['Аналитика',stats.analytics,'all'],publications:['Публикации',communications.publications,'all'],events:['Мероприятия',communications.events,'all'],profile:['Профиль',workspace.profile,'all'],staff:['Команда',team,'all'],claims:['Заявки',claims]};
let renderNumber=0;
function render() {
  const revision=++renderNumber;
  const sidebar=$('#sidebar'),navigation=$('#navigation');
  sidebar.hidden=!state.signedIn;
  controls();
  if(!state.signedIn) { login(); return; }
  const organizations=$('#organization');
  organizations.replaceChildren();
  if(state.organizations.length) {
    const selector=choice(Object.fromEntries(state.organizations.map((org,index)=>[index,org.name])),
      String(state.organizations.findIndex(org=>equalsOrg(org,state.org))));
    selector.addEventListener('change',()=>{
      state.org=state.organizations[Number(selector.value)];
      navigate('home');
    });
    organizations.append(field('Организация',selector));
  }
  if(state.page==='networks'&&!state.networks) state.page='home';
  if(!state.org&&!['home','claims','networks'].includes(state.page)) state.page='claims';
  navigation.replaceChildren(...Object.entries(pages).filter(([,entry])=>entry[2]==='network'?state.networks:!entry[2]||state.org&&(entry[2]==='all'||entry[2]===state.org.kind)).map(([page,[label]])=>{
    const item=button(label,()=>navigate(page));
    if(page===state.page) item.setAttribute('aria-current','page');
    return item;
  }));
  view.replaceChildren(text('Загружаем…','muted'));
  Promise.resolve().then(()=>pages[state.page][1]()).then(content=>{
    if(revision!==renderNumber) return;
    view.replaceChildren(content);
    if(state.focus) {
      view.querySelector(state.focus)?.focus();
      state.focus=null;
    }
  }).catch(error=>{
    if(revision!==renderNumber) return;
    if(error.status===401) { state.signedIn=false; render(); return; }
    view.replaceChildren(card(text(error.message,'error'),button('Повторить',render)));
  });
}

function invitationCard(initial='') {
  const token=input({required:true,value:initial,maxLength:43,pattern:'[A-Za-z0-9_\\-]{43}'});
  return card(heading('Приглашение в команду'),form([field('Код приглашения',token)],'Принять приглашение',async()=>{
    const target=await api('/invitations/accept','POST',{token:token.value.trim()});
    history.replaceState(null,'',location.pathname);
    await refresh(target);
    notify('Доступ к организации открыт');
  }));
}
async function home() {
  const invitation=location.hash&&pendingInvite;
  if(!state.org) return stack(title('Ваши организации'),card(heading('Добавьте организацию'),
    text('Выберите карточку заведения или пивоварни и отправьте заявку на проверку.','muted'),
    row(button('Подать заявку',()=>navigate('claims'),'primary'))),invitationCard(invitation||''));
  const org=state.org;
  const quick=card(heading('Быстрые действия'),row(
    button(org.kind==='venue'?'Обновить меню':'Открыть ассортимент',()=>navigate(org.kind==='venue'?'menu':'assortment'),'primary'),
    (org.kind==='venue'||org.role!=='editor')&&button('Добавить позицию',()=>navigate(
      org.kind==='venue'?'menu':'assortment',org.kind==='venue'?'#position-search':'#position-name')),
    button('Создать публикацию',()=>navigate('publications')),button('Создать мероприятие',()=>navigate('events')),
    button('Посмотреть аналитику',()=>navigate('analytics')),
    button('Редактировать профиль',()=>navigate('profile')),button('Открыть команду',()=>navigate('staff'))));
  return stack(await stats.overview(org,quick),invitationCard(invitation||''));
}
async function claims() {
  const {items}=await api('/claims');
  const kind=choice(kinds,'venue');
  const q=input({maxLength:120,placeholder:'Название или город'});
  const results=el('div',{className:'stack','aria-live':'polite'});
  const name=input({required:true,maxLength:200});
  const city=input({required:true,maxLength:120});
  const contact=input({required:true,maxLength:254});
  const evidence=el('textarea',{required:true,maxLength:3000});
  const proof=input({type:'file',accept:'image/jpeg,image/png,image/webp'});
  let proofFile,proofId;
  async function evidenceId() {
    const file=proof.files[0];
    if(!file) return null;
    if(file===proofFile) return proofId;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)
      throw new Error('Выберите JPEG, PNG или WebP размером до 8 МБ');
    const response=await fetch('/business/api/claim-evidence',{method:'POST',headers:{'content-type':file.type},body:file});
    const result=await response.json();
    if(!response.ok) throw new Error(result.error?.message??'Не удалось загрузить подтверждение');
    proofFile=file;proofId=result.id;
    return proofId;
  }
  let selected=null;
  function select(target) {
    selected=target;
    name.value=target?.name??'';
    city.value=target?.city??'';
    name.readOnly=!!target;
    city.readOnly=!!target?.city;
    if(target) results.replaceChildren(text('Выбрана карточка «'+target.name+'»'),button('Выбрать другую',()=>select(null)));
    else results.replaceChildren();
  }
  kind.addEventListener('change',()=>select(null));
  const search=button('Найти в каталоге',action(async()=>{
    if(!q.value.trim()) { q.focus(); return; }
    const selectedKind=kind.value;
    const {items:found}=await api('/directory?'+new URLSearchParams({kind:selectedKind,q:q.value.trim()}));
    if(selectedKind!==kind.value) return;
    results.replaceChildren(...(found.length?found.map(target=>button(
      target.name+(target.city?' · '+target.city:''),()=>select(target))):[text('Совпадений нет. Можно предложить новую карточку.')]));
  }));
  return stack(title('Заявки'),card(heading('Управление организацией'),
    field('Тип организации',kind),row(field('Поиск существующей карточки',q),search),results,
    form([row(field('Название',name),field('Город',city)),field('Контакт представителя',contact),
      field('Подтверждение полномочий или ссылка на документы',evidence),
      state.images&&field('Изображение подтверждения (необязательно)',proof)].filter(Boolean),'Отправить на проверку',async()=>{
      await api('/claims','POST',{kind:kind.value,organizationId:selected?.id??null,name:name.value.trim(),city:city.value.trim(),
        contact:contact.value.trim(),evidence:evidence.value.trim(),evidenceImageId:await evidenceId()});
      notify('Заявка отправлена');
      render();
    })),
    card(heading('Мои заявки'),...items.map(item=>row(el('strong',{text:item.name}),text(claimStates[item.state],'badge'),
      text(date(item.createdAt),'muted'),item.decision&&text(item.decision))),
    !items.length&&text('Заявок пока нет.','muted')));
}

async function team() {
  const org=state.org, url=suffix=>orgUrl(org,suffix);
  const {items,transfer,invitations}=await api(url('/staff'));
  const owner=org.role==='owner';
  const email=input({required:true,type:'email',maxLength:254});
  const role=choice({manager:roles.manager,editor:roles.editor},'editor');
  const created=el('div',{'aria-live':'polite'});
  const currentStaff=items.filter(person=>person.role!=='owner');
  const change=async(person,newRole)=>{
    if(newRole===null&&!confirm('Отозвать доступ сотрудника?')) return;
    await api(url('/staff/'+person.userId),'PUT',{version:person.version,role:newRole});
    notify(newRole?'Роль изменена':'Доступ отозван');
    render();
  };
  const transferControls=transfer?row(
    text('Передача владения до '+date(transfer.expiresAt)),
    !owner&&button('Принять владение',action(async()=>{
      if(!confirm('Принять владение организацией?')) return;
      await api(url('/transfer'),'PUT',{accept:true});
      await refresh(org);
    }),'primary'),
    button('Отменить передачу',action(async()=>{ await api(url('/transfer'),'PUT',{accept:false}); render(); }),'danger')):null;
  return stack(title('Команда'),card(heading('Сотрудники'),transferControls,...items.map(person=>row(
    el('strong',{text:person.name}),text(roles[person.role],'badge'),
    owner&&person.role!=='owner'&&button(person.role==='manager'?'Назначить редактором':'Назначить управляющим',
      action(()=>change(person,person.role==='manager'?'editor':'manager'))),
    owner&&person.role!=='owner'&&button('Отозвать доступ',action(()=>change(person,null)),'danger')))),
    owner&&card(heading('Пригласить сотрудника'),form([field('Почта аккаунта KraPiva',email),field('Роль',role)],
      'Создать приглашение',async()=>{
        const {token}=await api(url('/invitations'),'POST',{email:email.value.trim(),role:role.value});
        const link=new URL('/business/#invite='+token,location.origin).href;
        created.replaceChildren(stack(field('Ссылка для сотрудника',input({value:link,readOnly:true})),
          button('Скопировать ссылку',action(async()=>{await navigator.clipboard.writeText(link);notify('Ссылка скопирована');})),
          button('Обновить список приглашений',render)));
      }),created,
      ...invitations.map(invite=>row(text(invite.email+' · '+roles[invite.role]),
        button('Отменить приглашение',action(async()=>{
          await api(url('/invitations/'+invite.id),'DELETE');render();
        }),'danger')))),
    owner&&!transfer&&card(heading('Передача владения'),text('Преемник должен пройти проверку представителя в KraPiva Admin.','muted'),
      ...currentStaff.filter(person=>person.confirmed).map(person=>button('Предложить владение · '+person.name,action(async()=>{
        if(!confirm('Отправить предложение о передаче владения?')) return;
        await api(url('/transfer'),'POST',{recipientId:person.userId,version:person.version});render();
      })))));
}

const storedTheme=localStorage.getItem('krapiva-business-theme');
if(storedTheme&&Object.hasOwn(themeLabels,storedTheme)) document.documentElement.dataset.theme=storedTheme;
refresh().catch(error=>{
  if(error.status===401) render();
  else view.replaceChildren(card(text(error.message,'error'),button('Повторить',()=>location.reload())));
}).finally(()=>$('#main').setAttribute('aria-busy','false'));
