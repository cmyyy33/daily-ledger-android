'use strict';

function openInsight(type){
    const anchor=chart.point||(chart.linked?(selectedRange?.[0]||date):chart.anchor);
    const month=anchor.length===4?anchor+'-01':anchor.slice(0,7);
    pushPage({type,month,annual:type==='heat'&&!chart.linked&&chart.unit==='year'});
}

function insightHeader(page,header,body,title){
    header.append(el('h1','',title));
    const change=offset=>{
        const next=monthKey(page.month,offset*(page.annual?12:1));
        if(!/^[1-9]\d{3}-\d{2}$/.test(next))return;
        page.month=next;
        page.scroll=0;
        renderRoute();
    };
    const strip=el('div','monthNav');
    const prev=action('‹',()=>change(-1)),next=action('›',()=>change(1));
    prev.setAttribute('aria-label','上一期');
    next.setAttribute('aria-label','下一期');
    strip.append(prev,el('strong','',page.annual?page.month.slice(0,4)+'年':monthName(page.month)),next);
    body.append(strip);
}

function dayPage(page,header,body){
    header.append(el('h1','',prettyDay(page.day).split(' ')[0]));
    const rows=entriesFor(page.day).filter(r=>!page.meal||(r.kind==='out'&&r.category===page.meal));
    const card=section(body,page.meal||'当日收支');
    const summary=totals(rows),stats=el('div','reportMetrics');
    if(!page.meal)stats.append(metric('收入',summary.income));
    stats.append(metric('支出',summary.expense));
    card.append(stats);
    for(const row of rows)card.append(reportRow(row));
    if(!rows.length)card.append(el('p','empty','当日暂无记录'));
}

function heatStats(days,rows,today){
    const costs=expensesBy(rows,r=>r.day);
    const logged=new Set(rows.map(r=>r.day));
    let noSpend=0,longest=0,run=0,peak=0,peakDay='';
    for(const day of days){
        const value=costs.get(day)||0;
        if(value>peak){peak=value;peakDay=day}
        if(day>today)continue;
        if(!value)noSpend++;
        run=logged.has(day)?run+1:0;
        longest=Math.max(longest,run);
    }
    return {costs,noSpend,longest,peak,peakDay};
}

function heatPage(page,header,body){
    const today=localISO();
    insightHeader(page,header,body,'消费日历');
    header.append(segment([['month','月'],['year','年']],page.annual?'year':'month',key=>{
        page.annual=key==='year';page.scroll=0;renderRoute();
    }));
    const prefix=page.annual?page.month.slice(0,4):page.month;
    const days=datesBetween(...interval(page.annual?'year':'month',page.month+'-01'));
    const list=entriesFor(prefix);
    const stats=heatStats(days,list,today);
    const card=section(body),metrics=el('div','heatStats');
    for(const [label,value] of [['总支出','¥'+numberText(totals(list).expense)],['未记支出',stats.noSpend+' 天'],['最长连续记账',stats.longest+' 天']]){
        const cell=el('div');
        cell.append(el('small','',label),el('strong','',value));
        metrics.append(cell);
    }
    card.append(metrics);
    const grid=el('div',page.annual?'yearGrid':'');
    const months=page.annual?Array.from({length:12},(_,i)=>prefix+'-'+String(i+1).padStart(2,'0')):[page.month];
    for(const month of months){
        const block=el('div','heatMonth');
        if(page.annual)block.append(action(Number(month.slice(-2))+' 月  ›',()=>pushPage({type:'heat',month}),'monthJump'));
        const dates=el('div','heatDays');
        if(!page.annual)for(const weekday of '一二三四五六日')dates.append(el('small','',weekday));
        const firstDay=new Date(month+'-01T12:00:00').getDay();
        for(let i=0;i<(firstDay+6)%7;i++)dates.append(el('span'));
        for(const day of days.filter(d=>d.startsWith(month))){
            const value=stats.costs.get(day)||0;
            const tone=value?Math.ceil(Math.sqrt(value/stats.peak)*4):0;
            const cell=action('',()=>pushPage({type:'day',day}),'heatCell tone'+tone);
            cell.setAttribute('aria-label',day+' 支出 '+money(value));
            if(day===today)cell.classList.add('today');
            if(day>today&&!value)cell.classList.add('future');
            if(!page.annual){
                cell.append(el('span','',Number(day.slice(-2))));
                if(value)cell.append(el('small','',!amountsHidden&&value>=1000000?numberText(Math.round(value/10000))+'万':numberText(value)));
            }
            dates.append(cell);
        }
        block.append(dates);
        grid.append(block);
    }
    card.append(grid);
    const legend=el('div','heatLegend');
    legend.append('少');
    for(let i=0;i<=4;i++)legend.append(el('i','tone'+i));
    legend.append('多');
    card.append(legend);
    if(stats.peakDay)card.append(action('单日最高 · '+stats.peakDay.slice(5)+'　¥'+money(stats.peak)+'  ›',
        ()=>pushPage({type:'day',day:stats.peakDay}),'toolButton'));
    card.append(el('p','toolHint','颜色越深，支出越高。未记支出天数含空白日，统计至今天。'));
}

function mealBreakdown(days,rows,today){
    const meals=rows.filter(r=>r.kind==='out'&&r.group==='餐饮');
    const weekdays={days:0,spent:0},weekends={days:0,spent:0};
    const costs=expensesBy(meals,r=>r.day);
    for(const day of days){
        if(day>today)continue;
        const weekday=new Date(day+'T12:00:00').getDay();
        const stat=weekday===0||weekday===6?weekends:weekdays;
        stat.days++;
        stat.spent+=costs.get(day)||0;
    }
    return {meals,weekdays,weekends};
}

function mealTrend(days,entries){
    const costs=expensesBy(entries,r=>r.day),counts=new Map();
    for(const row of entries)counts.set(row.day,(counts.get(row.day)||0)+1);
    return days.map(d=>counts.has(d)?Math.round(costs.get(d)/counts.get(d)):0);
}

function foodPage(page,header,body){
    insightHeader(page,header,body,'餐饮分析');
    const days=datesBetween(...interval('month',page.month+'-01'));
    const rows=entriesFor(page.month);
    const {meals,weekdays,weekends}=mealBreakdown(days,rows,localISO());
    const main=section(body,'三餐开销'),metrics=el('div','reportMetrics');
    const average=stat=>stat.days?Math.round(stat.spent/stat.days):0;
    metrics.append(metric('餐饮支出',totals(meals).expense),metric('日均支出',average({
        days:weekdays.days+weekends.days,spent:weekdays.spent+weekends.spent
    })));
    main.append(metrics);
    const table=el('div','mealTable');
    const addLine=(values,heading=false)=>{
        const line=el('div',heading?'mealLine muted':'mealLine');
        for(const value of values)line.append(el('span','',value));
        table.append(line);
    };
    addLine(['餐别','合计','平均每笔','笔数'],true);
    const choices=[...new Set([...mealNames,...meals.map(r=>r.category)])];
    for(const name of choices){
        const list=meals.filter(r=>r.category===name),sum=totals(list).expense;
        addLine([name,money(sum),list.length?money(Math.round(sum/list.length)):'—',list.length]);
    }
    main.append(table);
    if(meals.length){
        main.append(el('h3','','单笔最高'),reportRow(sortedExpenses(meals)[0]));
        const trend=section(body,'每笔均价趋势');
        const selected=choices.includes(page.selected)?page.selected:meals[0].category;
        const series=meals.filter(r=>r.category===selected);
        const plotHost=el('div','mealPlot');
        plotHost.dataset.meal=selected;
        trend.append(segment(choices.map(name=>[name,name]),selected,name=>{
            page.selected=name;page.scroll=scrollY;dismissTip(true);renderRoute();
        }),plotHost);
        if(series.length){
            plot(plotHost,days,mealTrend(days,series),totals(series).expense/series.length,series,'out','month',true);
            trend.append(el('p','toolHint','每日按笔计算均价，空白日记为 0。点选节点查看当天记录。'));
        }else trend.append(el('p','empty','当月暂无'+selected+'记录'));
        const compare=section(body,'工作日和周末'),pair=el('div','reportMetrics');
        pair.append(metric('周一至周五日均',average(weekdays)),metric('周六、周日日均',average(weekends)));
        compare.append(pair);
    }else main.append(el('p','empty','本月还没有三餐记录'));
    const snacks=rows.filter(r=>r.kind==='out'&&['餐饮','零食','水果','蔬菜','饮品','奶茶','咖啡','外卖'].includes(r.group)&&r.note);
    if(snacks.length){
        const notes=section(body,'餐食与零食 · 备注排行');
        const sums=grouped(snacks,r=>r.note);
        const total=totals(snacks).expense;
        for(const [note,cents] of sums.slice(0,10)){
            const items=snacks.filter(r=>r.note===note);
            notes.append(rankRow(note,items[0].category,cents,total,null,items.length+' 笔',sums[0][1]));
        }
    }
}
