const labels={name:'Название',brewery:'Пивоварня',style:'Стиль',abv:'Крепость',gtin:'Штрихкод',
  volume:'Объём, мл',price:'Цена',currency:'Валюта',category:'Категория меню',available:'Наличие'};
const modes={append:'Добавить новые позиции',update:'Обновить существующие',replace:'Заменить ассортимент'};
const outcomes={apply:'В черновик',skip:'Пропущено',error:'Требует решения'};

function openFile(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Файл не удалось прочитать'));
    reader.onload=()=>resolve(String(reader.result).split(',',2)[1]);
    reader.readAsDataURL(file);
  });
}

export function menuImportPanel(org,{el,row,stack,card,heading,text,button,choice,input,field,api,action,form,notify,render,orgUrl}) {
  const path=orgUrl(org,'/menu-imports');
  const file=input({type:'file',accept:'.csv,.xlsx',required:true});
  const mappingPanel=stack(),previewPanel=stack(),history=stack();
  const mode=choice(modes,'append');
  let uploaded,filename,mapping,results,generation=0;
  const selections=new Map(),proposalIds=new Map();

  function settings() {
    return {...uploaded,mode:mode.value,choices:Array.from(selections,([line,positionId])=>({line,positionId})),
      mapping:Object.fromEntries(Object.entries(mapping).filter(([,select])=>select.value!=='').map(([key,select])=>[key,Number(select.value)]))};
  }
  async function loadHistory() {
    const {items}=await api(path);
    history.replaceChildren(heading('История импорта'),...items.map(item=>row(
      text(item.filename+' · '+modes[item.mode]+' · '+item.imported+' поз. · '+new Date(item.createdAt).toLocaleDateString('ru-RU')),
      item.rolledBackRevision?text('Отменено в версии '+item.rolledBackRevision,'muted'):
        button('Откатить',action(async()=>{
          if(!confirm('Восстановить черновик до этого импорта? Действующее опубликованное меню сохранится.')) return;
          await api(path+'/'+item.id+'/rollback','POST',{confirmed:true});
          notify('Черновик восстановлен');
          render();
        })))),!items.length&&text('Импортов пока нет.','muted'));
  }
  function invalidate(clearChoices=false) {
    generation++;
    results=undefined;
    previewPanel.replaceChildren();
    if(clearChoices) selections.clear();
  }
  function rowPreview(entry) {
    const caption=[entry.brewery,entry.category,entry.price==null?null:entry.price+' '+entry.currency].filter(Boolean).join(' · ');
    const choices=entry.matches.map(match=>[match.id,[match.name,match.brewery,match.packaging,
      match.volumeMl?match.volumeMl+' мл':null].filter(Boolean).join(' · ')]);
    const matched=choices.length?choice({'':'Выберите позицию',...Object.fromEntries(choices)},
      selections.get(entry.line)??entry.positionId??''):null;
    matched?.addEventListener('change',()=>{
      if(matched.value) selections.set(entry.line,matched.value);
      else selections.delete(entry.line);
      generation++;
      results=undefined;
      const save=previewPanel.querySelector('[data-apply]');
      if(save) save.disabled=true;
    });
    const propose=!choices.length&&entry.brewery&&button('Предложить в каталог',action(async()=>{
      if(!confirm('Отправить позицию на рассмотрение модератору каталога?')) return;
      if(!proposalIds.has(entry.line)) proposalIds.set(entry.line,crypto.randomUUID());
      await api(path+'/proposal','POST',{id:proposalIds.get(entry.line),name:entry.name,brewery:entry.brewery,
        style:entry.style,abv:entry.abv,gtin:entry.gtin});
      notify('Предложение отправлено модератору каталога');
    }));
    return el('article',{className:'menu-item stack'},
      row(el('strong',{text:'Строка '+entry.line+' · '+entry.name}),text(outcomes[entry.state],entry.state==='error'?'error':'muted')),
      caption&&text(caption,'muted'),entry.message&&text(entry.message,entry.state==='error'?'error':'muted'),
      matched&&field('Совпадение строки '+entry.line,matched),propose);
  }
  async function preview() {
    const payload=settings();
    const version=++generation;
    const data=await api(path+'/preview','POST',payload);
    if(version!==generation) return;
    results=data;
    const savedId=crypto.randomUUID();
    const apply=button('Подтвердить импорт',action(async()=>{
      if(results!==data||!data.ready) return;
      if(!confirm((payload.mode==='replace'?'Заменить ассортимент в черновике? ':'Сохранить позиции в черновик? ')+
        'Опубликованное меню сохранится до отдельной публикации.')) return;
      await api(path+'/apply','POST',{...payload,id:savedId,name:filename,checksum:data.checksum,expectedRevision:data.revision,confirmed:true});
      notify('Импорт сохранён в черновик');
      render();
    }),'primary');
    apply.dataset.apply='true';
    previewPanel.replaceChildren(heading('Предпросмотр импорта'),
      text('Готово к сохранению: '+data.count),
      data.limits&&text(data.limits,'error'),...data.errors.map(error=>text('Строка '+error.line+' · '+error.message,'error')),
      ...data.entries.map(rowPreview),row(button('Повторить проверку',action(preview)),data.ready&&apply));
  }

  file.addEventListener('change',()=>{
    invalidate(true);
    mappingPanel.replaceChildren();
  });
  return async function show(container) {
    container.replaceChildren(heading('Импорт меню'),
      row(el('a',{href:'/business/api'+path+'/template',className:'link-button',text:'Скачать шаблон CSV'})),
      form([field('Файл CSV или XLSX',file)],'Прочитать файл',async()=>{
        const selected=file.files[0];
        const format=selected?.name.split('.').at(-1).toLowerCase();
        if(!selected||!['csv','xlsx'].includes(format)||selected.size>4*1024*1024)
          throw new Error('Выберите CSV или XLSX размером до 4 МБ');
        const version=++generation;
        const payload={format,file:await openFile(selected)};
        const schema=await api(path+'/headers','POST',payload);
        if(version!==generation) return;
        invalidate(true);
        uploaded=payload;
        filename=selected.name;
        proposalIds.clear();
        const headers=Object.fromEntries(schema.headers.map((value,index)=>[index,value||'Столбец '+(index+1)]));
        mapping=Object.fromEntries(Object.keys(labels).map(key=>[key,choice({'':'Пропустить',...headers},
          schema.mapping[key]===undefined?'':String(schema.mapping[key]))]));
        // Numeric option keys are ordered first, so explicitly retain the selected empty option.
        for(const [key,select] of Object.entries(mapping)) {
          select.value=schema.mapping[key]===undefined?'':String(schema.mapping[key]);
          select.addEventListener('change',()=>invalidate(true));
        }
        mode.onchange=()=>invalidate();
        mappingPanel.replaceChildren(heading('Сопоставление столбцов'),text(filename+' · строк: '+schema.total,'muted'),
          el('div',{className:'grid'},Object.entries(mapping).map(([key,select])=>field(labels[key],select))),
          row(field('Режим импорта',mode),button('Проверить и показать',action(preview),'primary')));
      }),mappingPanel,previewPanel,card(history));
    await loadHistory();
  };
}
