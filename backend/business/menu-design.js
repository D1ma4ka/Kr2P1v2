const fonts={sans:'Без засечек',serif:'С засечками',condensed:'Узкий'};
const fontFamilies={sans:'system-ui,sans-serif',serif:'Georgia,serif',condensed:'"Arial Narrow",system-ui,sans-serif'};
const densities={compact:'Компактное',extended:'Расширенное'};
const categories={plain:'Без рамки',line:'Линия',card:'Плашка'};
const textures={plain:'Однотонный',grid:'Сетка',stripe:'Диагональ'};
const fieldNames={brewery:'Пивоварня',style:'Стиль',strength:'Крепость',bitterness:'IBU',volume:'Объём подачи',
  price:'Цена',rating:'Оценка KraPiva',availability:'Наличие'};

export async function designPanel(ui,org,published,container) {
  const {el,row,stack,card,heading,text,button,choice,input,field,api,action,form,notify,render,orgUrl}=ui;
  const path=orgUrl(org,'/menu/appearance');
  const {selected,presets,logos,images}=await api(path);
  const preset=choice({'':'Пользовательские настройки',...Object.fromEntries(presets.map(item=>[item.id,item.name]))},selected.presetId??'');
  const primary=input({type:'color',value:selected.style.primary});
  const accent=input({type:'color',value:selected.style.accent});
  const background=input({type:'color',value:selected.style.background});
  const font=choice(fonts,selected.style.font),density=choice(densities,selected.style.density);
  const category=choice(categories,selected.style.category),texture=choice(textures,selected.style.texture);
  const logo=choice({'':'Без логотипа',...Object.fromEntries(logos.map((item,index)=>[item.id,item.cover?'Главное фото':'Галерея · '+(index+1)]))},
    selected.logoId??'');
  const photos=input({type:'checkbox',checked:selected.photos});
  const toggles=Object.fromEntries(Object.keys(fieldNames).map(key=>[key,input({type:'checkbox',checked:selected.fields.includes(key)})]));
  const screen=choice({phone:'Смартфон',desktop:'Компьютер',tv:'Телевизор'},'phone');
  const preview=el('section',{className:'design-preview stack','aria-label':'Предпросмотр оформления'});
  function style() {
    return {primary:primary.value,accent:accent.value,background:background.value,font:font.value,
      density:density.value,category:category.value,texture:texture.value};
  }
  function display() {
    const current=style();
    preview.style.setProperty('--preview-primary',current.primary);
    preview.style.setProperty('--preview-accent',current.accent);
    preview.style.setProperty('--preview-background',current.background);
    preview.style.setProperty('--preview-font',fontFamilies[current.font]);
    Object.assign(preview.dataset,{screen:screen.value,density:current.density,category:current.category,texture:current.texture});
    const badge=logo.value?el('img',{className:'menu-logo',src:'/business/api'+path+'/logos/'+logo.value,alt:''}):null;
    const items=(published?.items??[]).slice(0,6);
    preview.replaceChildren(row(badge,stack(text('KraPiva · меню заведения','menu-brand'),heading(org.name))),
      ...items.map(item=>{
        const values={brewery:item.breweryName,style:item.styleName,strength:item.abv==null?null:item.abv+' % ABV',
          bitterness:item.ibu==null?null:item.ibu+' IBU',volume:item.volumeMl==null?null:item.volumeMl+' мл',
          price:item.price==null?null:new Intl.NumberFormat('ru',{style:'currency',currency:item.currency}).format(item.price),
          rating:item.publicAverageRating==null?null:'★ '+item.publicAverageRating,availability:item.available?'В наличии':'Нет в наличии'};
        const section=published.sections.find(value=>value.id===item.sectionId)?.name??'';
        return el('article',{className:'design-position'},photos.checked&&el('img',{className:'menu-photo',
          src:'/business/api'+path+'/photos/'+item.positionId,alt:'',onerror:event=>{event.currentTarget.hidden=true;}}),
        stack(text(section,'design-label'),el('strong',{text:item.name}),
          text(Object.keys(fieldNames).filter(key=>toggles[key].checked&&values[key]).map(key=>values[key]).join(' · '))));
      }),!items.length&&text('Опубликуйте меню, чтобы увидеть его позиции в предпросмотре.'));
  }
  preset.addEventListener('change',()=>{
    const sty=presets.find(item=>item.id===preset.value)?.style;
    if(sty) {
      for(const [key,control] of Object.entries({primary,accent,background,font,density,category,texture})) control.value=sty[key];
    }
    display();
  });
  for(const control of [primary,accent,background,font,density,category,texture,logo,photos,screen,...Object.values(toggles)])
    control.addEventListener('change',display);
  const editor=form([field('Шаблон',preset),row(field('Основной цвет',primary),field('Дополнительный цвет',accent),field('Цвет фона',background)),
    row(field('Типографика',font),field('Плотность',density),field('Категории меню',category),field('Фоновый узор',texture)),
    images&&row(field('Логотип',logo),field('Показывать фотографии позиций',photos)),
    el('details',{},el('summary',{text:'Характеристики позиций'}),el('div',{className:'grid'},
      Object.entries(toggles).map(([key,node])=>field(fieldNames[key],node))))],'Сохранить оформление',async()=>{
    await api(path,'PUT',{revision:selected.revision,presetId:preset.value||null,style:style(),
      fields:Object.keys(toggles).filter(key=>toggles[key].checked),logoId:images?logo.value||null:null,photos:images&&photos.checked});
    notify('Оформление меню и TV обновлено');
    render();
  });
  container.replaceChildren(heading('Оформление меню и TV'),editor,
    selected.active&&button('Сбросить оформление',action(async()=>{
      if(!confirm('Вернуть стандартное оформление опубликованного меню и TV?')) return;
      await api(path,'DELETE',{revision:selected.revision});
      notify('Возвращено стандартное оформление');
      render();
    }),'danger'),
    card(heading('Предпросмотр'),field('Размер экрана',screen),preview));
  display();
}
