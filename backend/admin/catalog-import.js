const importFields = {
  name:'Название', brewery:'Пивоварня', packaging:'Упаковка', volume:'Объём, мл',
  abv:'Крепость, %', style:'Стиль', gtin:'Штрихкод', source:'Источник', gtinSource:'Источник штрихкода',
  ibu:'Горечь, IBU', description:'Описание', edition:'Выпуск', variant:'Вариант',
  originalName:'Оригинальное название', aliases:'Альтернативы через |', substyle:'Подстиль',
};
const required = new Set(['name','brewery','source']);

export function catalogImporter(ui) {
  const {element,button,layout,submit,message,api,showAction,proofForm,actionDialog,render} = ui;
  const base = '/catalog/imports';

  function download(name,data) {
    const url = URL.createObjectURL(new Blob(['\ufeff',data],{type:'text/csv;charset=utf-8'}));
    const anchor = element('a',{attrs:{href:url,download:name}});
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1_000);
  }

  async function loadFile(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let raw = '';
    for(let offset=0;offset<bytes.length;offset+=8_192) {
      raw += String.fromCharCode(...bytes.subarray(offset,offset+8_192));
    }
    return {format:file.name.toLowerCase().endsWith('.xlsx')?'xlsx':'csv',file:btoa(raw)};
  }

  function show() {
    const content = layout('stack-sm');
    const file = element('input',{attrs:{type:'file',accept:'.csv,.xlsx',required:'','aria-label':'Файл каталога'}});
    const start = submit('Загрузить для проверки');
    const status = message('');
    const form = element('form',{className:'stack-sm'},
      element('p',{text:'Загрузите CSV в UTF-8 или XLSX. До 20 000 строк и 4 МБ. Пивоварни должны уже быть в каталоге.'}),
      layout('toolbar',button('Скачать шаблон',()=>download('krapiva-catalog.csv',Object.values(importFields).join(';')+'\n')),
        button('История загрузок',history)),
      element('label',{text:'Файл каталога'},file),status,layout('toolbar',start));
    content.append(form);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      start.disabled = true;
      status.textContent = 'Читаем файл…';
      try {
        const selected = file.files[0];
        if (!selected || selected.size>4*1024*1024) throw new Error('Выберите файл до 4 МБ');
        const upload = await loadFile(selected);
        status.textContent = 'Определяем столбцы файла…';
        const columns = await api(base+'/columns',{method:'POST',body:upload});
        if (actionDialog.open && content.isConnected) mapColumns(content,upload,columns);
      } catch (error) {status.textContent=error.message;}
      finally {start.disabled=false;}
    });
    showAction('Загрузка каталога',()=>content);
  }

  function mapColumns(content,upload,{headers,total}) {
    const fields = Object.entries(importFields).map(([name,label])=>{
      const input=element('select',{attrs:{'aria-label':label,name,...(required.has(name)?{required:''}:{})}},
        element('option',{text:'Выберите столбец',attrs:{value:''}}),
        headers.map((text,index)=>element('option',{text:text||'Столбец '+(index+1),attrs:{value:String(index)}})));
      const similar = headers.findIndex(header=>header.toLowerCase()===label.toLowerCase()||header.toLowerCase()===name);
      if (similar>=0) input.value=String(similar);
      return [name,element('label',{text:label},input),input];
    });
    const check = submit('Проверить строки');
    const result = layout('stack-sm');
    const form=element('form',{className:'stack-sm'},message('В файле '+total+' строк. Сопоставьте столбцы.'),
      fields.map(([,label])=>label),layout('toolbar',check));
    content.replaceChildren(form,result);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      check.disabled=true;
      result.replaceChildren(message('Ищем ошибки и дубликаты…'));
      const mapping=Object.fromEntries(fields.filter(([, ,input])=>input.value!=='').map(([name,,input])=>[name,+input.value]));
      try {
        const data=await api(base+'/preview',{method:'POST',body:{...upload,mapping}});
        const issueCount=data.errors.length;
        result.replaceChildren(message('Готово: '+data.accepted+' из '+data.total+'. Ошибок: '+issueCount+'.'));
        if (issueCount) {
          const first=data.errors.slice(0,12).map(issue=>message('Строка '+issue.line+'. '+issue.message));
          result.append(...first,layout('toolbar',button('Скачать список ошибок',()=>download('krapiva-import-errors.csv',
            'Строка;Причина\n'+data.errors.map(issue=>issue.line+';"'+issue.message.replaceAll('"','""')+'"').join('\n')))));
        } else {
          const requestId=crypto.randomUUID();
          result.append(layout('toolbar',button('Добавить в каталог',()=>{
            showAction('Добавить позиции',()=>{
              const progress=message('Сохраняем позиции…');
              progress.hidden=true;
              const form=proofForm('После подтверждения в каталоге появятся '+data.accepted+' позиций.',
                'Добавить',async proof=>{
                  progress.hidden=false;
                  try {
                    const response=await api(base+'/'+requestId,{method:'POST',body:{...proof,...upload,mapping,checksum:data.checksum}});
                    actionDialog.close();await render('Добавлено позиций: '+response.count+'.');
                  } finally {
                    progress.hidden=true;
                  }
                });
              form.append(progress);
              return form;
            });
          },'primary')));
        }
      } catch (error) {result.replaceChildren(message(error.message,'notice error','alert'));}
      finally {check.disabled=false;}
    });
  }

  async function history() {
    const content = layout('stack-sm',message('Загружаем историю…'));
    showAction('История загрузок',()=>content);
    try {
      const {items}=await api(base);
      const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
      const rows=items.map(item=>layout('check-row',
        element('span',{text:date.format(new Date(item.appliedAt))+' · '+item.count+' позиций'}),
        item.rolledBackAt?message('Отменено','muted small'):button('Отменить загрузку',()=>{
          showAction('Отменить загрузку',()=>proofForm(
            'Позиции уйдут в архив, если их ещё не изменяли и не использовали.',
            'Отменить загрузку',async proof=>{
              await api(base+'/'+item.id+'/rollback',{method:'POST',body:proof});
              await history();
            }));
        })));
      content.replaceChildren(...(rows.length?rows:[message('Загрузок пока нет.')]));
    } catch (error) {content.replaceChildren(message(error.message,'notice error','alert'));}
  }

  return {show};
}
