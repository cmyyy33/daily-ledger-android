'use strict';
const pages=[];
let homeScroll=0;
function topPage(){return pages[pages.length-1]}
function prettyDay(iso,year=true){
    const day=new Date(iso+'T12:00:00');
    return (year?day.getFullYear()+'年':'')+iso.slice(5,7)+'月'+iso.slice(8)+'日 星期'+'日一二三四五六'[day.getDay()];
}
function pushPage(page){
    if(topPage())topPage().scroll=window.scrollY;else homeScroll=window.scrollY;
    dismissTip(true);pages.push(page);renderRoute();
}
function popPage(){pages.pop();renderRoute()}
function openReceipt(row){pushPage({type:'receipt',row})}
function action(text,fn,cls=''){
    const b=el('button',cls,text);b.onclick=fn;return b;
}
function renderRoute(){
    const page=topPage(),host=$('subpage');
    show('home',!page);show('subpage',!!page);
    if(!page){draw();window.scrollTo(0,homeScroll);return}
    const header=el('header','subHeader'),body=el('div','subBody');
    const back=action('←',popPage,'back');back.setAttribute('aria-label','返回');
    header.append(back);host.className=page.type;host.replaceChildren(header,body);
    try{
        if(page.type==='library')libraryPage(page,header,body);
        if(page.type==='trash')trashPage(header,body);
        if(page.type==='templates')templatesPage(header,body);
        if(page.type==='budgets')budgetsPage(page,header,body);
        if(page.type==='heat')heatPage(page,header,body);
        if(page.type==='day')dayPage(page,header,body);
        if(page.type==='food')foodPage(page,header,body);
        if(page.type==='fx')exchangePage(page,header,body);
        if(page.type==='receipt')receiptPage(page.row,header,body);
        if(page.type==='jot')jotPage(page,header,body);
        if(page.type==='poster')posterPage(page,header,body);
        if(page.type==='rewind')rewindPage(page,header,body);
        if(page.type==='forecast')forecastPage(page,header,body);
        if(page.type==='leaders'||page.type==='leadersDetail')leaderboard(page,header,body);
        if(page.type==='annual')annualPage(page,header,body);
        if(page.type==='bills')billIndex(page,header,body);
        if(page.type==='month')monthReport(page.month,header,body);
        if(page.type==='ranking')fullRanking(page.month,header,body);
        if(page.type==='breakdown')periodBreakdown(page,header,body);
    }catch(e){body.replaceChildren(el('p','empty','账目读取失败'),action('重新读取',renderRoute))}
    window.scrollTo(0,page.scroll||0);
}
function receiptPage(row,header,body){
    const name=el('div','receiptName');name.append(iconBadge(row.category),el('strong','',row.group||row.category));header.append(name);
    const fields=[['类型',row.kind==='out'?'支出':'收入'],[row.refund||row.reimbursement?'净支出':'金额',money(row.cents)],['日期',prettyDay(row.day)],['分类',row.category],['备注',row.note||'—']];
    if(row.refund||row.reimbursement){
        fields.splice(1,0,['原始支出',money(row.original)],['退款',money(row.refund)],['报销',money(row.reimbursement)]);
    }
    if(row.tag)fields.push(['标签',row.tag]);
    for(const [label,value] of fields){const line=el('div','fact');line.append(el('span','',label),el('strong','',value));body.append(line)}
    const footer=el('footer','receiptActions');
    const remove=action('删除',()=>deleteEntry(row));remove.dataset.delete='';
    if(row.kind==='out')footer.append(action('退款 / 报销',()=>adjustEntry(row)));
    footer.append(action('编辑',()=>openEditor(row)),remove);body.append(footer);
}
function adjustEntry(row){
    if(amountsHidden){notice('请先在隐私设置中显示金额');return}
    const dialog=$('adjustDialog'),refund=$('refundValue'),paid=$('paidValue');
    const original=row.original??row.cents;
    $('grossValue').textContent='¥'+money(original);
    refund.value=row.refund?(row.refund/100).toFixed(2):'';
    paid.value=row.reimbursement?(row.reimbursement/100).toFixed(2):'';
    function preview(){
        try{
            const values=adjustment(original,refund.value,paid.value);
            $('netValue').textContent='净支出  ¥'+money(values.net);
            return values;
        }catch(error){$('netValue').textContent=error.message}
    }
    refund.oninput=paid.oninput=preview;
    preview();
    $('adjustForm').onsubmit=e=>{
        e.preventDefault();
        const result=preview();
        if(!result)return;
        if(!Ledger.adjust(row.uid,result.refund,result.paid)){
            $('netValue').textContent='保存失败，请重新打开明细';return;
        }
        Object.assign(row,{original,refund:result.refund,reimbursement:result.paid,cents:result.net});
        dialog.close();renderRoute();cue('saved');notice('已更新净支出');
    };
    dialog.showModal();
}
function monthlyMap(){
    const data=JSON.parse(Ledger.monthlyTotals());if(!data)throw Error('read');
    return new Map(data.map(m=>[m.month,m]));
}
function sumMonths(months){
    let income=0,expense=0;
    for(const m of months){income+=m.income;expense+=m.expense}
    return {income,expense,balance:income-expense};
}
function segment(labels,selected,onSelect){
    const box=el('div','segment');
    for(const [key,text] of labels)box.append(action(text,()=>onSelect(key),key===selected?'on':''));
    return box;
}
function billIndex(page,header,body){
    const map=monthlyMap(),monthly=page.mode==='month';
    const years=[...new Set([page.year,localISO().slice(0,4),...[...map.keys()].map(m=>m.slice(0,4))])].sort().reverse();
    header.append(segment([['month','月账单'],['year','年账单']],page.mode,key=>{page.mode=key;page.scroll=0;renderRoute()}));
    if(monthly){
        const select=el('select','yearSelect');select.setAttribute('aria-label','账单年份');
        for(const y of years)select.add(new Option(y+'年',y));
        select.value=page.year;select.onchange=()=>{page.year=select.value;page.scroll=0;renderRoute()};header.append(select);
    }
    const selected=[...map.values()].filter(m=>!monthly||m.month.startsWith(page.year));
    const sum=sumMonths(selected),scope=monthly?'年':'总';
    const card=el('div','billCard');
    const reportYear=monthly?page.year:localISO().slice(0,4);
    card.append(action('年度报告 ›',()=>pushPage({type:'annual',year:reportYear,years}),'yearLink'));
    card.append(el('small','',scope+'结余'),el('strong','',money(sum.balance)));
    const foot=el('div','cardFoot');foot.append(el('span','',scope+'收入 '+money(sum.income)),el('span','',scope+'支出 '+money(sum.expense)));card.append(foot);body.append(card);
    const grid=el('div','billTable');
    const line=(label,sums,go)=>{
        const row=el(go?'button':'div','billLine'+(go?'':' tableHead'));
        for(const text of [label,...sums])row.append(el('span','',text));if(go){row.onclick=go;row.append(el('small','','›'))}grid.append(row);
    };
    const prefix=monthly?'月':'年';
    line(prefix+'份',[prefix+'收入',prefix+'支出',prefix+'结余']);
    const keys=monthly?Array.from({length:12},(_,i)=>page.year+'-'+String(12-i).padStart(2,'0')):years;
    for(const k of keys){
        const s=monthly?sumMonths(map.has(k)?[map.get(k)]:[]):sumMonths(selected.filter(m=>m.month.startsWith(k)));
        line(monthly?Number(k.slice(-2))+'月':k+'年',[money(s.income),money(s.expense),money(s.balance)],()=>{
            if(monthly)pushPage({type:'month',month:k});
            else pushPage({type:'bills',mode:'month',year:k});
        });
    }
    body.append(grid);
}
function monthName(month){return month.slice(0,4)+'年'+Number(month.slice(5))+'月'}
function monthKey(month,offset){return interval('month',month+'-01',offset)[0].slice(0,7)}
function entriesFor(month){
    const data=JSON.parse(Ledger.list(month,''));if(!data)throw Error('read');return data;
}
function section(body,title){
    const card=el('section','reportCard');if(title)card.append(el('h2','',title));body.append(card);return card;
}
function metric(label,cents){
    const cell=el('div','metric');cell.append(el('small','',label),el('strong','',money(cents)));return cell;
}
function reportRow(row,idx){
    const b=el('button','reportRow'),desc=el('div',''),dayText=prettyDay(row.day,false).split(' ')[0];
    desc.append(el('strong','',row.note||row.category),el('small','',row.note?row.category+' · '+dayText:dayText));
    if(idx)b.append(el('span','place',idx));b.append(iconBadge(row.category),desc,el('span','rowAmount',(row.kind==='out'?'−':'+')+numberText(row.cents)));b.onclick=()=>openReceipt(row);return b;
}
function sortedExpenses(list){return list.filter(r=>r.kind==='out').sort((a,b)=>b.cents-a.cents||b.day.localeCompare(a.day)||b.id-a.id)}
function fullRanking(month,header,body){
    header.append(el('h1','',monthName(month)+'支出排行'));
    const list=sortedExpenses(entriesFor(month));for(const r of list)body.append(reportRow(r));
    if(!list.length)body.append(el('p','empty','本月暂无支出'));
}
function periodBreakdown(page,header,body){
    const type=page.kind==='out'?'支出':'收入';
    const source=page.bounds?JSON.parse(Ledger.range(...page.bounds,page.search)):entriesFor(page.period);
    const list=source.filter(r=>r.day.startsWith(page.period)&&r.kind===page.kind&&(page.group===null||r.group===page.group));
    header.append(el('h1','',page.period+' '+type));
    const card=section(body,page.group||'分类占比'),ring=el('div','reportRing');
    donut(grouped(list,r=>page.group===null?r.group:r.category),list.reduce((sum,r)=>sum+r.cents,0),'总'+type,ring);
    card.append(ring);
    const detail=section(body,'收支明细');
    const more=action('',()=>{
        page.limit=(page.limit||50)+50;
        appendRows();
    },'expandRank');
    let offset=0;
    function appendRows(){
        more.remove();
        const end=Math.min(list.length,page.limit||50);
        while(offset<end)detail.append(reportRow(list[offset++]));
        if(offset<list.length){
            more.textContent='继续查看 · 剩余 '+(list.length-offset)+' 笔';
            detail.append(more);
        }
    }
    appendRows();
}
function bars(host,map,month,field){
    const months=Array.from({length:6},(_,i)=>monthKey(month,i-5));
    const values=months.map(m=>map.get(m)?.[field]||0),max=Math.max(1,...values);
    const chart=el('div','barChart');
    months.forEach((m,i)=>{
        const col=el('div','barColumn'),bar=el('i','barFill');bar.style.height=Math.max(1,values[i]/max*91)+'px';
        col.append(el('small','',numberText(values[i])),bar,el('span','',Number(m.slice(-2))+'月'));chart.append(col);
    });host.append(chart);
}
function monthReport(month,header,body){
    const title=monthName(month)+'账单';header.append(el('h1','',title));
    const map=monthlyMap(),list=entriesFor(month),prior=monthKey(month,-1);
    const out=sortedExpenses(list),income=list.filter(r=>r.kind==='in');
    const sum=totals(list),last=sumMonths(map.has(prior)?[map.get(prior)]:[]);
    const first=section(body,Number(month.slice(-2))+'月账单'),metrics=el('div','reportMetrics');
    metrics.append(metric('本月结余',sum.balance),metric('上月结余',last.balance));first.append(metrics);
    for(const [label,value] of [['支出',sum.expense],['收入',sum.income]]){
        const strip=el('div','balanceStrip'),bar=el('i');bar.style.width=value/Math.max(1,sum.income,sum.expense)*65+'%';
        strip.append(el('small','',label),bar,el('span','',numberText(value)));first.append(strip);
    }
    const categories=section(body,'支出类别'),ring=el('div','reportRing'),groups=grouped(out,r=>r.group).filter(g=>g[1]>0);
    donut(groups,sum.expense,'总支出',ring);categories.append(ring);
    for(const [i,g] of groups.entries()){const item=ring.querySelectorAll('.ringItem')[i];item.append(el('span','legendAmount',numberText(g[1])))}
    const rankHead=el('div','rankHead');rankHead.append(el('h3','','支出排行'),action('查看更多 ›',()=>pushPage({type:'ranking',month})));categories.append(rankHead);
    out.slice(0,3).forEach((r,i)=>categories.append(reportRow(r,i+1)));
    const trend=section(body,'支出趋势'),days=datesBetween(...interval('month',month+'-01')),byDay=new Map(grouped(out,r=>r.day));
    const values=days.map(d=>byDay.get(d)||0),peak=Math.max(...values);
    const average=sum.expense/(days.filter(d=>d<=localISO()).length||days.length);
    const stats=el('div','reportMetrics'),peakBox=metric('单日支出最高',peak);
    if(peak)peakBox.append(el('small','',days[values.indexOf(peak)].slice(5)));
    stats.append(peakBox,metric('日均支出',Math.round(average)),metric('本月支出',sum.expense));trend.append(stats);
    const graph=el('div','');trend.append(graph);plot(graph,days,values,average,out,'out','month',true);
    const comparison=section(body,'月支出对比');bars(comparison,map,month,'expense');
    comparison.append(el('h3','','较上月变化最大的类别'));
    const current=new Map(groups),previous=new Map(grouped(entriesFor(prior).filter(r=>r.kind==='out'),r=>r.group));
    const changes=[...new Set([...current.keys(),...previous.keys()])].map(name=>[name,(current.get(name)||0)-(previous.get(name)||0)])
        .filter(pair=>pair[1]!==0).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,3);
    if(!changes.length)comparison.append(el('p','muted','各类别支出与上月持平'));
    for(const [name,value] of changes){const line=el('div','delta');line.append(iconBadge(name),el('span','',name),el('b',value<0?'decrease':'increase',(value<0?'↓ 下降 ':'↑ 上升 ')+numberText(Math.abs(value))));comparison.append(line)}
    const earned=section(body,'收入');earned.append(metric('总收入',sum.income));
    for(const [name,value] of grouped(income,r=>r.group))earned.append(rankRow(name,name,value,sum.income));
    earned.append(el('h3','','月收入对比'));bars(earned,map,month,'income');
}
function openDateSheet(){
    const sheet=$('dateSheet'),container=$('wheels');
    let [year,month,day]=($('entryDay').value||localISO()).split('-').map(Number);
    const wheels={};
    container.replaceChildren();sheet.showModal();
    function build(name,min,max,value,onChange){
        let column=wheels[name];
        if(!column){column=el('div','wheel');column.tabIndex=0;column.setAttribute('role','spinbutton');column.setAttribute('aria-label',name);wheels[name]=column;container.append(column)}
        column.replaceChildren();
        const numbers=document.createDocumentFragment();
        for(let i=min;i<=max;i++){
            const option=el('button','',i+name);
            option.tabIndex=-1;option.onclick=()=>{if(Number(column.getAttribute('aria-valuenow'))===i)tick();column.scrollTop=(i-min)*40;sync()};numbers.append(option);
        }
        column.append(numbers);
        function sync(){
            const v=Math.min(max,Math.max(min,min+Math.round(column.scrollTop/40)));
            if(Number(column.getAttribute('aria-valuenow'))!==v)tick();
            column.setAttribute('aria-valuenow',v);onChange(v);
        }
        column.onscroll=sync;
        column.onkeydown=e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();column.scrollTop+=(e.key==='ArrowDown'?40:-40);sync()}};
        column.scrollTop=(value-min)*40;column.setAttribute('aria-valuenow',value);
    }
    function days(){const max=new Date(year,month,0).getDate();day=Math.min(day,max);build('日',1,max,day,v=>day=v)}
    build('年',Math.max(1000,Math.min(1900,year-50)),Math.min(9999,Math.max(2100,year+50)),year,v=>{if(year!==v){year=v;days()}});
    build('月',1,12,month,v=>{if(month!==v){month=v;days()}});days();
    $('dateCancel').onclick=()=>sheet.close();
    $('dateOK').onclick=()=>{
        const parts=['年','月','日'].map(k=>Number(wheels[k].getAttribute('aria-valuenow')));
        $('entryDay').value=parts.map((n,i)=>String(n).padStart(i?2:4,'0')).join('-');updateDateLabel();sheet.close();
    };
}
