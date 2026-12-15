'use strict';

function dailyBudget(limit,spent,month,today){
    if(limit<=0||today.slice(0,7)!==month)return null;
    const days=new Date(+month.slice(0,4),+month.slice(5),0).getDate()-Number(today.slice(8))+1;
    return {days,cents:Math.floor(Math.max(0,limit-spent)/days)};
}

function crossedThreshold(limit,before,after){
    if(limit<=0)return 0;
    return [100,90,80].find(p=>before*100<limit*p&&after*100>=limit*p)||0;
}

function budgetCrossing(entry,previous){
    if(entry.kind!=='out')return '';
    const month=entry.day.slice(0,7);
    const totalLimit=Number(Ledger.monthlyBudget());
    const group=mealNames.includes(entry.category)?'餐饮':entry.category;
    const limits=JSON.parse(Ledger.limits())||{};
    const categoryLimit=Number.isSafeInteger(limits[group])?limits[group]:0;
    if(!totalLimit&&!categoryLimit)return '';
    const list=JSON.parse(Ledger.list(month,''));
    if(!list)return '';
    const amounts=expensesBy(list,r=>r.group);
    const edited=previous?.kind==='out'&&previous.day.startsWith(month);
    const oldTotal=totals(list).expense,oldGroup=amounts.get(group)||0;
    const total=crossedThreshold(totalLimit,oldTotal,oldTotal+entry.cents-(edited?previous.cents:0));
    const part=crossedThreshold(categoryLimit,oldGroup,oldGroup+entry.cents-
        (edited&&previous.group===group?previous.cents:0));
    const notices=[];
    if(total)notices.push('月预算已达 '+total+'%');
    if(part)notices.push(group+'预算已达 '+part+'%');
    return notices.join(' · ');
}

function availableNames(type,combine=false){
    const hidden=new Set(JSON.parse(Ledger.hiddenCategories(type)));
    const all=[...baseCats[type],...JSON.parse(Ledger.categories(type))];
    const names=new Set();
    for(const name of all){
        if(hidden.has(name))continue;
        const meal=type==='out'&&mealNames.includes(name);
        if(meal&&hidden.has('餐饮'))continue;
        names.add(combine&&meal?'餐饮':name);
    }
    return orderedCategoryNames(type,[...names]);
}

function budgetDialog(name,limit,names=[]){
    const total=name===null;
    const select=$('limitName');
    select.replaceChildren();
    show('limitName',!total&&!name);
    for(const option of names)select.add(new Option(option,option));
    $('budgetTitle').textContent=total?'月度支出预算':name?name+' · 每月预算':'添加分类预算';
    $('budgetInput').value=limit?(limit/100).toFixed(2):'';
    $('budgetInput').placeholder='每月金额（元）';
    $('budgetError').textContent='';
    show('budgetClear',limit>0);
    const saveLimit=cents=>{
        const ok=total?Ledger.setMonthlyBudget(cents):Ledger.setLimit(name||select.value,cents);
        if(!ok){$('budgetError').textContent='保存失败，请重试';return}
        $('budgetDialog').close();
        renderRoute();
        cue('saved');
    };
    $('budgetClear').onclick=()=>saveLimit(0);
    $('budgetCancel').onclick=()=>$('budgetDialog').close();
    $('budgetForm').onsubmit=e=>{
        e.preventDefault();
        try{
            const raw=$('budgetInput').value.trim();
            const cents=raw?calculate(raw):0;
            if(cents<0||(!limit&&!cents))throw Error('请输入大于零的金额');
            saveLimit(cents);
        }catch(err){$('budgetError').textContent=err.message}
    };
    $('budgetDialog').showModal();
    if(select.hidden)$('budgetInput').focus();
}

function limitRow(name,limit,spent){
    const button=action('',()=>budgetDialog(name,limit),'limitRow');
    const line=el('div','toolLine');
    if(name)line.append(iconBadge(name));
    line.append(el('strong','',name||'月度总预算'),el('span','',limit?'¥'+money(limit)+'  ›':'设置  ›'));
    button.append(line);
    if(limit){
        const track=el('div','limitTrack'),fill=el('i');
        fill.style.width=Math.min(100,spent/limit*100)+'%';
        track.append(fill);
        const state=el('div','toolLine');
        const remaining=limit-spent;
        state.append(el('small','','已用 '+money(spent)),
            el('small','',(remaining>=0?'剩余 ':'超支 ')+money(Math.abs(remaining))));
        if(spent>=limit)button.classList.add('exceeded');
        else if(spent*10>=limit*8)button.classList.add('near');
        button.append(track,state);
    }
    return button;
}

function budgetsPage(page,header,body){
    header.append(el('h1','','预算管理'));
    const all=entriesFor(page.month),expenses=expensesBy(all,r=>r.group);
    const spent=totals(all).expense,limit=Number(Ledger.monthlyBudget());
    const daily=dailyBudget(limit,spent,page.month,localISO());
    const summary=section(body,monthName(page.month));
    summary.append(limitRow(null,limit,spent));
    if(daily){
        summary.append(el('div','dailySummary','每日可用 ¥'+money(daily.cents)+' · 含今天剩 '+daily.days+' 天'));
        const projected=limit-spendingForecast(all,localISO()).estimate;
        summary.append(action('月底预算'+(projected>=0?'预计可余':'预计超出')+' ¥'+money(Math.abs(projected))+' · 查看预测 ›',
            ()=>topPage()&&pages[pages.length-2]?.type==='forecast'?popPage():pushPage({type:'forecast'}),'toolHint'));
    }
    const amounts=new Map(Object.entries(JSON.parse(Ledger.limits())));
    const categories=section(body,'分类预算');
    for(const [name,cents] of amounts)categories.append(limitRow(name,cents,expenses.get(name)||0));
    const options=availableNames('out',true).filter(name=>!amounts.has(name));
    if(options.length)categories.append(action('＋ 添加分类预算',()=>budgetDialog('',0,options),'toolButton'));
    categories.append(el('p','toolHint','预算每月沿用，修改后适用于所有月份。餐饮合计早、中、晚餐。'));
}

function trashPage(header,body){
    header.append(el('h1','','回收站'));
    const list=JSON.parse(Ledger.savedRows(true));
    const card=section(body);
    card.append(el('p','toolHint','删除的账目在本机保留 30 天，到期后自动清除。'));
    if(!list.length)card.append(el('p','empty','回收站为空'));
    for(const row of list){
        const line=el('div','savedRow'),info=el('div','savedText');
        const days=Math.ceil((row.deletedAt+30*86400000-Date.now())/86400000);
        info.append(el('strong','',row.note||row.category),
            el('small','',row.day+' · '+row.category+' · '+Math.max(1,days)+' 天后清除'));
        line.append(iconBadge(row.category),info,el('b','',(row.kind==='out'?'−':'+')+money(row.cents)),
            action('恢复',()=>{
                const restored=Ledger.restoreDeleted(row.uid);
                dismissActionNotice();
                renderRoute();
                notice(restored?'已恢复到 '+row.day:'恢复失败，请重新检查');
                cue(restored?'saved':'alert');
            },'pillAction'));
        card.append(line);
    }
}

function templateDialog(seed={},editing=false,recurring=false){
    const type=$('templateKind'),select=$('templateCategory'),amount=$('templateAmount');
    type.value=seed.kind||'out';
    function fillChoices(){
        select.replaceChildren();
        const names=new Set(availableNames(type.value));
        if(type.value===seed.kind&&seed.category)names.add(seed.category);
        for(const name of names)select.add(new Option(name,name));
        if(type.value===seed.kind&&seed.category)select.value=seed.category;
    }
    fillChoices();
    type.onchange=fillChoices;
    $('templateTitle').textContent=recurring?(editing?'修改周期记账':'新建周期记账'):(editing?'修改模板':'新建快捷模板');
    $('templateSubmit').textContent=recurring?'保存规则':'保存模板';
    show('ruleFields',recurring);
    $('ruleStart').required=recurring;
    $('ruleStart').value=recurring?(seed.anchor||localISO()):'';
    $('ruleLead').value=String(seed.lead||0);
    $('ruleEnd').value=seed.until||'';
    $('ruleFrequency').value=seed.frequency||'month';
    $('ruleHint').textContent='从今天起按所选日期自动记账。短月按月末记，提醒仅针对下一笔，需开启通知，后台受限时可能延迟。';
    const gross=seed.original??seed.cents;
    amount.value=gross?(gross/100).toFixed(2):'';
    $('templateNote').value=seed.note||'';
    $('templateError').textContent='';
    $('templateForm').onsubmit=e=>{
        e.preventDefault();
        try{
            const cents=calculate(amount.value);
            if(cents<=0)throw Error('请输入大于零的金额');
            if(!select.value)throw Error('请先在记账页恢复分类');
            const item={uid:editing?seed.uid:'',kind:type.value,category:select.value,
                cents,note:$('templateNote').value.trim()};
            if(recurring){
                item.frequency=$('ruleFrequency').value;
                item.anchor=$('ruleStart').value;
                item.until=$('ruleEnd').value;
                item.lead=Number($('ruleLead').value);
                if(!item.anchor||item.until&&item.until<item.anchor)throw Error('请检查起止日期');
                if(!editing&&item.until&&item.until<localISO())throw Error('结束日期不能早于今天');
                if(!Ledger.updateRecurring('save',JSON.stringify(item)))throw Error('规则保存失败，请重试');
            }else if(!Ledger.saveTemplate(JSON.stringify(item)))throw Error('模板保存失败，请重试');
            $('templateDialog').close();
            if(topPage()?.type==='templates'){
                if(recurring)topPage().mode='rules';
                renderRoute();
            }
            notice(recurring?'周期规则已保存':'模板已保存');
            cue('saved');
        }catch(err){$('templateError').textContent=err.message}
    };
    $('templateDialog').showModal();
    amount.focus();
}

function useTemplate(item){
    const entry={day:localISO(),kind:item.kind,category:item.category,cents:item.cents,note:item.note};
    const warning=budgetCrossing(entry,null);
    const id=Ledger.save(JSON.stringify(entry));
    if(!id){notice('记账失败，请重试');return}
    const row=JSON.parse(Ledger.entry(id))[0];
    if(!selectedRange&&!explicitDateFilter&&!$('search').value)date=entry.day;
    popPage();
    cue('saved');
    if(!row){notice('已记账');return}
    if(duplicateNotice(row,warning))return;
    actionNotice(warning||'今天已记 '+item.category+' ¥'+money(item.cents),'撤销',()=>{
        if(!Ledger.remove(row.uid)){notice('撤销失败');return}
        renderRoute();
        notice('已撤销');
    });
}

function templatesPage(header,body){
    const page=topPage();
    header.append(segment([['quick','快捷记账'],['rules','周期记账']],page.mode||'quick',mode=>{
        page.mode=mode;page.scroll=0;renderRoute();
    }));
    if(page.mode==='rules'){recurringPage(body);return}
    const list=JSON.parse(Ledger.savedRows(false)),card=section(body);
    card.append(action('＋ 新建模板',()=>templateDialog(),'toolButton'));
    card.append(el('p','toolHint',list.length?'轻点记入今天，长按修改或删除，按住拖动排序。':'也可以在明细里长按一笔账，选择「存为模板」。'));
    const host=el('div','templateList');
    card.append(host);
    for(const item of list){
        const b=el('button','savedRow'),info=el('div','savedText');
        info.append(el('strong','',item.note||item.category),el('small','',(item.kind==='in'?'收入':'支出')+' · '+item.category));
        b.append(iconBadge(item.category),info,el('b','',(item.kind==='out'?'−':'+')+money(item.cents)),el('span','grip','⠿'));
        bindCategory(b,item.uid,()=>useTemplate(item),()=>openActionMenu(b,'快捷模板',[
            ['修改模板',()=>templateDialog(item,true)],
            ['设为周期记账',()=>templateDialog(item,false,true)],
            ['删除模板',()=>{
                if(!Ledger.deleteTemplate(item.uid)){notice('删除失败');return}
                cue('erase');
                renderRoute();
            }]
        ]),order=>{
            if(!Ledger.sortTemplates(JSON.stringify(order)))notice('排序失败');
            renderRoute();
        });
        host.append(b);
    }
}

function openQuickTemplates(){
    if($('restoreProgress').open)return;
    if(!$('editor').hidden){notice('请先完成当前草稿');return}
    dismissRowMenu();
    document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
    if(topPage()?.type==='templates'){
        topPage().mode='quick';
        renderRoute();
    }else pushPage({type:'templates'});
}

function refreshLedger(added){
    if(!$('editor').hidden||document.querySelector('dialog[open]')||rowMenu)return;
    if(!topPage())draw();
    else if(topPage()?.type==='templates'||(added>0&&topPage()?.type!=='library'))renderRoute();
    if(added>0)notice('所有账本共自动记入 '+added+' 笔');
}

function duplicateNotice(row,warning){
    if(!row||!Ledger.duplicate(row.id))return false;
    const text='可能重复 · '+row.category+' ¥'+money(row.cents);
    actionNotice(warning?text+' · '+warning:text,'撤销本笔',()=>{
        if(!Ledger.remove(row.uid)){notice('撤销失败');return}
        if(topPage()?.row?.uid===row.uid)pages.pop();
        if($('editor').hidden)renderRoute();
        notice('已撤销本笔');
    });
    return true;
}

function recurringPage(body){
    const rules=JSON.parse(Ledger.recurring());
    const card=section(body);
    card.append(action('＋ 新建周期记账',()=>templateDialog({},false,true),'toolButton'));
    card.append(el('p','toolHint','到期自动入账，打开账本时补记漏掉的日期。暂停期间跳过，删除规则保留已记账目。'));
    if(rules.some(r=>r.lead&&!r.paused&&r.next)&&Ledger.remindersEnabled?.()===false)
        card.append(action('提醒通知已关闭 · 前往系统设置 ›',()=>Ledger.notificationSettings(),'toolButton'));
    const labels={day:'每天',week:'每周',month:'每月',year:'每年'};
    for(const rule of rules){
        const panel=el('div','rulePanel');
        const row=action('',()=>templateDialog(rule,true,true),'savedRow');
        const info=el('div','savedText');
        const state=rule.paused?'已暂停':rule.next?'下次 '+rule.next:'已结束';
        info.append(el('strong','',rule.note||rule.category),
            el('small','',rule.category+' · '+labels[rule.frequency]+' · '+state));
        if(rule.lead&&rule.next&&!rule.paused){
            const start=shifted(rule.next,-rule.lead);
            info.append(el('small','','提前 '+rule.lead+' 天提醒 · '+(start<=localISO()?'已进入提醒期':start+' 起')));
        }
        row.append(iconBadge(rule.category),info,el('b','',(rule.kind==='in'?'+':'−')+money(rule.cents)));
        const buttons=el('div','ruleButtons');
        function change(op){
            if(!Ledger.updateRecurring(op,JSON.stringify({uid:rule.uid}))){
                notice('更新规则失败，请重试');return;
            }
            renderRoute();
            if(op==='delete')notice('已删除规则，原有账目已保留');
        }
        buttons.append(action('修改',()=>templateDialog(rule,true,true)));
        if(rule.next)buttons.append(action(rule.paused?'恢复':'暂停',()=>change(rule.paused?'resume':'pause')));
        buttons.append(action('删除规则',()=>change('delete')));
        panel.append(row,buttons);
        card.append(panel);
    }
}
