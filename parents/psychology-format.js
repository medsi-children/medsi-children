(function(){
  const META=[['тема групповой психотерапии','Тема групповой психотерапии'],['тема','Тема групповой психотерапии'],['тема занятия','Тема групповой психотерапии'],['цель групповой психотерапии','Цель групповой психотерапии'],['цель','Цель групповой психотерапии'],['цель занятия','Цель групповой психотерапии'],['возрастная категория','Возрастная категория'],['начало группы','Начало группы']];
  const SECTIONS=[['начало','Начало'],['вводная часть','Вводная часть'],['разогрев','Разогрев'],['интерактивная часть','Интерактивная часть'],['основная часть','Основная часть'],['практическое упражнение','Практическое упражнение'],['заключительная часть','Заключительная часть'],['заключение','Заключение'],['выводы','Выводы'],['рефлексия','Рефлексия'],['в завершении','В завершении'],['завершение','Завершение']];
  const ARROW=' [[ARROW]] ';
  function cap(v){const s=String(v||'').replace(/\s*\[\[ARROW\]\]\s*/g,' ').replace(/[ \t]{2,}/g,' ').trim();if(!s)return'';const m=s.match(/[A-Za-zА-Яа-яЁё]/);if(!m)return s;const i=m.index;return s.slice(0,i)+s[i].toLocaleUpperCase('ru-RU')+s.slice(i+1)}
  function stripEmoji(v){return String(v||'').replace(/[\u2600-\u27BF]/g,'').replace(/[\uD83C-\uDBFF][\uDC00-\uDFFF]/g,'').replace(/[\uFE0F\u200D]/g,'').replace(/[ \t]{2,}/g,' ').trim()}
  function normalize(v){return stripEmoji(String(v||'').replace(/\r\n?/g,'\n').replace(/➡️?/g,ARROW).replace(/([1-9])️⃣/g,'$1.').replace(/[➀➊①]/g,'1.').replace(/[➁➋②]/g,'2.').replace(/[➂➌③]/g,'3.').replace(/[➃➍④]/g,'4.').replace(/[➄➎⑤]/g,'5.').replace(/[➅➏⑥]/g,'6.').replace(/[➆➐⑦]/g,'7.').replace(/[➇➑⑧]/g,'8.').replace(/[➈➒⑨]/g,'9.')).replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim()}
  function canonical(list,v){const low=String(v||'').trim().toLocaleLowerCase('ru-RU');for(const p of list)if(low===p[0])return p[1];return cap(v)}
  function stripSectionMarker(v){return String(v||'').replace(/^\s*(?:[•·∙▪◦‣]+|[1-9]?[.)])\s+(?=(?:Начало|Вводная часть|Разогрев|Интерактивная часть|Основная часть|Практическое упражнение|Заключительная часть|Выводы|Рефлексия|В завершении|Завершение)(?:\s|$|[:.,]))/i,'')}
  function stripBodyNoise(v){return String(v||'').replace(/^\s*[.·∙•]+\s*/,'').trim()}
  function insertBreaks(v){
    const metaBroken=String(v||'').replace(/\s*(ТЕМА(?: групповой психотерапии| занятия)?|ЦЕЛЬ(?: групповой психотерапии| занятия)?|Возрастная категория|Начало группы)\s*:/gi,'\n\n$1:')
      // Some storage paths flatten every paragraph into a single line.
      // Separate only explicit prose transitions after a complete sentence.
      .replace(/([.!?])\s+(Занятие началось|В начале (?:занятия|встречи)|В ходе занятия (?:наиболее активн[^\s]*|участники|часть участников)|Наиболее активн[^\s]*|Некоторые участники|Все молодцы|В целом группа|По итогам занятия|Подводя итоги|Занятие прошло)(?=\s|[.,:;!?]|$)/giu,'$1\n\n$2');
    return metaBroken.split(/\n\s*\n+/).map(chunk=>{
      const clean=chunk.trim();
      if(/^ТЕМА(?: групповой психотерапии| занятия)?\s*:/i.test(clean))return clean;
      return clean.replace(/([.!?])\s+(Заключение)\s*[.:]\s*/g,'$1\n\n$2: ').replace(/\s*(ЧАСТЬ\s+[1-9])\s*:?\s*/gi,'\n\n$1: ').replace(/\s+([1-9])[.)]\s+(?=[А-ЯЁ])/g,'\n\n$1. ').replace(/\s*((?:[1-9][.)]\s*)?)(НАЧАЛО|Начало|Вводная часть|РАЗОГРЕВ|Разогрев|Интерактивная часть|Основная часть|Практическое упражнение|Заключительная часть|Заключение|Выводы|Рефлексия|В завершении|Завершение)\s*:/gi,'\n\n$1$2:').trim();
    }).filter(Boolean).join('\n\n').replace(/^\s+/,'').replace(/\n{3,}/g,'\n\n')
  }
  function bodyParts(v){const text=stripBodyNoise(stripSectionMarker(String(v||'').trim()));if(!text)return[];const raw=text.split('[[ARROW]]').map(x=>stripBodyNoise(stripSectionMarker(x.trim()))).filter(Boolean);if(raw.length===1){const enhanced=plainParts(raw[0]);if(enhanced.length>1||enhanced.some(part=>part.type==='list'||part.type==='heading'))return enhanced;return[{type:'p',text:cap(raw[0])}];}const out=[];if(!text.startsWith('[[ARROW]]')&&raw.length)out.push({type:'p',text:cap(raw.shift())});const short=raw.length>1&&raw.every(x=>x.length<=110&&!/[.!?][\s\S]{45,}/.test(x));if(short){out.push({type:'list',items:raw.map(cap)});return out}raw.forEach(x=>{const m=x.match(/^(Выполнение техники|Практическое упражнение|Упражнение\s+[^:]{1,70}|В завершении|Обратная связь)\s*:?\s*([\s\S]*)$/i);if(m&&m[2].trim())out.push({type:'sub',title:cap(m[1]),text:cap(m[2])});else out.push({type:'p',text:cap(x)})});return out}
  function splitNumberedHeading(v){
    const text=stripBodyNoise(String(v||'').trim());
    if(!text)return{title:'Этап занятия',body:''};
    const m=text.match(/^(.{2,120}?)(?::\s*|[.!?]\s+)([\s\S]*)$/);
    if(m)return{title:cap(m[1]),body:m[2].trim()};
    if(text.length<=90)return{title:cap(text),body:''};
    return{title:'Этап занятия',body:text}
  }
  // Explicit prose-style headings may end in a period rather than a colon.
  // Handle these before narrative heuristics, keeping the authored title and
  // all body paragraphs in their original order, including flattened storage.
  function parseExplicitProse(v){
    const source=String(v||'').replace(/\r\n?/g,'\n').trim();
    const headings=['Тема и цели','Содержание работы','Поведение участников'];
    const matches=[...source.matchAll(/(?:^|\s+)(Тема и цели|Содержание работы|Поведение участников)\s*[.:](?=\s|$)\s*/giu)];
    if(matches.length<2)return null;
    const prefix=source.slice(0,matches[0].index).trim();
    if(prefix&&!/^Отч[её]т\s+(?:по|о)\s+групповой\s+психотерапии(?:\s+с\s+[^.!?\n]{1,120})?[.!?]?$/iu.test(prefix))return null;
    const sections=[];
    let previous=-1;
    for(let i=0;i<matches.length;i++){
      const m=matches[i],index=headings.findIndex(h=>h.toLocaleLowerCase('ru')===m[1].toLocaleLowerCase('ru'));
      if(index<=previous)return null;
      if(i&& !/[.!?]\s*$|\n\s*$/.test(source.slice(0,m.index))&&!/^\s*\n/.test(m[0]))return null;
      const body=source.slice(m.index+m[0].length,matches[i+1]?.index??source.length).trim();
      if(!body)return null;
      sections.push({number:'',title:headings[index],parts:plainParts(body)});
      previous=index;
    }
    return {meta:[],preface:prefix?[{type:'p',text:prefix}]:[],sections,tail:[]};
  }
  // Recognize a topic/goal introduction followed by unlabelled activity
  // prose and an explicit observation transition. Work from source slices,
  // not inferred participant names, and support flattened stored paragraphs.
  function parseTopicGoalNarrative(v){
    const source=String(v||'').replace(/\r\n?/g,'\n').trim();
    const topic=/^Тема(?: групповой психотерапии| занятия)?\s*[:—–-]\s*/iu.exec(source);
    if(!topic)return null;
    const afterTopic=source.slice(topic[0].length);
    const goal=/(?:^|\n+|(?<=[.!?])\s+)Цель(?: групповой психотерапии| занятия)?\s*[:—–-]\s*/iu.exec(afterTopic);
    if(!goal)return null;
    const topicBody=afterTopic.slice(0,goal.index).trim();
    const afterGoal=afterTopic.slice(goal.index+goal[0].length);
    const activity=/(?:\n+|(?<=[.!?])\s+)(?=Участники\s+(?:оценили|обсудили|вспомнили|выполнили|начали|познакомились|поделились|назвали|предложили|заполнили|провели|ответили|выбрали)(?=\s|[.,:;!?]|$))/iu.exec(afterGoal);
    if(!activity)return null;
    const goalBody=afterGoal.slice(0,activity.index).trim();
    const narrative=afterGoal.slice(activity.index+activity[0].length);
    const observation=/(?:\n+|(?<=[.!?])\s+)(?=(?:Наиболее активн[а-яё]*|Активно участвовали|Наблюдения за участниками|По участникам|В поведении участников|Некоторые участники)(?=\s|[.,:;!?]|$))/iu.exec(narrative);
    if(!observation||!topicBody||!goalBody)return null;
    const activityBody=narrative.slice(0,observation.index).trim();
    const notes=narrative.slice(observation.index+observation[0].length);
    const outcome=/(?:\n+|(?<=[.!?])\s+)(?=(?:В целом группа|Групповое занятие в целом|Группа прошла|По итогам занятия|Занятие прошло|Все молодцы)(?=\s|[.,:;!?]|$))/iu.exec(notes);
    const observationBody=outcome?notes.slice(0,outcome.index).trim():notes.trim();
    if(!activityBody||!observationBody)return null;
    // The usual numbered flow remains the same. Clear discussion and
    // closing-activity sentences become paragraphs inside "Ход занятия".
    // Never divide a joint observation by participant name or semicolon.
    const paragraphs=text=>text.split(/\n\s*\n+/).map(p=>p.replace(/\s+/gu,' ').trim()).filter(Boolean).map(text=>({type:'p',text}));
    const activityParts=activityBody.split(/(?<=[.!?])\s+(?=(?:По запросу|В конце (?:выполнили|провели|сделали|обсудили)|В заключение)(?=\s|[.,:;!?]|$))/iu).flatMap(paragraphs);
    const sections=[
      {number:'',title:'Ход занятия',parts:activityParts},
      {number:'',title:'Наблюдения за участниками',parts:paragraphs(observationBody)}
    ];
    if(outcome)sections.push({number:'',title:'Итоги',parts:paragraphs(notes.slice(outcome.index+outcome[0].length))});
    const result={meta:[
      {title:'Тема групповой психотерапии',body:topicBody.replace(/\s+/gu,' ')},
      {title:'Цель групповой психотерапии',body:goalBody.replace(/\s+/gu,' ')}
    ],sections,tail:[]};
    return losslessView(source,result)?result:null;
  }
  // Flag-marked reports carry explicit boundaries even if every newline
  // has been flattened. Read markers before emoji stripping; a keycap
  // list belongs to its stage, not to the top-level timeline.
  function parseFlagReport(v){
    const source=String(v||'').replace(/\r\n?|[\u2028\u2029]/g,'\n').trim();
    const chunks=source.split(/🚩\uFE0F?/u);
    if(chunks.length<3)return null;
    const intro=stripEmoji(chunks.shift()).trim();
    const match=/^Групповая\s+(?:психо)?терапия\s+на\s+тему\s*:\s*([\s\S]+?)\s*Участники\s+группы\s*:\s*([\s\S]+)$/iu.exec(intro);
    if(!match||!match[1].trim()||!match[2].trim())return null;
    const sections=[];
    const paragraphs=value=>String(value||'').trim().split(/\n\s*\n+|(?<=[.!?])\s+(?=К\s+«(?:разрушающим|наполняющим)»)/iu)
      .map(text=>text.trim()).filter(Boolean).map(text=>({type:'p',text}));
    function stageParts(value){
      const list=[...value.matchAll(/([1-9])\uFE0F?\u20E3\s*/gu)];
      if(list.length<2||!list.every((item,i)=>Number(item[1])===i+1))return paragraphs(value);
      const items=list.map((item,i)=>value.slice(item.index+item[0].length,list[i+1]?.index??value.length).trim());
      // The final list label may be followed by ordinary sentences.
      // Only a short, clearly separated enumeration is promoted to a list.
      const last=items[items.length-1],end=/^(.{1,100}?[.!?])(?:\s+)([\s\S]+)$/u.exec(last);
      let tail='';
      if(end){items[items.length-1]=end[1];tail=end[2]}
      if(items.some(item=>!item||item.length>100||/[\r\n.!?].+\s/u.test(item)))return paragraphs(value);
      return [...paragraphs(value.slice(0,list[0].index)),{type:'list',ordered:true,items},...paragraphs(tail)];
    }
    for(const chunk of chunks){
      const text=chunk.trim();
      if(!text)continue;
      let title='Ход занятия',body=text;
      const heading=/^(Начало группы|Основная часть(?:\s*\([^)\n]{1,80}\))?|В завершении|Обратная связь(?: на общую группу)?|Заключительная часть|Рефлексия|Итоги)(?=\s|[:,.—–-]|$)\s*[:,.—–-]?\s*/iu.exec(text);
      if(heading){title=cap(heading[1].toLocaleLowerCase('ru-RU'));body=text.slice(heading[0].length).trim()}
      else if(/^Психолог\s+напомнил[аи]?\s+о\s+правилах(?=\s|[.,:;!?]|$)/iu.test(text))title='Правила и разминка';
      if(!body)return null;
      const outcome=/^Обратная связь/iu.test(title)?/(?<=[.!?])\s+(?=(?:По результатам работы|В целом группа|Группа прошла)(?=\s|[.,:;!?]|$))/iu.exec(body):null;
      sections.push({number:'',title,parts:stageParts(outcome?body.slice(0,outcome.index):body)});
      if(outcome)sections.push({number:'',title:'Итоги',parts:paragraphs(body.slice(outcome.index+outcome[0].length))});
    }
    if(sections.length<2)return null;
    const result={meta:[{title:'Групповая терапия на тему',body:match[1].trim()},{title:'Участники группы',body:match[2].trim()}],sections,tail:[]};
    return losslessView(source,result)?result:null;
  }
  function parse(v){const flagged=parseFlagReport(v);if(flagged)return flagged;const explicit=parseExplicitProse(v);if(explicit)return explicit;const narrative=parseTopicGoalNarrative(v);if(narrative)return narrative;const chunks=insertBreaks(normalize(v)).split(/\n\s*\n+/).map(x=>x.trim()).filter(Boolean);const meta=[],sections=[],tail=[];let current=null;chunks.forEach(chunk=>{let m=chunk.match(/^(ТЕМА(?: групповой психотерапии| занятия)?|ЦЕЛЬ(?: групповой психотерапии| занятия)?|Возрастная категория|Начало группы)\s*:\s*([\s\S]*)$/i);if(m){meta.push({title:canonical(META,m[1]),body:cap(m[2])});current=null;return}m=chunk.match(/^Часть\s+([1-9])\s*:?\s*([\s\S]*)$/i);if(m){current={number:m[1],title:'Часть',parts:bodyParts(m[2])};sections.push(current);return}m=chunk.match(/^(?:([1-9])[.)]\s*)?(НАЧАЛО|Начало|Вводная часть|РАЗОГРЕВ|Разогрев|Интерактивная часть|Основная часть|Практическое упражнение|Заключительная часть|Заключение|Выводы|Рефлексия|В завершении|Завершение)\s*[:.]?\s*([\s\S]*)$/i);if(m){current={number:m[1]||'',title:canonical(SECTIONS,m[2]),parts:bodyParts(m[3])};sections.push(current);return}m=chunk.match(/^([1-9])[.)]\s*([\s\S]*)$/);if(m){const generic=splitNumberedHeading(m[2]);current={number:m[1],title:generic.title,parts:bodyParts(generic.body)};sections.push(current);return}const parts=bodyParts(chunk);if(current)current.parts.push.apply(current.parts,parts);else tail.push.apply(tail,parts)});return expandNarrativeCategories(expandNarrativeProse(v,expandStructuredTopicProse(expandNarrativeTopic({meta,sections,tail}))))}

  // Older therapy notes can contain the entire chronology directly after "Тема:".
  // Only use explicit transitions; do not rewrite or invent clinical observations.
  function expandNarrativeTopic(data){
    const topic=data.meta.find(item=>item.title==='Тема групповой психотерапии');
    if(!topic||!topic.body)return data;
    const quoted=topic.body.match(/^([«"][^»"\n]{3,160}[»"])[.!?]?\s+([\s\S]+)$/);
    if(!quoted)return data;
    const narrative=quoted[2].trim();
    // JavaScript word-boundary matching treats Cyrillic as non-word; use explicit delimiters.
    if(!/^Сначала(?=\s|$|[.,:;!?])/i.test(narrative)||!/(?:Затем|Основная часть\s*:|Активно участвовали|Групповое занятие в целом)/i.test(narrative))return data;
    const fragments=narrative.split(/(?<=[.!?])\s+(?=(?:Сначала(?=\s|$|[.,:;!?])|Затем(?=\s|$|[.,:;!?])|Основная часть\s*:|Активно участвовали(?=\s|$|[.,:;!?])|Групповое занятие в целом(?=\s|$|[.,:;!?])))/i).map(x=>x.trim()).filter(Boolean);
    if(fragments.length<2)return data;
    topic.body=quoted[1];
    let thenCount=0,insertAt=0;
    for(const fragment of fragments){
      let heading='Ход занятия',body=fragment;
      if(/^Сначала(?=\s|$|[.,:;!?])/i.test(fragment))heading='Начало занятия';
      else if(/^Основная часть\s*:/i.test(fragment)){
        heading='Основная часть';body=fragment.replace(/^Основная часть\s*:\s*/i,'');
      }else if(/^Затем(?=\s|$|[.,:;!?])/i.test(fragment)){
        heading=thenCount++===0?'Разминка':'Практическая часть';
      }else if(/^Активно участвовали(?=\s|$|[.,:;!?])/i.test(fragment))heading='Наблюдения за участниками';
      else if(/^Групповое занятие в целом(?=\s|$|[.,:;!?])/i.test(fragment))heading='Итоги';
      data.sections.splice(insertAt++,0,{number:'',title:heading,parts:bodyParts(body)});
    }
    // Later sections may contain several stages in one paragraph as well.
    const splitSections=[];
    for(const section of data.sections){
      if(section.title!=='Основная часть'||section.parts.length!==1||section.parts[0].type!=='p'){
        splitSections.push(section);continue;
      }
      const original=section.parts[0].text;
      const pieces=original.split(/(?<=[.!?])\s+(?=(?:Затем(?=\s|$|[.,:;!?])|Активно участвовали(?=\s|$|[.,:;!?])|Групповое занятие в целом(?=\s|$|[.,:;!?])))/i).map(x=>x.trim()).filter(Boolean);
      if(pieces.length<2){splitSections.push(section);continue}
      section.parts=bodyParts(pieces.shift());
      splitSections.push(section);
      for(const piece of pieces){
        const heading=/^Активно участвовали(?=\s|$|[.,:;!?])/i.test(piece)?'Наблюдения за участниками':
          /^Групповое занятие в целом(?=\s|$|[.,:;!?])/i.test(piece)?'Итоги':'Практическая часть';
        splitSections.push({number:'',title:heading,parts:bodyParts(piece)});
      }
    }
    data.sections=splitSections;
    return data;
  }
  // Reports sometimes put the entire session under a quoted "Тема:" label.
  // Split only at explicit, sentence-initial activity transitions; never
  // invent observations or infer a participant's condition from free prose.
  function expandStructuredTopicProse(data){
    const topic=data.meta.find(item=>item.title==='Тема групповой психотерапии');
    if(!topic||!topic.body)return data;
    const match=/^([«"][^»"\n]{3,160}[»"])[.!?]?\s+([\s\S]+)$/u.exec(topic.body);
    if(!match)return data;
    const narrative=match[2].trim();
    if(!/^(?:Вначале занятия|В начале (?:занятия|встречи)|Занятие началось)(?=\s|[.,:;!?]|$)/iu.test(narrative))return data;
    const pieces=narrative.split(/(?<=[.!?])\s+(?=(?:Затем(?:\s+разминка)?|Далее(?:\s+обсуждение)?|Практическое (?:задание|упражнение)|Активно участвовали|В конце занятия|Группа прошла)(?=\s|[.,:;!?]|$))/iu)
      .map(item=>item.trim()).filter(Boolean);
    // One isolated transition may simply be prose about the theme.
    if(pieces.length<3)return data;
    const steps=[];
    for(const piece of pieces){
      let title='Ход занятия';
      if(/^(?:Вначале занятия|В начале (?:занятия|встречи)|Занятие началось)(?=\s|[.,:;!?]|$)/iu.test(piece))title='Начало занятия';
      else if(/^Затем\s+разминка(?=\s|[.,:;!?]|$)/iu.test(piece))title='Разминка';
      else if(/^Далее\s+обсуждение(?=\s|[.,:;!?]|$)/iu.test(piece))title='Обсуждение';
      else if(/^Практическое (?:задание|упражнение)(?=\s|[.,:;!?]|$)/iu.test(piece))title='Практическая часть';
      else if(/^Активно участвовали(?=\s|[.,:;!?]|$)/iu.test(piece))title='Наблюдения за участниками';
      else if(/^В конце занятия(?=\s|[.,:;!?]|$)/iu.test(piece))title='Завершение';
      else if(/^Группа прошла(?=\s|[.,:;!?]|$)/iu.test(piece))title='Итоги';
      else if(/^Затем(?=\s|[.,:;!?]|$)/iu.test(piece))title='Ход занятия';
      const parts=bodyParts(piece);
      // A brief bridge such as "Далее обсуждение." belongs to the preceding
      // sentence, not to its own paragraph with a large empty gap. Keep the
      // exact authored words and punctuation, and never modify a list/substep.
      if(steps.length&&/^Далее\s+(?:обсуждение|беседа|рефлексия)[.!?]?$/iu.test(piece)){
        const previous=steps[steps.length-1].parts;
        const last=previous[previous.length-1];
        if(last?.type==='p'&&parts.length===1&&parts[0].type==='p'){
          last.text+=' '+parts[0].text;
        }else{
          previous.push(...parts);
        }
        continue;
      }
      if(steps.length&&steps[steps.length-1].title===title)steps[steps.length-1].parts.push(...parts);
      else steps.push({number:'',title,parts});
    }
    // Do not create a timeline unless multiple distinct, explicit steps exist.
    if(new Set(steps.map(step=>step.title)).size<3)return data;
    topic.body=match[1];
    data.sections.unshift(...steps);
    return data;
  }

  // Some psychologists write a narrative with paragraphs rather than labelled
  // "Тема:", "Цель:", etc. Build visual sections only from explicit wording:
  // no inferred observations, paraphrasing or additions to the original text.
  // This also handles older PostgreSQL reports whose blank lines were collapsed
  // by the line-oriented normalization used before the therapy-specific fix.
  function expandNarrativeProse(original,data){
    if(data.meta.length||data.sections.length)return data;
    const chunks=normalize(original).replace(/\[\[ARROW\]\]/g,' ')
      .split(/\n+/).map(chunk=>chunk.trim()).filter(Boolean);
    while(chunks.length&&/^отч[её]т\s+(?:по|о)\s+групповой\s+психотерапии[.!?]?$/i.test(chunks[0]))chunks.shift();
    if(!chunks.length||!/^Занятие\s+(?:было\s+)?посвящено\s+теме(?=\s|$)/i.test(chunks[0]))return data;
    const meta=[],sections=[],tail=[];
    const addMeta=(title,body)=>{if(body.trim())meta.push({title,body:cap(body)})};
    const addSection=(title,body)=>{
      const parts=bodyParts(body);if(parts.length)sections.push({number:'',title,parts});
    };
    const intro=chunks.shift();
    const goal=intro.match(/(?:^|\s)(Цель занятия\s*[—–:-]\s*[\s\S]*)$/i);
    addMeta('Тема групповой психотерапии',goal?intro.slice(0,goal.index).trim():intro);
    if(goal)addMeta('Цель групповой психотерапии',goal[1]);
    let hadStructure=false;
    for(const chunk of chunks){
      if(/^Структура занятия(?=\s|:|$)/i.test(chunk)){
        const practical=chunk.match(/(?:^|\s)(В практической части(?=\s|$)[\s\S]*)$/i);
        if(practical){
          addSection('Ход занятия',chunk.slice(0,practical.index).trim());
          addSection('Практическая часть',practical[1]);
        }else addSection('Ход занятия',chunk);
        hadStructure=true;continue;
      }
      if(/^В практической части(?=\s|$)/i.test(chunk)){
        addSection('Практическая часть',chunk);hadStructure=true;continue;
      }
      if(/^В целом группа(?=\s|$)/i.test(chunk)){
        addSection('Итоги',chunk);continue;
      }
      if(hadStructure){
        const conclusion=chunk.match(/(?:^|\s)(В целом группа(?=\s|$)[\s\S]*)$/i);
        if(conclusion){
          addSection('Наблюдения за участниками',chunk.slice(0,conclusion.index).trim());
          addSection('Итоги',conclusion[1]);continue;
        }
        // Multiple semicolon-separated participant observations.
        if((chunk.match(/;\s*[А-ЯЁ]/g)||[]).length>=2){
          addSection('Наблюдения за участниками',chunk);continue;
        }
      }
      tail.push(...plainParts(chunk));
    }
    // Stay on the existing generic formatter if the narrative has no
    // recognizable stages; arbitrary prose must not be assigned a category.
    return sections.length?{meta,sections,tail}:data;
  }

  // Group therapy notes may be fully narrative. Assign labels only when
  // the source uses a recognizable explicit transition. Preserve its wording,
  // punctuation and participant attribution without inventing observations.
  function narrativeKind(value){
    const text=String(value||'').trim();
    if(/^(?:Занятие началось|Занятие начиналось|В начале (?:занятия|встречи)|Сначала|Структура занятия|Ход занятия|В практической части|В основной части|Содержательная часть|Затем|Далее|После этого|После возвращения)/iu.test(text))return 'Ход занятия';
    if(/^(?:В ходе занятия (?:наиболее активн|участники|часть участников)|Во время занятия (?:участники|часть участников)|Наиболее активн|Активно участвовали|Наблюдения за участниками|По участникам|Наблюдения по участникам|Некоторые участники|Часть участников|Отмечались индивидуальные|В поведении участников)/iu.test(text))return 'Наблюдения за участниками';
    if(/^(?:Все молодцы(?=\s|[,.!?:;]|$)|В целом группа|По итогам занятия|Подводя итоги|Занятие прошло|В завершение занятия|В результате занятия)/iu.test(text))return 'Итоги';
    return '';
  }
  function narrativeSlices(value){
    const text=String(value||'').trim();
    if(!text)return [];
    // Split only at sentence boundaries, never at semicolons between children.
    return text.split(/(?<=[.!?])\s+(?=(?:Занятие началось|В начале (?:занятия|встречи)|Сначала|Содержательная часть|Затем|Далее|После этого|После возвращения|В соответствии с|Структура занятия|Ход занятия|В ходе занятия (?:наиболее активн|участники|часть участников)|Во время занятия (?:участники|часть участников)|Наиболее активн|Активно участвовали|Наблюдения за участниками|По участникам|Наблюдения по участникам|Некоторые участники|В целом группа|Все молодцы|По итогам занятия|Подводя итоги|Занятие прошло|В завершение занятия)(?=\s|[.,:;!?]|$))/iu)
      .map(chunk=>chunk.trim()).filter(Boolean);
  }
  function splitExplicitSectionTransitions(data){
    // A psychologist may add an unlabelled observations/conclusion paragraph
    // after an explicitly named stage. The original parser appends it to the
    // preceding stage, so split only at clear semantic paragraph boundaries.
    const output=[];
    for(const original of data.sections){
      const section={...original,parts:[]};
      output.push(section);
      let current=section;
      for(const part of original.parts||[]){
        if(part.type!=='p'){current.parts.push(part);continue}
        for(const sentence of narrativeSlices(part.text)){
          // A second parsing pass normally creates a paragraph for every
          // sentence. Keep tiny connective phrases on the same line as the
          // preceding sentence, without losing or changing their wording.
          const previous=current.parts[current.parts.length-1];
          if(previous?.type==='p'&&
            /^Далее\s+(?:обсуждение|беседа|рефлексия)[.!?]?$/iu.test(sentence)){
            previous.text+=' '+sentence;
            continue;
          }
          const title=narrativeKind(sentence);
          if((title==='Наблюдения за участниками'||title==='Итоги') &&
            title!==current.title && (current!==section||section.parts.length)){
            current={number:'',title,parts:[]};
            output.push(current);
          }
          current.parts.push({type:'p',text:sentence});
        }
      }
    }
    data.sections=output;
    return data;
  }
  function expandNarrativeCategories(data){
    const originalTail=data.tail||[],remaining=[],preface=[],additional=[];
    // Preserve prose that appeared before the first recognized narrative
    // stage. It must never be rendered after the conclusion.
    const hasExistingSections=data.sections.length>0;
    let current=null;
    const add=(title,body)=>{
      if(!current||current.title!==title){
        current={number:'',title,parts:[]};
        additional.push(current);
      }
      current.parts.push({type:'p',text:body});
    };
    for(const part of originalTail){
      if(part.type!=='p'){remaining.push(part);current=null;continue}
      const text=String(part.text||'').trim();
      if(/^отч[её]т\s+о\s+проведении\s+группов(?:ого|ой)\s+психотерапевтическ(?:ого|ой)\s+занятия(?=\s|[.,:;!?]|$)/iu.test(text)){
        data.meta.unshift({title:'Описание занятия',body:text});
        current=null;continue;
      }
      for(const sentence of narrativeSlices(text)){
        const title=narrativeKind(sentence);
        if(title){add(title,sentence);continue;}
        if(current){current.parts.push({type:'p',text:sentence});continue}
        const partToKeep={type:'p',text:sentence};
        if(!hasExistingSections&&!additional.length)preface.push(partToKeep);
        else remaining.push(partToKeep);
      }
    }
    if(additional.length){
      data.sections.push(...additional);
      data.preface=preface;
      data.tail=remaining;
    }
    return splitExplicitSectionTransitions(data);
  }

  function plainParts(v){
    const lines=normalize(v).replace(/\[\[ARROW\]\]/g,'\n• ').split('\n');
    const out=[];let bullet=[],paragraph=[];
    const flushBullet=()=>{if(bullet.length){out.push({type:'list',items:bullet});bullet=[]}};
    const flushParagraph=()=>{const value=paragraph.join(' ').trim();if(value)out.push({type:'p',text:cap(value)});paragraph=[]};
    for(const rawLine of lines){
      const line=String(rawLine||'').trim();
      if(!line){flushParagraph();flushBullet();continue}
      const bulletMatch=line.match(/^(?:[•·∙▪◦‣*\-]|\d{1,2}[.)])\s+(.+)$/);
      if(bulletMatch){flushParagraph();bullet.push(cap(bulletMatch[1].trim()));continue}
      flushBullet();
      const heading=line.match(/^([^:]{3,90}):\s*$/);
      if(heading){flushParagraph();out.push({type:'heading',text:cap(heading[1])});continue}
      paragraph.push(line);
    }
    flushParagraph();flushBullet();return out;
  }
  function appendParts(parent,parts){parts.forEach(part=>{if(part.type==='heading'){const h=document.createElement('h4');h.className='psych-subheading';h.textContent=part.text;parent.appendChild(h);return}if(part.type==='list'){const ul=document.createElement(part.ordered?'ol':'ul');ul.className='psych-list'+(part.ordered?' psych-list-ordered':'');part.items.forEach(v=>{const li=document.createElement('li');li.textContent=v;ul.appendChild(li)});parent.appendChild(ul);return}if(part.type==='sub'){const box=document.createElement('div');box.className='psych-subsection';const h=document.createElement('div');h.className='psych-subheading';h.textContent=part.title;const p=document.createElement('p');p.textContent=part.text;box.append(h,p);parent.appendChild(box);return}const p=document.createElement('p');p.className='psych-paragraph';p.textContent=part.text;parent.appendChild(p)})}

  // All author-written words must survive the pretty formatter, in order.
  // Generated visual headings may add labels, but they cannot stand in for
  // missing observations. A failed check always displays the exact source.
  function reportWords(value){
    return String(value||'').normalize('NFKC').toLocaleLowerCase('ru-RU')
      .match(/[\p{L}\p{N}]+/gu)||[];
  }
  function contentOfParts(parts){
    const values=[];
    for(const part of parts||[]){
      if(part.type==='list')values.push(...(part.items||[]).map((item,i)=>part.ordered?(i+1)+' '+item:item));
      else if(part.type==='sub')values.push(part.title||'',part.text||'');
      else values.push(part.text||'');
    }
    return values.join(' ');
  }
  function auditSource(source){
    // The UI is allowed to expand recognized metadata labels. Compare
    // their canonical names, while retaining every word of the note itself.
    return String(source||'')
      .replace(/(^|\n)\s*Тема(?: групповой психотерапии| занятия)?\s*[:—–-]/giu,'$1Тема групповой психотерапии:')
      .replace(/(^|\n|(?<=[.!?])\s+)\s*Цель(?: групповой психотерапии| занятия)?\s*[:—–-]/giu,'$1Цель групповой психотерапии:')
      .replace(/^Отч[её]т\s+(?:по|о)\s+групповой\s+психотерапии[.!?]?\s*(?:\n|$)/iu,'');
  }
  function losslessView(source,data){
    const words=reportWords(auditSource(source));
    if(!words.length)return false;
    const presented=[
      ...(data.meta||[]).flatMap(item=>[item.title,item.body]),
      contentOfParts((data.preface||[]).filter(part=>!isRedundantDocumentTitle(part))),
      ...(data.sections||[]).flatMap(section=>[
        section.title==='Часть'&&section.number?'Часть '+section.number:(section.number?section.number+' '+section.title:section.title),contentOfParts(section.parts)
      ]),
      contentOfParts((data.tail||[]).filter(part=>!isRedundantDocumentTitle(part)))
    ].join(' ');
    const shown=reportWords(presented);
    let cursor=0;
    for(const word of words){
      while(cursor<shown.length&&shown[cursor]!==word)cursor++;
      if(cursor===shown.length)return false;
      cursor++;
    }
    return true;
  }
  // When the authored note cannot be divided confidently into named stages,
  // keep a natural, fully styled report. Its paragraphs are slices of the
  // actual source string: no clinical words are rewritten or omitted.
  function renderNaturalReport(container,source){
    const root=document.createElement('div');
    root.className='psych-report psych-report-natural';
    let narrative=source;
    const heading=/^\s*(?:Тема(?: групповой психотерапии| занятия)?)\s*:\s*([«"][^»"\n]{3,180}[»"])[.!?]?\s*/iu.exec(source)
      ||/^\s*(?:Тема(?: групповой психотерапии| занятия)?)\s*:\s*([^\n]{3,160})\n+/iu.exec(source);
    if(heading){
      const intro=document.createElement('section');intro.className='psych-intro';
      const row=document.createElement('div');row.className='psych-intro-row';
      const label=document.createElement('div');label.className='psych-intro-label';
      label.textContent='Тема групповой психотерапии';
      const title=document.createElement('div');title.className='psych-intro-value';
      title.textContent=heading[1];
      row.append(label,title);intro.appendChild(row);root.appendChild(intro);
      narrative=source.slice(heading[0].length);
    }
    const body=document.createElement('section');body.className='psych-natural-body';
    const chunks=narrative.replace(/\r\n?/g,'\n').split(/\n\s*\n+/);
    for(const chunk of chunks){
      const pieces=chunk.split(/(?<=[.!?])\s+(?=(?:Вначале занятия|В начале (?:занятия|встречи)|Сначала|Затем|Далее|Практическое (?:задание|упражнение)|Активно участвовали|В конце занятия|Группа прошла)(?=\s|[.,:;!?]|$))/iu);
      for(const piece of pieces){
        if(!piece.trim())continue;
        const p=document.createElement('p');p.className='psych-paragraph';
        p.textContent=piece.trim();
        body.appendChild(p);
      }
    }
    // Unusual whitespace-only content still remains visible rather than
    // becoming an empty report.
    if(!body.children.length){
      const p=document.createElement('p');p.className='psych-paragraph';
      p.textContent=narrative;body.appendChild(p);
    }
    root.appendChild(body);
    container.replaceChildren(root);
    return true;
  }
  function isRedundantDocumentTitle(part){return part&&part.type==='p'&&/^отч[её]т\s+(?:по|о)\s+групповой\s+психотерапии[.!?]?$/i.test(String(part.text||'').trim())}
  function render(container,v){if(!container)return false;const source=String(v||'');const data=parse(source);if(!losslessView(source,data))return renderNaturalReport(container,source);const visibleTail=data.tail.filter(part=>!isRedundantDocumentTitle(part));if(!data.meta.length&&!data.sections.length){const fallback=plainParts(v);if(fallback.length<2){return renderNaturalReport(container,source)}const formatted=document.createElement('div');formatted.className='psych-report psych-report-plain';appendParts(formatted,fallback);container.replaceChildren(formatted);return true}const root=document.createElement('div');root.className='psych-report';if(data.meta.length){const intro=document.createElement('section');intro.className='psych-intro';data.meta.forEach(item=>{const row=document.createElement('div');row.className='psych-intro-row';const l=document.createElement('div');l.className='psych-intro-label';l.textContent=item.title;const val=document.createElement('div');val.className='psych-intro-value';val.textContent=item.body;row.append(l,val);intro.appendChild(row)});root.appendChild(intro)}if(data.preface&&data.preface.length){const before=document.createElement('section');before.className='psych-preface';appendParts(before,data.preface.filter(part=>!isRedundantDocumentTitle(part)));root.appendChild(before)}if(data.sections.length){const flow=document.createElement('div');flow.className='psych-flow';data.sections.forEach((section,i)=>{const item=document.createElement('section');item.className='psych-step';const rail=document.createElement('div');rail.className='psych-step-rail';const n=document.createElement('div');n.className='psych-step-number';n.textContent=(section.number||String(i+1))+'.';rail.appendChild(n);const body=document.createElement('div');body.className='psych-step-body';const h=document.createElement('h3');h.className='psych-step-title';h.textContent=section.title;body.appendChild(h);appendParts(body,section.parts);item.append(rail,body);flow.appendChild(item)});root.appendChild(flow)}if(visibleTail.length){const tail=document.createElement('section');tail.className='psych-tail';appendParts(tail,visibleTail);root.appendChild(tail)}container.replaceChildren(root);return true}
  function isPsych(){
    const {screen,reportKind}=document.body.dataset;
    if(screen!=='screenReport')return false;
    if(reportKind)return reportKind==='psychology';
    // Compatibility during rollout if the previously cached parent script has no report kind.
    const title=document.getElementById('title');
    return !!title&&/^(?:Психотерапия|Групповая (?:психотерапия|терапия))$/iu.test(String(title.textContent||'').trim());
  }
  function tryFormat(){const box=document.getElementById('reportContent');if(!box||!isPsych()||box.querySelector('.psych-report')||box.querySelector('.report-loading'))return;const text=box.textContent||'';if(text.trim())render(box,text)}
  function start(){const box=document.getElementById('reportContent');if(!box)return;new MutationObserver(()=>setTimeout(tryFormat,0)).observe(box,{childList:true,subtree:true,characterData:true});document.getElementById('btnPsychology')?.addEventListener('click',()=>setTimeout(tryFormat,0));tryFormat()}
  window.MedsiPsychologyFormatter={parse,plainParts,losslessView,render,tryFormat};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
