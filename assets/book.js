'use strict';
const $ = id=>document.getElementById(id);
const baseCats={out:['早餐','午餐','晚餐','购物','日用','交通','蔬菜','水果','零食','运动','娱乐','通讯','服饰','美容','住房','居家','孩子','长辈','社交','旅行','烟酒','数码','汽车','医疗','书籍','学习','宠物','礼金','礼物','办公','维修','捐赠','彩票','亲友','快递','其他支出'],in:['工资','兼职','理财','礼金','奖金','其他收入']};
let tab='detail',scale='month',date=localISO(),edit=null,kind='out',category='',rows=[];
const len=()=>({year:4,month:7,day:10}[scale]);
const period=()=>date.slice(0,len());
let selectedRange=null,explicitDateFilter=false,searchAll=false,searchTimer=null,restoreMode='merge',pendingReplaceAction=null;
function clearDateFilter(){
    selectedRange=null;explicitDateFilter=false;scale='month';date=localISO();homeScroll=0;draw();window.scrollTo(0,0);
}
function detailBounds(){
    if(selectedRange)return selectedRange;
    const p=period();
    if(scale==='year')return [p+'-01-01',p+'-12-31'];
    if(scale==='month')return [p+'-01',p+'-'+new Date(Number(p.slice(0,4)),Number(p.slice(5)),0).getDate()];
    return [p,p];
}
function activeBounds(){
    return searchAll && $('search').value.trim() ? ['',''] : detailBounds();
}
const show=(id,visible)=>{$(id).hidden=!visible};
const el=(tag,cls,content)=>{const n=document.createElement(tag); if(cls)n.className=cls; if(content!==undefined)n.textContent=content;return n};
function notice(message){$('toast').textContent=message;show('toast',true);clearTimeout(notice.timer);notice.timer=setTimeout(()=>show('toast',false),1800)}
function selectTab(next){
    if(next==='chart'&&tab==='detail'){chart.linked=true;chart.group=null;chart.point=null;chart.expanded=false;chart.anchor=date}
    tab=next;draw();window.scrollTo(0,0);
}
function stepPeriod(delta){
    if(selectedRange)return;
    let next;
    if(scale==='day')next=shifted(date,delta);
    else if(scale==='month')next=interval('month',date.slice(0,7)+'-01',delta)[0];
    else next=interval('year',date.slice(0,4)+'-01-01',delta)[0];
    const y=Number(next.slice(0,4));
    if(!y||y<1000||y>9999)return;
    const today=localISO();
    if(scale==='month'&&next.slice(0,7)===today.slice(0,7)){date=today;explicitDateFilter=false}
    else if(scale==='day'&&next===today){date=today;explicitDateFilter=false}
    else if(scale==='year'&&next.slice(0,4)===today.slice(0,4)&&!explicitDateFilter){date=today}
    else{date=next;explicitDateFilter=true}
    homeScroll=0;draw();window.scrollTo(0,0);
}
function renderBudget(expenseCents){
    const bar=$('budgetBar');
    const isMonthView=tab==='detail'&&scale==='month'&&!selectedRange&&!(searchAll&&$('search').value.trim());
    show('budgetBar',isMonthView);
    if(!isMonthView)return;
    const budget=Number(Ledger.monthlyBudget?.()||0);
    const daily=dailyBudget(budget,expenseCents,period(),localISO());
    $('perDay').textContent=daily?'含今天还剩 '+daily.days+' 天 · 每日可用 ¥'+money(daily.cents):'';
    bar.classList.toggle('unset',budget<=0);
    bar.classList.toggle('over',budget>0&&expenseCents>budget);
    if(budget<=0){
        $('budgetLabel').textContent='月度预算';
        $('budgetValue').textContent='点击设置 ›';
        $('budgetFill').style.width='0%';
        return;
    }
    const remain=budget-expenseCents;
    const pct=Math.floor(expenseCents*100/budget);
    $('budgetLabel').textContent='月预算 ¥'+money(budget)+' · 已用 '+pct+'%';
    $('budgetValue').textContent=remain>=0?'剩余 ¥'+money(remain):'超支 ¥'+money(-remain);
    $('budgetFill').style.width=Math.min(100,pct)+'%';
}
function draw(){
    const p=period();
    $('periodLabel').textContent=scale==='month'?Number(p.slice(5))+'月':scale==='day'?p.slice(5):p+'年';
    if(selectedRange)$('periodLabel').textContent='选定时段';
    show('prevPeriod',!selectedRange);show('nextPeriod',!selectedRange);
    const detail=tab==='detail';
    if(detail)document.querySelector('#home nav').hidden=false;
    show('detailPane',detail);show('chartPane',!detail);
    $('detailTab').classList.toggle('active',detail);$('chartTab').classList.toggle('active',!detail);
    show('detailsHead',detail);
    if(!detail){drawCharts();return}
    const data=JSON.parse(Ledger.range(...detailBounds(),''));
    if(!data){notice('读取账目失败，请重新打开账本');return}
    rows=data;
    $('yearLabel').textContent=date.slice(0,4)+'年';
    drawRecords();
}
function drawRecords(){
    const rawSearch=$('search').value.trim();
    const search=rawSearch.toLowerCase();
    const bounds=activeBounds();
    const filtered=search?JSON.parse(Ledger.range(...bounds,rawSearch)):rows;
    if(!filtered){notice('读取明细失败');return}
    const summary=totals(filtered);
    for(const name of ['income','expense','balance'])$(name).textContent=money(summary[name]);
    renderBudget(totals(rows).expense);
    const host=$('records');host.replaceChildren();
    $('count').textContent=(search&&searchAll?'全部时间 · ':'')+filtered.length+' 笔';
    if(selectedRange||explicitDateFilter){
        const bar=el('div','rangeSummary');
        bar.append(el('span','',selectedRange?selectedRange.join(' 至 '):period()),action('导出明细',()=>transferFile('report')),action('清除日期筛选',clearDateFilter));
        host.append(bar);
    }
    if(!filtered.length){
        const box=el('div','empty');box.style.marginTop='14px';
        box.append(el('b','',search?'没有匹配的备注或分类':'这段时间还没有账目'),el('span','',search?(searchAll?'试试其他关键词':'试试切换「全部时间」或其他关键词'):'点下方「记一笔」添加收支'));host.append(box);return;
    }
    const groups=new Map();
    for(const r of filtered){if(!groups.has(r.day))groups.set(r.day,[]);groups.get(r.day).push(r)}
    for(const [day,list] of groups){
        const head=el('div','dayHeader'),sum=totals(list);
        head.append(el('b','',prettyDay(day,search&&searchAll)),el('small','','收 '+money(sum.income)+' · 支 '+money(sum.expense)));
        const box=el('div','rows');host.append(head,box);
        for(const row of list){
            const button=el('button','record'),desc=el('span','desc'),incoming=row.kind==='in';
            desc.append(el('strong','',row.note||row.category));
            if(row.note||row.refund||row.reimbursement)desc.append(el('small','',
                [row.note?row.category:'',row.refund?'已退款':'',row.reimbursement?'已报销':''].filter(Boolean).join(' · ')));
            button.append(iconBadge(row.category),desc,el('b',incoming?'positive':'',(incoming?'+':'−')+money(row.cents)));
            bindRecord(button,row);box.append(button);
        }
    }
}
function scheduleSearch(){
    clearTimeout(searchTimer);
    searchTimer=setTimeout(drawRecords,180);
}
function startNew(){if($('restoreProgress').open||!$('editor').hidden)return;dismissRowMenu();document.querySelectorAll('dialog[open]').forEach(d=>d.close());openEditor(null)}
function openEditor(row,repeat=false,draft=null) {
    dismissActionNotice();
    if(!$('home').hidden&&!topPage()&&!draft)homeScroll=window.scrollY;
    edit=repeat?null:row;kind=row?row.kind:'out';category=row?row.category:firstCategory();
    editorSeed=row;
    $('expression').value=row?((row.original??row.cents)/100).toFixed(2):'';
    if(row&&!repeat&&(row.refund||row.reimbursement))notice('正在编辑原始金额，已到账抵扣将保留');
    replaceAmount=repeat;
    $('note').value=row?row.note:'';$('entryDay').value=edit?edit.day:localISO();
    if(draft){
        kind=draft.kind;category=draft.category;$('expression').value=draft.expression;
        $('note').value=draft.note;$('entryDay').value=draft.day;replaceAmount=draft.replaceAmount;
    }
    finishNote();updateDateLabel();$('formError').textContent='';
    show('remove',!!edit);
    show('subpage',false);show('home',false);show('editor',true);refreshChoices();calcPreview();window.scrollTo(0,0);
    rememberDraft();
}
function openEditorFromFx(cents,noteText){
    pages.length=0;
    openEditor(null);
    $('expression').value=(cents/100).toFixed(2);
    $('note').value=noteText;
    replaceAmount=false;
    calcPreview();
    rememberDraft();
}
let lastDraft='';
function rememberDraft(){
    if($('editor').hidden)return;
    const value=JSON.stringify({id:edit?.id||0,seed:editorSeed,kind,category,expression:$('expression').value,
        note:$('note').value,day:$('entryDay').value,replaceAmount,date,scale,selectedRange,explicitDateFilter,
        search:$('search').value,homeScroll});
    if(value!==lastDraft){Ledger.storeDraft(value);lastDraft=value}
}
function resumeDraft(){
    const raw=Ledger.loadDraft();
    if(!raw)return;
    const d=JSON.parse(raw);
    let seed=d.seed;
    if(d.id){
        seed=JSON.parse(Ledger.entry(d.id))[0];
        if(!seed||seed.uid!==d.seed?.uid){Ledger.storeDraft('');return}
    }
    date=d.date;scale=d.scale;selectedRange=d.selectedRange;explicitDateFilter=d.explicitDateFilter;
    $('search').value=d.search;show('searchRow',!!d.search);homeScroll=d.homeScroll;
    openEditor(seed,!d.id&&!!seed,d);
}
function orderedCategoryNames(targetKind,names){
    const pinned=JSON.parse(Ledger.pins(targetKind));
    const manual=JSON.parse(Ledger.categoryOrder(targetKind));
    const sequence=[...new Set([...manual,...pinned,...names])].filter(n=>names.includes(n));
    return [...sequence.filter(n=>pinned.includes(n)),...sequence.filter(n=>!pinned.includes(n))];
}
function refreshChoices(){
    [...$('kinds').children].forEach(b=>b.classList.toggle('on',b.dataset.kind===kind));
    const box=$('choices');box.replaceChildren();
    const saved=JSON.parse(Ledger.categories(kind));
    const hidden=new Set(JSON.parse(Ledger.hiddenCategories(kind)));
    const pinned=JSON.parse(Ledger.pins(kind));
    const ordered=names=>orderedCategoryNames(kind,names);
    const drop=(moved,visible,target,all)=>{
        const slots=new Set(visible);
        let i=0;
        const sequence=ordered(all).map(n=>slots.has(n)?visible[i++]:n);
        if(!Ledger.reorder(kind,JSON.stringify(sequence),moved,pinned.includes(target)))notice('排序未保存，请重试');
        refreshChoices();
    };
    const meals=ordered(mealNames).filter(n=>!hidden.has(n));
    const pinAction=name=>[pinned.includes(name)?'取消置顶':'置顶',()=>{
        Ledger.pin(kind,name,!pinned.includes(name));refreshChoices();
    }];
    const historical=editorSeed?.kind===kind&&editorSeed.category===category?[category]:[];
    const names=new Set([...baseCats[kind],...saved,...historical].map(n=>kind==='out'&&mealNames.includes(n)?'餐饮':n));
    for(const name of [...ordered([...names]),null]){
        const meal=kind==='out'&&name==='餐饮';
        const original=historical.includes(name)||(meal&&historical.some(n=>mealNames.includes(n)));
        if(!original&&(hidden.has(name)||(meal&&!meals.length)))continue;
        const chosen=category===name||(meal&&mealNames.includes(category));
        const b=el('button',chosen?'on':'');b.append(iconBadge(name||'设置'),el('span','',name||'自定义'));
        const select=()=>{
            if(!name){categoryForm('');return}
            category=meal?(meals.includes(category)?category:preferredMeal(meals)||category):name;
            refreshChoices();
        };
        if(name){
            const isCustom=!meal&&!baseCats[kind].includes(name)&&saved.includes(name);
            const isBuiltin=meal||baseCats[kind].includes(name);
            const menu=[];
            if(isCustom)menu.push(['修改',()=>categoryForm(name)]);
            if(isBuiltin||isCustom)menu.push(['移除',()=>setCategoryHidden(name,true)]);
            if(isCustom)menu.push(['删除',()=>changeCategory(name,'')]);
            if(isBuiltin||isCustom)menu.push(pinAction(name));
            if(menu.length)bindCategory(b,name,select,()=>openActionMenu(b,'分类操作',menu),(order,target)=>drop(name,order,target,[...names]));
            else b.onclick=select;
        }else b.onclick=select;
        box.append(b);
    }
    show('meals',kind==='out'&&(mealNames.includes(category)||category==='餐饮'));$('meals').replaceChildren();
    for(const name of ordered(mealNames).filter(n=>meals.includes(n)||category===n)){
        const b=el('button',category===name?'on':'',name);
        bindCategory(b,name,()=>{category=name;refreshChoices()},()=>openActionMenu(b,'分类操作',[['移除',()=>setCategoryHidden(name,true)],pinAction(name)]),
            (order,target)=>drop(name,order,target,mealNames));
        $('meals').append(b);
    }
    rememberDraft();
}
const mealNames=['早餐','午餐','晚餐'];
function firstCategory(){
    const hidden=new Set(JSON.parse(Ledger.hiddenCategories(kind)));
    const saved=JSON.parse(Ledger.categories(kind));
    const meals=orderedCategoryNames(kind,mealNames).filter(n=>!hidden.has(n));
    const topNames=[...new Set([...baseCats[kind],...saved].map(n=>kind==='out'&&mealNames.includes(n)?'餐饮':n))];
    for(const name of orderedCategoryNames(kind,topNames)){
        if(hidden.has(name))continue;
        if(kind==='out'&&name==='餐饮'){
            if(meals.length)return preferredMeal(meals);
            continue;
        }
        return name;
    }
    return '';
}
function setCategoryHidden(name,hide){
    if(!Ledger.hideCategory(kind,name,hide)){notice('分类更新失败');return}
    if(hide&&(category===name||(name==='餐饮'&&mealNames.includes(category))))category=firstCategory();
    if(!hide&&!category)category=firstCategory();
    refreshChoices();
    if($('categoryShelf').open)renderShelf();
    notice(hide?'分类已移除，可在右上角 ＋ 恢复':'分类已恢复');
}
function renderShelf(){
    const host=$('hiddenList'),hidden=JSON.parse(Ledger.hiddenCategories(kind));
    const saved=new Set(JSON.parse(Ledger.categories(kind)));
    host.replaceChildren();
    for(const name of hidden){
        const isCustom=!baseCats[kind].includes(name)&&name!=='餐饮'&&saved.has(name);
        if(isCustom){
            const row=el('div','restoreRow restoreSplit');
            const main=action('',()=>setCategoryHidden(name,false),'restoreMain');
            main.append(iconBadge(name),el('span','',name),el('small','','恢复'));
            const del=action('删除',()=>{if(changeCategory(name,''))renderShelf()},'restoreDel');
            del.dataset.delete='';
            row.append(main,del);host.append(row);
        }else{
            const b=action('',()=>setCategoryHidden(name,false),'restoreRow');
            b.append(iconBadge(name),el('span','',name),el('small','','恢复'));host.append(b);
        }
    }
    if(!hidden.length)host.append(el('p','muted','暂无已移除的分类'));
}
function iconBadge(name){const badge=el('i','catIcon');badge.append(categoryIcon(name));return badge}
function updateDateLabel(){$('keyDateText').textContent=$('entryDay').value===localISO()?'今天':$('entryDay').value.slice(5);rememberDraft()}
function leaveEditor(saved=false){
    if(!saved)Ledger.storeDraft('');
    lastDraft='';
    finishNote();show('editor',false);renderRoute();
}
function calcPreview(){
    const expr=$('expression').value;
    try{$('result').textContent='＝ ¥'+money(calculate(expr))}
    catch(e){$('result').textContent=expr?e.message:''}
}
let editorSeed=null,replaceAmount=false;
function keyPress(key){
    const input=$('expression');
    input.value=appendExpressionKey(input.value,key,replaceAmount);
    replaceAmount=false;
    // The keypad owns an end cursor. Android can reset an unfocused field's selection to zero.
    input.setSelectionRange(input.value.length,input.value.length);
    input.scrollLeft=input.scrollWidth;
    calcPreview();
}
function save(){
    try{
        const cents=calculate($('expression').value);
        if(cents<=0)throw Error('请输入大于零的金额');
        const day=$('entryDay').value,cat=category;
        if(!/^[1-9]\d{3}-\d\d-\d\d$/.test(day))throw Error('请选择正确的日期');
        if(!cat)throw Error('请先选择分类，或点右上角 ＋ 恢复分类');
        const deducted=(edit?.refund||0)+(edit?.reimbursement||0);
        if(deducted&&kind!=='out')throw Error('请先清空这笔支出的退款和报销');
        if(cents<deducted)throw Error('原金额不能低于退款和报销之和');
        const entry={id:edit?edit.id:0,uid:edit?.uid,day,kind,category:cat,cents,note:$('note').value.trim()};
        const warning=budgetCrossing({...entry,cents:cents-deducted},edit);
        const id=Ledger.save(JSON.stringify(entry));
        if(!id)throw Error('保存失败，请检查后重试');
        if(edit&&topPage()?.type==='receipt')Object.assign(topPage().row,entry,{original:cents,cents:cents-deducted,group:kind==='out'&&mealNames.includes(cat)?'餐饮':cat});
        if(!edit&&!selectedRange&&!explicitDateFilter&&!$('search').value)date=day;
        const isNew=!edit;
        leaveEditor(true);cue('saved');
        if(isNew&&duplicateNotice(JSON.parse(Ledger.entry(id))[0],warning))return;
        actionNotice(warning||'已保存 '+cat+' ¥'+money(cents-deducted),'查看这笔',()=>{
            const row=JSON.parse(Ledger.entry(id))[0];
            if(row&&topPage()?.row?.id!==row.id)openReceipt(row);
        });
    }catch(e){cue('alert');$('formError').textContent=e.message;$('formError').scrollIntoView({block:'nearest'})}
}
function handleBack(){
    if($('restoreProgress').open)return true;
    if(topPage()?.type==='library'&&topPage().form){topPage().form=null;renderRoute();return true}
    if(dismissRowMenu())return true;
    for(const id of ['privacyDialog','adjustDialog','templateDialog','confirmReplace','budgetDialog','filterCalendar','categoryForm','categoryShelf','backupLibrary','filesPanel'])if($(id).open){$(id).close();return true}
    if($('dateSheet').open){$('dateSheet').close();return true}
    if(!$('finishNote').hidden){finishNote();return true}
    if(!$('editor').hidden){leaveEditor();return true}
    if(dismissTip())return true;
    if(topPage()){popPage();return true}
    if(tab==='chart'&&chart.group!==null){clearGroup();return true}
    if(tab==='chart'){selectTab('detail');return true}
    if($('search').value||!$('searchRow').hidden){$('search').value='';searchAll=false;$('searchScope').textContent='当前时段';$('searchScope').classList.remove('on');show('searchRow',false);drawRecords();return true}
    return false;
}
$('detailTab').onclick=()=>selectTab('detail');$('chartTab').onclick=()=>selectTab('chart');
function syncPrivacy(){
    const wasHidden=amountsHidden;
    amountsHidden=!!Ledger.masked?.();
    document.documentElement.classList.toggle('masked',amountsHidden);
    $('privacyLink').textContent=amountsHidden?'金额已隐藏':'隐私设置';
    $('maskToggle').setAttribute('aria-checked',String(amountsHidden));
    $('lockToggle').setAttribute('aria-checked',String(!!Ledger.protectedBook?.()));
    if(wasHidden!==amountsHidden){
        dismissActionNotice();show('toast',false);dismissTip(true);
        $('subpage').replaceChildren();
        $('undoText').textContent='';
        $('toast').textContent='';
        $('trend').replaceChildren();
        draw();
    }
}
$('privacyLink').onclick=()=>{syncPrivacy();$('privacyDialog').showModal()};
$('maskToggle').onclick=()=>Ledger.mask(!amountsHidden);
$('lockToggle').onclick=()=>Ledger.toggleLock();
$('billLink').onclick=()=>pushPage({type:'bills',mode:'month',year:date.slice(0,4)});
$('fxLink').onclick=()=>pushPage({type:'fx',from:'USD',to:'CNY',amount:'1'});
$('filterLink').onclick=$('period').onclick=()=>openCalendar('detail');
$('prevPeriod').onclick=()=>stepPeriod(-1);
$('nextPeriod').onclick=()=>stepPeriod(1);
$('budgetBar').onclick=()=>pushPage({type:'budgets',month:period()});
$('templatesLink').onclick=()=>pushPage({type:'templates'});
$('trashLink').onclick=()=>pushPage({type:'trash'});
$('jotLink').onclick=()=>amountsHidden?notice('请先关闭金额隐藏，方便核对每笔金额'):pushPage({type:'jot'});
$('rewindLink').onclick=()=>{
    const target=chart.point?.length===10?chart.point:(chart.linked&&selectedRange?selectedRange[0]:localISO());
    pushPage({type:'rewind',day:target>localISO()||target<'1001-01-01'?localISO():target});
};
$('leadersLink').onclick=()=>pushPage({type:'leaders',group:chart.group,
    bounds:chart.linked?detailBounds():interval(chart.unit,chart.anchor),search:chart.linked?$('search').value.trim():''});
$('forecastLink').onclick=()=>pushPage({type:'forecast'});
$('heatLink').onclick=()=>openInsight('heat');
$('mealLink').onclick=()=>openInsight('food');
$('searchLink').onclick=()=>{
    const next=$('searchRow').hidden;
    show('searchRow',next);
    if(!next){$('search').value='';searchAll=false;$('searchScope').textContent='当前时段';$('searchScope').classList.remove('on');drawRecords();}
    else $('search').focus();
};
$('searchScope').onclick=()=>{
    searchAll=!searchAll;
    $('searchScope').textContent=searchAll?'全部时间':'当前时段';
    $('searchScope').classList.toggle('on',searchAll);
    drawRecords();
};
$('newEntry').onclick=startNew;$('search').oninput=scheduleSearch;
$('kinds').onclick=e=>{if(e.target.dataset.kind&&e.target.dataset.kind!==kind){kind=e.target.dataset.kind;category=firstCategory();refreshChoices()}};
$('restoreCat').onclick=()=>{renderShelf();$('categoryShelf').showModal()};
$('addCustom').onclick=()=>{$('categoryShelf').close();categoryForm('')};
function updateRestoreMode(mode){
    restoreMode=mode;
    for(const b of $('restoreMode').children)b.classList.toggle('on',b.dataset.mode===mode);
    $('restoreHint').textContent=mode==='replace'
        ?'多账本备份将覆盖所有账本，旧版单账本备份仅覆盖当前账本。'
        :'按账本编号补入缺少的记录，同名不同编号会分开保存。旧版单账本备份导入当前账本。';
    $('restoreHint').classList.toggle('warn',mode==='replace');
}
$('restoreMode').onclick=e=>{if(e.target.dataset.mode)updateRestoreMode(e.target.dataset.mode)};
$('replaceCancel').onclick=()=>{pendingReplaceAction=null;$('confirmReplace').close()};
$('replaceConfirm').onclick=()=>{
    const fn=pendingReplaceAction;pendingReplaceAction=null;$('confirmReplace').close();
    if(fn)fn();
};
function runRestore(fn){
    if(restoreMode==='replace'){
        pendingReplaceAction=fn;
        $('confirmReplace').showModal();
        return;
    }
    fn();
}
function transferFile(type){
    if(type==='restore'){
        updateRestoreMode('merge');
        $('filesPanel').close();$('backupList').replaceChildren(el('p','muted','正在读取备份…'));
        $('backupLibrary').showModal();Ledger.transfer('list','','','');return;
    }
    if(type==='other'){
        $('backupLibrary').close();
        runRestore(()=>Ledger.transfer(restoreMode==='replace'?'other_replace':'other','','',''));
        return;
    }
    Ledger.transfer(type,...activeBounds(),$('search').value.trim());
}
function showBackupLibrary(list){
    const host=$('backupList');host.replaceChildren();
    if(!list?.length){host.append(el('p','muted',list?'这里暂未列出备份。重装或换机后，请点「从其他位置导入」，在下载目录的「日常账本」文件夹选择 .ledger 文件。':'无法读取备份列表，可从其他位置导入。'));return}
    for(const file of list){
        const b=action('',()=>{
            $('backupLibrary').close();
            runRestore(()=>Ledger.importBackup(file.uri,restoreMode==='replace'));
        },'fileAction');
        b.append(el('span','',file.name),el('small','',file.legacy?'来自旧版备份文件夹 · 点按导入':new Date(file.time).toLocaleString('zh-CN',{hour12:false})+' · 点按导入'));
        host.append(b);
    }
}
$('filesLink').onclick=()=>{
    const bounds=activeBounds();
    $('reportScope').textContent=$('bookName').textContent+' · '+(bounds[0]?bounds.join(' 至 '):'全部时间')+' · '+$('count').textContent;
    refreshBackupStatus();
    $('filesPanel').showModal();
    requestBackupCheck();
};
function requestBackupCheck(){$('backupCheck').textContent='正在检查最近备份…';Ledger.checkBackup()}
function setBackupCheck(message){refreshBackupStatus();$('backupCheck').textContent=message}
function refreshBackupStatus(){
    const s=JSON.parse(Ledger.backupStatus());
    const last=s.time?new Date(s.time).toLocaleString('zh-CN',{hour12:false}):'暂无';
    $('backupState').textContent=(s.enabled?'自动备份已开启':'自动备份未开启')+' · 最近成功：'+last+(s.time?'，共 '+s.count+' 笔':'');
    $('backupError').textContent=s.error;
    const name=Ledger.lastExport();
    $('lastExport').textContent='最近导出：'+name;show('lastExportRow',!!name);
    show('shareExportBtn',!!name&&!!Ledger.canShareLastExport?.());
    show('enableBackup',!s.enabled);
    show('stopBackup',s.enabled);show('retryBackup',s.enabled&&!!s.error);
}
$('shareExportBtn').onclick=()=>Ledger.shareLastExport?.();
window.onExportSaved=(name,canShare)=>{
    refreshBackupStatus();
    if(canShare&&!$('filesPanel').open)actionNotice('已保存 '+name,'分享',()=>Ledger.shareLastExport?.());
};
for(const [id,op] of [['enableBackup','on'],['stopBackup','off'],['retryBackup','retry']])
    $(id).onclick=()=>{$('backupCheck').textContent='正在检查最近备份…';Ledger.autoBackup(op)};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
document.querySelectorAll('[data-file]').forEach(b=>b.onclick=()=>transferFile(b.dataset.file));
$('expression').oninput=()=>{replaceAmount=false;calcPreview()};
for(const key of ['7','8','9','date','4','5','6','＋','1','2','3','−','.','0','⌫','完成']){
    if(key==='date'){
        const label=el('label','keyDate'),input=el('input');input.id='entryDay';input.type='date';input.setAttribute('aria-label','记账日期');
        const dateText=el('span');dateText.id='keyDateText';label.append($('filterLink').querySelector('svg').cloneNode(true),dateText,input);input.onchange=updateDateLabel;label.onclick=e=>{e.preventDefault();openDateSheet()};$('keypad').append(label);continue;
    }
    const b=el('button','',key);b.onmousedown=e=>e.preventDefault();
    if(key==='完成'){b.id='save';b.onclick=save}else b.onclick=()=>keyPress(key);
    $('keypad').append(b);
}
document.querySelectorAll('.miniOp').forEach(b=>b.onclick=()=>keyPress(b.dataset.key));
let noteLimit=12;
function finishNote(){
    $('editor').classList.remove('noteMode');show('suggestPanel',false);show('finishNote',false);
    if(document.activeElement===$('note'))$('note').blur();
}
function renderNotes(){
    const options=$('noteOptions');
    const list=JSON.parse(Ledger.recentNotes($('note').value.trim(),noteLimit+1));
    options.replaceChildren();
    for(const text of list.slice(0,noteLimit)){
        const b=el('button','noteChip',text);
        bindHold(b,()=>{$('note').value=text;rememberDraft();finishNote()},()=>openActionMenu(b,'备注操作',[
            ['删除此推荐',()=>{
                if(Ledger.removeNote?.(text)){cue('erase');renderNotes();notice('已删除该条备注推荐')}
            }]
        ]));
        options.append(b);
    }
    if(list.length>noteLimit){
        const more=el('button','moreNotes','更多');more.onclick=()=>{noteLimit+=12;renderNotes()};options.append(more);
    }
    show('suggestPanel',list.length>0);
}
$('note').onfocus=()=>{noteLimit=12;$('editor').classList.add('noteMode');show('finishNote',true);renderNotes()};
$('note').oninput=()=>{noteLimit=12;renderNotes()};
$('note').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();cue('tap');finishNote()}};
$('finishNote').onclick=finishNote;
document.addEventListener('pointerdown',e=>{
    if(!$('finishNote').hidden&&!e.target.closest('.entryMeta,#suggestPanel,.rowOverlay'))finishNote();
},true);
$('close').onclick=()=>leaveEditor();
$('remove').onclick=()=>deleteEntry(edit);
$('editor').addEventListener('input',rememberDraft);
$('editor').addEventListener('click',rememberDraft);
let lastToday=localISO();
function refreshDay(){
    const today=localISO();
    if(today===lastToday||!$('editor').hidden||document.querySelector('dialog[open]'))return;
    if(!explicitDateFilter&&!selectedRange&&date.slice(0,7)===lastToday.slice(0,7))date=today;
    lastToday=today;
    Ledger.checkDue();
    if(!topPage())draw();
    else if(['budgets','heat','food','trash'].includes(topPage().type))renderRoute();
}
document.addEventListener('visibilitychange',()=>{
    if(document.hidden)rememberDraft();
    else refreshDay();
});
setInterval(()=>{if(!document.hidden)refreshDay()},60000);
$('bookLink').onclick=openLibrary;
$('restoreProgress').oncancel=e=>e.preventDefault();
bookTitle();
syncPrivacy();
draw();
resumeDraft();
