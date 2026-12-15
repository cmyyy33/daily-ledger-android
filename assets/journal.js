'use strict';

const phrases=[
    ['工资',/工资|薪水|发薪|月薪/],['兼职',/兼职|稿费|家教费/],['奖金',/奖金|年终奖/],
    ['理财',/分红|利息|理财收益/],['礼金',/红包|礼金/],
    ['早餐',/早餐|早饭|早上吃/],['午餐',/午餐|午饭|中饭|中餐|中午吃/],
    ['晚餐',/晚餐|晚饭|夜宵|晚上吃/],['交通',/地铁|公交|高铁|打车|滴滴|出租车|单车|车票/],
    ['零食',/咖啡|奶茶|饮料|零食|蛋糕|可乐|雪糕/],['水果',/水果|苹果|香蕉|西瓜/],
    ['蔬菜',/买菜|蔬菜|菜场/],['日用',/日用|纸巾|洗衣液|洗发水|牙膏/],
    ['住房',/房租|电费|水费|物业费|燃气/],['通讯',/话费|宽带|流量包/],
    ['医疗',/看病|挂号|买药|医院|药店/],['娱乐',/电影|游戏|唱歌|会员/],
    ['服饰',/衣服|裤子|鞋子|外套/],['购物',/超市|淘宝|京东|购物/],['汽车',/加油|停车费/]
];

function parseJots(source,today=localISO(),hour=new Date().getHours(),minute=new Date().getMinutes()){
    const text=source.replace(/，/g,';').normalize('NFKC').replace(/(\d),(?=\d{3}(?:[,.\s]|元|块|$))/g,'$1');
    const parts=text.split(/[,;、。\n]+/).map(s=>s.trim()).filter(Boolean);
    const result=[];
    for(const part of parts){
        // Split short label-amount pairs only when each number has an unambiguous label.
        const pairs=part.match(/[^0-9.]+?(?:\d+(?:\.\d+)?|\.\d+)(?:元|块钱?|圆)?/g);
        const split=pairs&&pairs.length>1&&pairs.join('')===part&&
            pairs.every(s=>/[\u4e00-\u9fff]/.test(s.split(/[0-9.]/)[0]))&&
            !/\d\s*(?:月|日|点|号|杯|个|份|斤|瓶|件|盒|袋|张|碗|本|次|人|公里|块\d)/.test(part);
        for(const raw of split?pairs:[part]){
            const original=raw.trim();
            let day=today,invalid=false;
            let line=original.replace(/^(今天|昨天|前天|明天)/,(_,word)=>{
                day=shifted(today,({今天:0,昨天:-1,前天:-2,明天:1})[word]);return '';
            }).trim();
            line=line.replace(/^(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})(?:日|号)?(?=\s|[^\d]|$)/,(_,y,m,d)=>{
                const value=(y||today.slice(0,4))+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
                if(!validDay(value)){invalid=true;day=''}else day=value;
                return '';
            }).trim();
            const income=/^(?:\+|收入|入账)|收到|收红包|收款|到账|赚了|工资|薪水|发薪|月薪|奖金|年终奖|分红|利息|兼职|稿费|收益/.test(line);
            const outgoing=/^-|支出|付了|花了|支付|买了|发红包|送礼/.test(line);
            const kind=outgoing||!income?'out':'in';
            const quantity=/\d+(?:\.\d+)?\s*(?:杯|份|瓶|人|斤|个|件|盒|袋|张|碗|本|次|公里)/g;
            const priced=line.replace(quantity,token=>' '.repeat(token.length));
            const nums=priced.match(/[\d.]+/g)||[];
            const rawAmount=nums.length===1?nums[0]:'';
            if(!/^(?:\d{1,9}(?:\.\d{1,2})?|\.\d{1,2})$/.test(rawAmount)||
                /退款|报销|\d\s*(?:杯|份|瓶|人|斤|个|点|折|%|万|千|百|美元|欧元|刀|角|毛)|\d\s*[+*/-]/.test(priced))invalid=true;
            const index=priced.indexOf(rawAmount);
            const note=(invalid?line:line.slice(0,index).replace(/[¥￥]\s*$/,'')+line.slice(index+rawAmount.length).replace(/^\s*(?:块钱|元|块|圆)/,''))
                .replace(/^[+\-]|^(?:收入|支出|入账|收到|支付|花了|付了)\s*/,'').trim();
            const match=phrases.find(([name,re])=>re.test(line)&&
                (name==='礼金'||(kind==='in')===['工资','兼职','奖金','理财'].includes(name)));
            let category=match?.[0]||'';
            if(!category&&kind==='out'&&/吃|餐饮|食堂|外卖|饭|面条|包子|馄饨/.test(line))
                category=preferredMeal(['早餐','午餐','晚餐'],hour,minute);
            result.push({original,kind,day,category,note,
                amount:invalid?'':rawAmount,warning:invalid?'请核对日期、金额和收支方向':!category?'请核对分类和收支方向':''});
        }
    }
    return result;
}
function validDay(value){
    return /^[1-9]\d{3}-\d\d-\d\d$/.test(value)&&localISO(new Date(value+'T12:00:00'))===value;
}

// Daily mean includes zero-spend days. An unseen day type falls back to the overall mean.
function spendingForecast(rows,today){
    const [start,end]=interval('month',today),days=datesBetween(start,end);
    const costs=expensesBy(rows,r=>r.day),samples=[0,0],spent=[0,0],left=[0,0];
    let planned=0;
    for(const day of days){
        const type=[0,6].includes(new Date(day+'T12:00:00').getDay())?1:0;
        const amount=costs.get(day)||0;
        if(day<=today){samples[type]++;spent[type]+=amount}
        else if(amount)planned+=amount;
        else left[type]++;
    }
    const paid=spent[0]+spent[1],mean=paid/(samples[0]+samples[1]);
    const averages=spent.map((v,i)=>samples[i]?v/samples[i]:mean);
    return {samples,averages,paid,planned,estimate:paid+planned+Math.round(averages[0]*left[0]+averages[1]*left[1])};
}

function memoryDates(day){
    const y=Number(day.slice(0,4)),m=Number(day.slice(5,7)),d=Number(day.slice(8));
    function past(offset){
        const month=new Date(y,m-1-offset,1,12);
        month.setDate(Math.min(d,new Date(y,m-offset,0).getDate()));
        return localISO(month);
    }
    return [['当天',day],['一周前',shifted(day,-7)],['一个月前',past(1)],['一年前',past(12)]];
}

function batchBudget(batch){
    const months=new Map(),alerts=[];
    const limit=Number(Ledger.monthlyBudget()),caps=JSON.parse(Ledger.limits())||{};
    if(!limit&&!Object.keys(caps).length)return '';
    for(const r of batch){
        if(r.kind!=='out')continue;
        const month=r.day.slice(0,7);
        if(!months.has(month))months.set(month,[]);
        months.get(month).push(r);
    }
    for(const [month,added] of months){
        const list=entriesFor(month),old=totals(list).expense;
        const total=crossedThreshold(limit,old,old+totals(added).expense);
        if(total)alerts.push(month+' 月预算已达 '+total+'%');
        const before=expensesBy(list,r=>r.group);
        for(const [group,cents] of expensesBy(added,r=>mealNames.includes(r.category)?'餐饮':r.category)){
            const amount=before.get(group)||0;
            const threshold=crossedThreshold(Number(caps[group])||0,amount,amount+cents);
            if(threshold)alerts.push(group+'预算已达 '+threshold+'%');
        }
    }
    return alerts.length>2?alerts.slice(0,2).join(' · ')+' 等 '+alerts.length+' 项提醒':alerts.join(' · ');
}

function jotPage(page,header,body){
    header.append(el('h1','','随手记'));
    const form=section(body),input=el('textarea'),cards=el('div','jotCards');
    input.placeholder='昨天午餐 18，地铁 3，工资 5000';
    input.maxLength=1000;
    input.setAttribute('aria-label','随手记内容');
    input.value=page.source||'';
    const parse=action('识别并预览',preview,'toolButton');
    form.append(input,el('p','toolHint','每笔用逗号或换行隔开，日期只对所在条目生效。仅在本机识别，确认后才会入账。'),parse);
    const feedback=el('p','jotError');
    feedback.setAttribute('role','alert');
    const commit=action('',saveAll,'toolButton');
    const summary=el('p','toolHint');
    function amounts(){
        let income=0,expense=0;
        for(const item of page.items||[]){
            let value;
            try{value=adjustment(99999999999,item.amount,'').refund}catch(e){value=0}
            if(!value){summary.textContent='还有金额待核对';return}
            if(item.kind==='in')income+=value;else expense+=value;
        }
        summary.textContent=page.items?.length?'收入 '+money(income)+'   ·   支出 '+money(expense):'';
    }
    const options={in:availableNames('in'),out:availableNames('out')};
    body.append(cards,summary,feedback,commit);
    function refresh(){
        amounts();
        commit.hidden=!page.items?.length;
        commit.textContent='确认入账 · '+(page.items?.length||0)+' 笔';
    }
    input.oninput=()=>{
        page.source=input.value;page.items=[];feedback.textContent='';cards.replaceChildren();refresh();
    };
    function preview(){
        input.blur();
        const items=parseJots(input.value);
        page.items=[];cards.replaceChildren();
        feedback.textContent=!items.length?'请先写下收支':items.length>20?'每次最多识别 20 笔，请分批输入':'';
        if(!feedback.textContent){page.items=items;render()}
        refresh();
    }
    function render(){
        cards.replaceChildren();
        for(const item of page.items){
            const card=section(cards),head=el('div','yearHead');
            head.append(el('strong','',item.original),action('移除',()=>{
                page.items=page.items.filter(r=>r!==item);feedback.textContent='';render();refresh();
            }));
            const type=el('select'),category=el('select');
            type.add(new Option('支出','out'));type.add(new Option('收入','in'));type.value=item.kind;
            function choices(){
                const list=options[item.kind];
                const fallback=item.kind==='in'?'其他收入':'其他支出';
                if(!list.includes(item.category))item.category=list.find(n=>item.note.includes(n))||
                    (list.includes(fallback)?fallback:'');
                category.replaceChildren(new Option('请选择分类',''));
                for(const n of list)category.add(new Option(n,n));
                category.value=item.category;
            }
            choices();
            type.onchange=()=>{item.kind=type.value;item.category='';choices();amounts()};
            category.onchange=()=>item.category=category.value;
            const fields=el('div','jotFields');
            type.setAttribute('aria-label','收支类型');category.setAttribute('aria-label','分类');
            fields.append(type,category);
            function field(key,label,mode){
                const node=el('input',key);node.placeholder=label;node.setAttribute('aria-label',label);
                if(mode==='date')node.type='date';
                if(mode==='decimal')node.inputMode=mode;
                node.maxLength=key==='note'?300:12;
                node.value=item[key];node.oninput=()=>{item[key]=node.value;if(key==='amount')amounts()};
                fields.append(node);
            }
            field('amount','金额（元）','decimal');field('day','日期','date');field('note','备注');
            card.append(head,fields);
            if(item.warning)card.append(el('small','jotError',item.warning));
        }
    }
    function saveAll(){
        if(commit.disabled||!page.items?.length)return;
        try{
            const batch=page.items.map(({kind,category,day,amount,note},i)=>{
                if(!validDay(day)||!options[kind].includes(category)||note.length>300)
                    throw Error('请检查第 '+(i+1)+' 笔的日期、分类和备注');
                const cents=adjustment(99999999999,amount,'').refund;
                if(!cents)throw Error('请填写第 '+(i+1)+' 笔金额');
                return {day,kind,category,note,cents};
            });
            const warning=batchBudget(batch);
            commit.disabled=true;
            const result=Ledger.saveBatch(JSON.stringify(batch));
            if(!result)throw Error('未保存，请检查输入后重试');
            page.items=[];page.source='';
            if(!explicitDateFilter&&!selectedRange&&!$('search').value)date=batch[0].day;
            popPage();cue('saved');
            const saved='已记 '+batch.length+' 笔'+(result===2?' · 可能重复':'');
            if(warning||result===2)actionNotice(saved+(warning?' · '+warning:''),'知道了',()=>{});
            else notice(saved);
        }catch(e){commit.disabled=false;feedback.textContent=e.message}
    }
    if(page.items?.length)render();
    refresh();
}

function rewindPage(page,header,body){
    header.append(el('h1','','消费时光机'));
    const controls=section(body),day=el('input');
    day.type='date';day.value=page.day;day.max=localISO();day.min='1001-01-01';
    day.setAttribute('aria-label','回顾日期');
    const change=value=>{
        if(!validDay(value)||value>localISO()||value<day.min){day.value=page.day;return}
        page.day=value;page.scroll=0;renderRoute();
    };
    day.onchange=()=>change(day.value);
    const nav=el('div','monthNav');
    nav.append(action('‹',()=>change(shifted(page.day,-1))),day,action('›',()=>change(shifted(page.day,1))));
    controls.append(nav,el('p','toolHint','看看以前这一天的钱花在了哪里。短月取月末，点日期卡片查看明细。'));
    for(const [label,iso] of memoryDates(page.day)){
        const list=sortedExpenses(entriesFor(iso)).filter(r=>r.cents>0);
        const card=action('',()=>pushPage({type:'day',day:iso}),'memoryCard');
        const head=el('div','yearHead');
        head.append(el('b','',label),el('small','',prettyDay(iso)+'  ›'));
        card.append(head,el('strong','',list.length?'¥'+money(totals(list).expense):'没有净支出'));
        for(const row of list.slice(0,3)){
            const line=el('div','yearHead');
            line.append(el('span','',row.note||row.category),el('span','',numberText(row.cents)));card.append(line);
        }
        if(list.length>3)card.append(el('small','','共 '+list.length+' 笔'));
        body.append(card);
    }
}

function leaderboard(page,header,body){
    header.append(el('h1','',page.type==='leadersDetail'?'上榜明细':'消费排行榜'));
    const rows=sortedExpenses(JSON.parse(Ledger.range(...page.bounds,page.search)))
        .filter(r=>r.cents>0&&(!page.group||r.group===page.group));
    const card=section(body);
    card.append(el('p','toolHint',page.bounds.join(' 至 ')+(page.group?' · '+page.group:'')+(page.search?' · '+page.search:'')));
    const host=el('div','topList');
    function render(mode){
        page.mode=mode;host.replaceChildren();
        const tabs=segment([['purchase','单笔最高'],['day','单日最高'],['note','最常消费']],mode,render);
        host.append(tabs);
        if(mode==='purchase'){
            rows.slice(0,10).forEach((r,i)=>host.append(reportRow(r,i+1)));
        }else{
            const map=new Map();
            for(const row of rows){
                const key=mode==='note'?row.note.trim():row.day;
                if(!key)continue;
                if(!map.has(key))map.set(key,{name:key,total:0,count:0});
                const stat=map.get(key);stat.total+=row.cents;stat.count++;
            }
            const top=[...map.values()].sort((a,b)=>(mode==='note'?b.count-a.count:0)||b.total-a.total);
            for(const [i,g] of top.slice(0,10).entries()){
                const row=action('',()=>pushPage({...page,type:'leadersDetail',key:g.name,scroll:0}),'reportRow');
                const desc=el('div');
                desc.append(el('strong','',g.name),el('small','',g.count+' 笔'));
                row.append(el('span','place',i+1),desc,el('span','rowAmount',money(g.total)));host.append(row);
            }
        }
        if(host.children.length===1)host.append(el('p','empty',mode==='note'?'没有带备注的支出':'暂时没有支出'));
    }
    if(page.type==='leadersDetail'){
        card.append(el('h2','',page.key));
        const details=rows.filter(r=>(page.mode==='note'?r.note.trim():r.day)===page.key);
        for(const row of details.slice(0,page.limit||50))card.append(reportRow(row));
        if(details.length>(page.limit||50))card.append(action('查看更多',()=>{
            page.limit=(page.limit||50)+50;page.scroll=scrollY;renderRoute();
        },'toolButton'));
        return;
    }
    card.append(host);render(page.mode||'purchase');
    card.append(el('p','toolHint','展示净支出前十名。「最常消费」按相同备注出现的次数排序，仅计有备注的支出。'));
}

function forecastPage(page,header,body){
    header.append(el('h1','','月底支出预测'));
    const today=localISO(),month=today.slice(0,7),list=entriesFor(month);
    const {samples,averages,paid,planned,estimate}=spendingForecast(list,today);
    const hero=el('div','billCard yearHero');
    hero.append(el('small','',monthName(month)+' · 预计总支出'),el('strong','',money(estimate)));
    const budget=Number(Ledger.monthlyBudget());
    hero.append(el('span','',budget?(estimate>budget?'预计超出预算 ':'预计预算剩余 ')+money(Math.abs(budget-estimate)):'本月至今已支出 '+money(paid)));
    body.append(hero);
    const card=section(body,'工作日与周末');
    for(const [i,label] of ['工作日','周末'].entries()){
        const line=el('div','fact');
        line.append(el('span','',label+' · '+samples[i]+' 天'),el('strong','',samples[i]?'日均 '+money(Math.round(averages[i])):'暂无样本'));
        card.append(line);
    }
    card.append(metric('已发生的净支出',paid),metric('已录入的未来支出',planned),
        metric('其余日期预计支出',estimate-paid-planned));
    card.append(el('p','toolHint','按本月至今周一至周五、周六和周日分别计算日均，包含今天和零支出日。缺少样本时用整体日均。已录入净支出的未来日期按实际金额计入，尚未入账的周期规则未单独计入。'));
    body.append(action('查看本月预算 ›',()=>pages[pages.length-2]?.type==='budgets'?popPage():pushPage({type:'budgets',month}),'toolButton'));
}

// Render at a fixed resolution independent of screen size and font scaling.
function annualPoster(summary,year,end){
    const canvas=el('canvas');canvas.width=1080;canvas.height=1920;
    const c=canvas.getContext('2d');
    const ink='#302a23',muted='#706859',honey='#ffdb62',green='#389987';
    function box(x,y,w,h,r,fill){
        c.fillStyle=fill;c.beginPath();c.moveTo(x+r,y);
        c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);
        c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.fill();
    }
    function text(value,x,y,size,color=ink,bold=false,right=false,width=900){
        c.fillStyle=color;c.font=(bold?'bold ':'')+size+'px sans-serif';
        c.textAlign=right?'right':'left';c.fillText(value,x,y,width);
    }
    box(0,0,1080,1920,0,'#fff8e4');
    box(0,0,1080,630,0,honey);
    text((Ledger.bookTitle?.()||'日常账本')+'    /    年度报告',72,102,38,ink,true,false,655);
    text(year,1008,112,78,ink,true,true);
    text('年度结余（元）',72,229,36);
    text(money(summary.balance),66,369,116,ink,true);
    for(const [i,[name,val]] of [['收入',money(summary.income)],['支出',money(summary.expense)],['结余率',summary.rate]].entries()){
        text(name,72+321*i,464,32,muted);text(val,72+321*i,524,43,ink,true,false,292);
    }
    box(44,583,992,578,42,'#ffffff');
    text('每月收支',95,674,47,ink,true);
    for(const [i,color] of [green,'#e8af28'].entries()){
        box(667+i*165,645,26,26,7,color);text(i?'支出':'收入',708+i*165,671,32);
    }
    const max=summary.months.reduce((max,m)=>Math.max(max,m.income,m.expense),1);
    for(let j=0;j<4;j++)box(99,748+95*j,882,2,0,'#f0ede6');
    summary.months.forEach((m,i)=>{
        const x=111+i*74;
        [m.income,m.expense].forEach((v,k)=>{
            if(!v)return;
            const height=Math.max(6,285*v/max);
            box(x+25*k,1033-height,21,height,3,k?'#e8af28':green);
        });
        text(i+1,x+23,1090,29,muted,false,true);
    });
    box(44,1193,992,556,42,'#ffffff');
    text('支出去向',95,1280,47,ink,true);
    const list=[...summary.groups.out].filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]).slice(0,5);
    if(!list.length)text('本年度没有净支出',95,1420,36,muted);
    list.forEach(([label,n],i)=>{
        const y=1360+i*82;
        text(label,95,y,34,ink,true,false,390);
        text((100*n/summary.expense).toFixed(1)+'%',610,y,32,muted,false,true);
        text(money(n),978,y,34,ink,true,true,330);
        box(95,y+16,882,10,5,'#f6f3eb');box(95,y+16,Math.max(10,882*n/summary.expense),10,5,honey);
    });
    text('记账 '+summary.days+' 天   ·   '+summary.count+' 笔',78,1845,34,ink,true,false,493);
    text('截至 '+end.replace(/-/g,'.'),1002,1845,32,muted,false,true);
    return canvas;
}

function posterPage(page,header,body){
    header.append(el('h1','','年度海报'));
    if(amountsHidden){body.append(el('p','empty','请先关闭金额隐藏'));return}
    const canvas=annualPoster(page.data,page.year,page.end);
    const button=action('保存长图到下载目录',()=>{
        if(amountsHidden||button.disabled)return;
        try{
            const url=canvas.toDataURL('image/png');
            if(!url.startsWith('data:image/png;base64,'))throw Error();
            button.disabled=true;button.textContent='正在保存…';
            Ledger.poster(page.year,url.split(',')[1]);
        }catch(e){button.disabled=false;button.textContent='重试保存';notice('海报生成失败')}
    },'toolButton');
    button.id='posterSave';
    body.append(canvas,el('p','toolHint','海报包含账本名称、收支金额与前五项分类，不含逐笔备注。保存至 Download/日常账本。'),button);
}

function posterDone(ok){
    const button=$('posterSave');
    if(button){button.disabled=false;button.textContent=ok?'已保存 · 再保存一份':'重试保存'}
}
