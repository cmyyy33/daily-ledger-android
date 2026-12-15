'use strict';

// Compare matching calendar dates, including when today is February 29.
function annualBounds(year,today){
    const end=year===today.slice(0,4)?today:year+'-12-31';
    const prev=String(Number(year)-1);
    const lastDay=new Date(Number(prev),Number(end.slice(5,7)),0).getDate();
    const priorEnd=prev+end.slice(4,8)+String(Math.min(lastDay,Number(end.slice(-2)))).padStart(2,'0');
    return {current:[year+'-01-01',end],prior:[prev+'-01-01',priorEnd]};
}

function annualSummary(rows){
    const months=Array.from({length:12},()=>({income:0,expense:0}));
    const groups={in:new Map(),out:new Map()},days=new Set();
    for(const r of rows){
        const m=months[Number(r.day.slice(5,7))-1];
        m[r.kind==='in'?'income':'expense']+=r.cents;
        days.add(r.day);
        const map=groups[r.kind];
        map.set(r.group,(map.get(r.group)||0)+r.cents);
    }
    const sum=totals(rows);
    return {...sum,months,groups,days:days.size,count:rows.length,
        rate:sum.income?(100*sum.balance/sum.income).toFixed(1)+'%':'—'};
}

function annualCategories(current,prior,kind){
    const a=current.groups[kind],b=prior.groups[kind];
    return [...new Set([...a.keys(),...b.keys()])].map(name=>{
        const value=a.get(name)||0,previous=b.get(name)||0;
        return {name,value,previous,delta:value-previous};
    }).sort((x,y)=>y.value-x.value||y.previous-x.previous||x.name.localeCompare(y.name,'zh'));
}

function annualPage(page,header,body){
    const year=page.year,bounds=annualBounds(year,localISO());
    const load=range=>annualSummary(JSON.parse(Ledger.range(...range,'')));
    const current=load(bounds.current),prior=load(bounds.prior);
    header.append(el('h1','','年度报告'));
    const select=el('select','yearSelect');
    select.setAttribute('aria-label','报告年份');
    for(const y of page.years)select.add(new Option(y+'年',y));
    select.value=year;
    select.onchange=()=>{page.year=select.value;page.index=null;page.scroll=0;renderRoute()};
    header.append(select);

    const hero=el('div','billCard yearHero');
    hero.append(el('small','reportBook',Ledger.bookTitle?.()||'日常账本'),el('small','',year+' 年结余  ·  截至 '+bounds.current[1].slice(5).replace('-','/')),
        el('strong','',money(current.balance)));
    const foot=el('div','cardFoot');
    foot.append(el('span','',current.days+' 天有记录  ·  '+current.count+' 笔'),
        el('span','','结余率 '+current.rate));
    if(current.count)hero.prepend(action('生成海报 ›',()=>{
        if(amountsHidden){notice('请先关闭金额隐藏，再生成含金额的海报');return}
        pushPage({type:'poster',year,end:bounds.current[1],data:current});
    },'yearLink'));
    hero.append(foot);body.append(hero);
    if(!current.count&&!prior.count){
        body.append(el('p','empty','这一年和去年同期都没有账目'));return;
    }
    const comparison=section(body,'同期对比');
    const hint=prior.count?'去年统计至 '+bounds.prior[1].replace(/-/g,'/'):'去年同期没有记录，暂不计算变化';
    comparison.append(el('p','yearHint',hint));
    const table=el('div','yearCompare');
    for(const label of ['',year+' 年','去年同期','变化金额'])table.append(el('small','',label));
    for(const [key,title] of [['income','收入'],['expense','支出'],['balance','结余']]){
        table.append(el('span','',title),el('b','',numberText(current[key])),
            el('span','',prior.count?numberText(prior[key]):'—'),
            el('span','',prior.count?annualDelta(current[key]-prior[key]):'—'));
    }
    comparison.append(table);

    const host=el('div','yearAnalysis');
    function showKind(kind){
        if(page.kind!==kind)page.index=null;
        page.kind=kind;
        host.replaceChildren();
        const trend=section(host),head=el('div','yearHead');
        head.append(el('h2','','每月趋势'),segment([['out','支出'],['in','收入']],kind,showKind));
        trend.append(head);
        annualTrend(trend,page,current,prior,bounds.current[1]);
        annualRanks(host,current,prior,kind,bounds);
    }
    body.append(host);showKind(page.kind||'out');
}

function annualDelta(value){
    return value===0?'持平':(value>0?'+':'−')+numberText(Math.abs(value));
}

function annualTrend(card,page,current,prior,end){
    const {kind,year}=page,field=kind==='out'?'expense':'income';
    const n=Number(end.slice(5,7));
    const peak=Math.max(1,...current.months.concat(prior.months).map(m=>m[field]));
    const legend=el('div','yearKey');
    legend.append(el('span','',year+' 年'),el('span','','去年同期'));
    const plot=el('div','yearPlot'),readout=el('div','yearReadout');
    readout.setAttribute('aria-live','polite');
    function select(index){
        page.index=index;
        for(const [i,col] of [...plot.children].entries())col.setAttribute('aria-pressed',String(i===index));
        const month=year+'-'+String(index+1).padStart(2,'0');
        const amount=current.months[index][field],prev=prior.months[index][field];
        const desc=el('div','');
        desc.append(el('strong','',index+1+' 月'+(kind==='out'?'支出 ':'收入 ')+money(amount)),
            el('small','',prior.count?'去年同期 '+money(prev)+'  ·  '+annualDelta(amount-prev):'去年同期暂无记录'));
        readout.replaceChildren(desc,action('月账单 ›',()=>pushPage({type:'month',month})));
    }
    for(let i=0;i<12;i++){
        const col=action('',()=>select(i));
        col.disabled=i>=n;
        col.setAttribute('aria-label',i+1+'月，'+money(current.months[i][field])+'元');
        const pair=el('span','yearPair');
        for(const summary of [current,prior]){
            const value=summary.months[i][field];
            const bar=el('i','');
            bar.style.height=value?Math.max(2,100*value/peak)+'%':'0';
            pair.append(bar);
        }
        col.append(pair,el('small','',i+1));plot.append(col);
    }
    card.append(legend,plot,readout);
    const latest=current.months.reduce((last,m,i)=>m[field]?i:last,n-1);
    select(page.index==null?latest:Math.min(page.index,n-1));
}

function annualRanks(host,current,prior,kind,bounds){
    const groups=annualCategories(current,prior,kind);
    const card=section(host,kind==='out'?'支出分类':'收入分类');
    if(!groups.length){card.append(el('p','yearHint','两个时段都没有记录'));return}
    const total=kind==='out'?current.expense:current.income;
    const heading=el('div','yearHead yearHint');
    heading.append(el('span','','分类及占比'),el('span','','金额 / 较去年同期'));
    card.append(heading);
    for(const g of groups){
        const present=current.groups[kind].has(g.name);
        const range=present?bounds.current:bounds.prior;
        const row=action('',()=>pushPage({type:'breakdown',period:range[0].slice(0,4),kind,
            bounds:range,search:'',group:g.name}),'yearRank');
        const label=el('div',''),track=el('div','yearTrack'),bar=el('i','');
        const share=total?100*g.value/total:0;
        bar.style.width=share+'%';track.append(bar);
        label.append(el('strong','',g.name),el('small','',share.toFixed(1)+'%'),track);
        const amount=el('div','');
        amount.append(el('b','',numberText(g.value)),el('small','',!present?'查看去年 '+numberText(g.previous):
            !prior.count?'—':!prior.groups[kind].has(g.name)?'本年新增':annualDelta(g.delta)));
        row.append(iconBadge(g.name),label,amount,el('span','','›'));card.append(row);
    }
}
