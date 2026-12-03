const labels={file:'Файл CSV или XLSX',fixture:'Тестовый адаптер · синтетические данные',iiko:'iiko',rkeeper:'r_keeper',quickresto:'Quick Resto'};
const states={prepared:'Готов к подтверждению',conflict:'Есть конфликт',applied:'Сохранено в черновик'};
const changes={add:'Добавить',update:'Обновить',remove:'Убрать из черновика',unchanged:'Без изменений',conflict:'Требуется решение'};

function readFile(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Файл не удалось прочитать'));
    reader.onload=()=>resolve(String(reader.result).split(',',2)[1]);
    reader.readAsDataURL(file);
  });
}
export async function posPanel(ui,org,panel) {
  const {el,row,stack,card,heading,text,button,choice,input,field,api,action,form,notify,render,orgUrl}=ui;
  const root=orgUrl(org,'/pos');
  const surface=stack();
  panel.replaceChildren(heading('Синхронизация с кассой'),surface);
  async function overview() {
    const {items,fixture,file}=await api(root);
    surface.replaceChildren(row(
      ...items.map(item=>button(labels[item.provider],action(()=>details(item.id)))),
      !items.some(item=>item.provider==='file')&&file&&button('Подключить CSV/XLSX',action(()=>connect('file')),'primary'),
      !items.some(item=>item.provider==='fixture')&&fixture&&button('Открыть тестовый адаптер',action(()=>connect('fixture')))));
    if(!file) surface.append(text('Файловая синхронизация недоступна на действующем тарифе.','muted'));
  }
  async function connect(provider) {
    const {id}=await api(root,'POST',{provider});
    await details(id);
  }
  async function details(id,selectedRun) {
    const path=root+'/'+id;
    const {item,mappings,runs}=await api(path);
    const external=input({required:true,maxLength:120});
    const search=input({required:true,maxLength:120});
    const options=stack(),selected=text('Позиция не выбрана.','muted'),preview=stack();
    let positionId;
    const mode=choice({availability:'Обновить наличие',assortment:'Обновить состав и наличие'},'availability');
    const scenario=choice({baseline:'Исходный ассортимент', 'stock-change':'Изменение наличия'},'baseline');
    const file=input({type:'file',accept:'.csv,.xlsx',required:true});
    function showPreview(run) {
      preview.replaceChildren(heading('Предпросмотр'),text(states[run.state]),
        ...run.details.errors.map(message=>text(message,'error')),
        ...run.details.items.map(change=>row(text([change.externalId,change.name,changes[change.action],change.message].filter(Boolean).join(' · ')),
          change.action==='conflict'&&button('Сопоставить идентификатор',()=>{
            external.value=change.externalId;
            search.focus();
          }))),
        run.state==='prepared'&&button('Подтвердить синхронизацию',action(async()=>{
          if(!confirm('Сохранить показанные изменения в черновик меню?')) return;
          const result=await api(path+'/runs/'+run.id+'/apply','POST',{checksum:run.checksum,confirmed:true});
          notify('Синхронизация завершена');
          await details(id,result);
        }),'primary'));
    }
    const matchSearch=form([field('Найти позицию каталога',search)],'Найти позицию',async()=>{
      const {items}=await api(orgUrl(org,'/catalog?'+new URLSearchParams({q:search.value.trim()})));
      options.replaceChildren(...items.map(entry=>button(entry.name+' · '+entry.breweryName+(entry.packaging?' · '+entry.packaging:''),()=>{
        positionId=entry.id;
        selected.textContent=entry.name+' · '+entry.breweryName;
      })));
      if(!options.childElementCount) options.append(text('Позиции не найдены.','muted'));
    });
    const matcher=card(heading('Сопоставление с каталогом'),field('Внешний идентификатор',external),
      matchSearch,options,selected,button('Сохранить сопоставление',action(async()=>{
        if(!external.value.trim()||!positionId) throw new Error('Укажите внешний идентификатор и позицию');
        await api(path+'/mapping','PUT',{externalId:external.value.trim(),positionId});
        notify('Сопоставление сохранено');
        await details(id);
      })),
      ...mappings.map(mapping=>row(text(mapping.externalId+' · '+mapping.name+' · '+mapping.breweryName),
        button('Убрать сопоставление',action(async()=>{
          if(!confirm('Убрать сопоставление '+mapping.externalId+'?')) return;
          await api(path+'/mapping','PUT',{externalId:mapping.externalId,positionId:null});
          await details(id);
        }),'danger'))));
    const inputPanel=card(heading('Данные синхронизации'),
      item.provider==='file'&&el('a',{href:'/business/api'+root+'/template',className:'link-button',text:'Скачать шаблон CSV'}),
      item.provider==='fixture'&&text('Синтетические идентификаторы: fixture-a и fixture-b.','muted'),
      form([field('Операция',mode),item.provider==='fixture'?field('Тестовый сценарий',scenario):field('Файл кассы',file)],
        'Проверить изменения',async()=>{
          let source={scenario:scenario.value};
          if(item.provider==='file') {
            const selected=file.files[0];
            const format=selected?.name.split('.').at(-1).toLowerCase();
            if(!selected||!['csv','xlsx'].includes(format)||selected.size>4*1024*1024) throw new Error('Выберите CSV или XLSX до 4 МБ');
            source={upload:{format,file:await readFile(selected)}};
          }
          showPreview(await api(path+'/preview','POST',{mode:mode.value,...source}));
        }),preview);
    surface.replaceChildren(row(button('К подключениям',action(overview)),heading(labels[item.provider]),
      button(item.enabled?'Отключить':'Включить без изменения меню',action(async()=>{
        if(item.enabled&&!confirm('Отключить синхронизацию с этим источником?')) return;
        await api(path,'PUT',{version:item.version,enabled:!item.enabled});
        await details(id);
      }))),item.enabled&&inputPanel,item.enabled&&matcher,card(heading('Журнал синхронизаций'),
      ...runs.map(run=>row(text(new Date(run.createdAt).toLocaleString('ru-RU')+' · '+states[run.state]+
        (run.appliedRevision!=null?' · версия '+run.appliedRevision:'')),
      item.enabled&&button(run.state==='prepared'?'Открыть предпросмотр':'Повторить предпросмотр',action(async()=>{
        showPreview(run.state==='prepared'?run:await api(path+'/runs/'+run.id+'/retry','POST'));
        preview.scrollIntoView({block:'nearest'});
      })))),
      !runs.length&&text('Синхронизаций пока нет.','muted')));
    if(selectedRun) showPreview(selectedRun);
  }
  await overview();
}
