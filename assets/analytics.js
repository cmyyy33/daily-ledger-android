'use strict';
const chart={unit:'month',linked:true,anchor:null,kind:'out',group:null,sort:'amount',point:null,expanded:false};
const palette=['#8984ec','#60bc94','#ef9a3f','#f8da63','#63b8ea','#e56b9c','#86a7ab','#cfa4de'];
const numberText=cents=>amountsHidden?'••••':(cents/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
function shifted(iso,days){
    const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+days);return localISO(d);
}
function interval(unit,iso,offset=0){
    const d=new Date(iso+'T12:00:00');
    if(unit==='week'){
        const start=shifted(iso,7*offset-(d.getDay()+6)%7);
        return [start,shifted(start,6)];
    }
    d.setDate(1);
    if(unit==='year'){d.setMonth(0);d.setFullYear(d.getFullYear()+offset)}
    else d.setMonth(d.getMonth()+offset);
    const start=localISO(d);
    d.setMonth(d.getMonth()+(unit==='year'?12:1));d.setDate(0);
    return [start,localISO(d)];
}
function datesBetween(start,end){
    const days=[];
    for(let i=start;i<=end;i=shifted(i,1)){
        days.push(i);
        if(i===end)break;
    }
    return days;
}
function grouped(list,key){
    const groups=new Map();
    for(const r of list){const name=key(r);groups.set(name,(groups.get(name)||0)+r.cents)}
    return [...groups].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh'));
}
function clearGroup(){chart.expanded=false;chart.group=null;chart.point=null;drawCharts();window.scrollTo(0,0)}
function controls(start,end){
    const today=localISO(),current=interval(chart.unit,today)[0],previous=interval(chart.unit,today,-1)[0];
    const suffix={year:'年',month:'月',week:'周'}[chart.unit];
    $('chartDate').onclick=()=>openCalendar('chart');
    $('chartKind').value=chart.kind;
    $('chartKind').onchange=()=>{chart.kind=$('chartKind').value;clearGroup()};
    show('chartBack',chart.group!==null);show('categoryTitle',chart.group!==null);show('chartKind',chart.group===null);
    $('categoryTitle').textContent=chart.group||'';$('chartBack').onclick=clearGroup;
    for(const b of $('chartScale').children){
        b.classList.toggle('on',(chart.linked?'linked':chart.unit)===b.dataset.unit);
        b.onclick=()=>{
            chart.linked=b.dataset.unit==='linked';
            if(!chart.linked)chart.unit=b.dataset.unit;
            chart.point=null;drawCharts();
        };
    }
    const strip=$('periodStrip');strip.replaceChildren();
    strip.hidden=chart.linked;
    const query=chart.linked?$('search').value.trim():'';
    $('scopeCaption').textContent=start+' 至 '+end+(query?' · 备注含「'+query+'」':'');
    if(chart.linked)return;
    // Keep five recent periods in view. A calendar jump also works for older years.
    const stripEnd=start<=current&&start>=interval(chart.unit,today,-4)[0]?today:chart.anchor;
    for(let i=-4;i<=0;i++){
        const [a]=interval(chart.unit,stripEnd,i);
        const text=a===current?'本'+suffix:a===previous?'上'+suffix:chart.unit==='year'?a.slice(0,4)+'年':chart.unit==='month'?a.slice(5,7)+'月':a.slice(5).replace('-','/');
        const b=el('button',a===start?'on':'',text);
        b.onclick=()=>{chart.anchor=a;chart.point=null;drawCharts()};strip.append(b);
    }
}
function plot(host,keys,values,mean,list,kind,unit,fill=false){
    if(host.querySelector('.plotTip'))dismissTip(true);
    host.replaceChildren();host.classList.add('linePlot');
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 350 124');svg.setAttribute('aria-label','收支趋势，可点选数据查看构成');
    const max=Math.max(1,...values),x=i=>keys.length===1?175:7+336*i/(keys.length-1),y=v=>101-78*v/max;
    function shape(tag,attrs,label){
        const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
        if(label!==undefined)n.textContent=label;svg.append(n);return n;
    }
    for(const level of [0,max])shape('line',{class:'gridLine',x1:7,x2:343,y1:y(level),y2:y(level),stroke:'#b9b9b9','stroke-width':.6});
    shape('line',{class:'meanLine',x1:7,x2:343,y1:y(Math.min(max,mean)),y2:y(Math.min(max,mean)),stroke:'#ccc','stroke-dasharray':'6 4','stroke-width':.6});
    shape('text',{x:345,y:15,'text-anchor':'end'},numberText(Math.max(...values)));
    if(fill)shape('polygon',{points:x(0)+',101 '+values.map((v,i)=>x(i)+','+y(v)).join(' ')+' '+x(values.length-1)+',101',fill:'#fff0a8'});
    shape('polyline',{points:values.map((v,i)=>x(i)+','+y(v)).join(' '),stroke:'#414141','stroke-width':1,fill:'none'});
    const skip=Math.ceil((keys.length-1)/8);
    keys.forEach((k,i)=>{
        shape('circle',{class:values[i]?'plotDot hasValue':'plotDot',cx:x(i),cy:y(values[i]),r:2.7,fill:values[i]?'#f8dc66':'white',stroke:'#383838','stroke-width':.8});
        if(i===keys.length-1||(i%skip===0&&i<keys.length-2))shape('text',{x:x(i),y:117,'text-anchor':'middle'},unit==='week'?['一','二','三','四','五','六','日'][i]:k.length===4?k:k.slice(-2));
    });
    host.append(svg);
    let lastIndex=-1;
    function inspect(i,silent=false){
        if(i===lastIndex&&host.querySelector('.plotTip'))return;
        dismissTip(true);lastIndex=i;if(!silent)tick();
        if(host.id==='trend')chart.point=keys[i];
        const matches=list.filter(r=>r.day.startsWith(keys[i])).sort((a,b)=>b.cents-a.cents||b.id-a.id);
        const tip=el('div','plotTip');tip.setAttribute('role','status');
        const type=kind==='out'?'支出':'收入';
        tip.append(el('div','tipDate',keys[i]));
        if(matches.length){
            tip.append(el('b','','最大3笔交易'));
            for(const r of matches.slice(0,3)){
                const line=el('button','tipItem');line.append(el('small','',r.day.slice(2).replaceAll('-','/')),el('span','',r.note||r.category),el('strong','',numberText(r.cents)));
                line.onclick=()=>{dismissTip(true);openReceipt(r)};tip.append(line);
            }
            const label=host.dataset.meal?'当日均价':({4:'当年',7:'当月',10:'当日'}[keys[i].length])+'总'+type;
            tip.append(action(label+'　'+numberText(values[i])+'　›',()=>{
                if(host.dataset.meal){
                    pushPage({type:'day',day:keys[i],meal:host.dataset.meal});
                    return;
                }
                const linked=host.id==='trend'&&chart.linked;
                pushPage({type:'breakdown',period:keys[i],kind,group:host.id==='trend'?chart.group:null,
                    bounds:linked?detailBounds():null,search:linked?$('search').value.trim():''});
            },'tipTotal'));
        }else tip.append(el('b','',kind==='out'?'没有费用':'没有收入'));
        const marker=shape('circle',{class:'selectedDot',cx:x(i),cy:y(values[i]),r:4,fill:'#292929',stroke:'#ffe47c','stroke-width':1.6,'pointer-events':'none'});
        host.append(tip);
        activePlotTip={host,svg,marker,tip};
        positionPlotTip();
        svg.setAttribute('aria-valuenow',i+1);
        svg.setAttribute('aria-valuetext',keys[i]+' '+numberText(values[i]));
    }
    function fromPointer(e){
        if(keys.length===1){inspect(0);return}
        const matrix=svg.getScreenCTM();
        if(!matrix)return;
        const touch=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
        const fraction=(touch.x-x(0))/(x(keys.length-1)-x(0));
        let nearest=Math.round(Math.max(0,Math.min(1,fraction))*(keys.length-1));
        // Prefer a dot actually under the finger near steep or tightly spaced segments.
        // Away from a dot, the entire date column remains a touch target.
        let bestDistance=16;
        for(let i=0;i<keys.length;i++){
            const dx=x(i)-touch.x,dy=y(values[i])-touch.y;
            const distance=Math.hypot(matrix.a*dx+matrix.c*dy,matrix.b*dx+matrix.d*dy);
            if(distance<bestDistance){nearest=i;bestDistance=distance}
        }
        inspect(nearest);
    }
    svg.onpointerdown=e=>{
        if(!e.isPrimary||e.button!==0)return;
        const sameDot=!!host.querySelector('.plotTip'),before=lastIndex;
        fromPointer(e);
        if(sameDot&&before===lastIndex)tick();
        if(svg.hasPointerCapture(e.pointerId)===false&&e.isTrusted)svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove=e=>{if(svg.hasPointerCapture(e.pointerId))fromPointer(e)};
    svg.onpointerup=e=>{if(svg.hasPointerCapture(e.pointerId))fromPointer(e)};
    svg.onpointercancel=()=>dismissTip(false);
    svg.tabIndex=0;svg.setAttribute('role','slider');svg.setAttribute('aria-label','逐点查看收支');
    svg.setAttribute('aria-valuemin',1);svg.setAttribute('aria-valuemax',keys.length);
    svg.onkeydown=e=>{if(['ArrowRight','ArrowLeft','Enter'].includes(e.key)){e.preventDefault();inspect(Math.max(0,Math.min(keys.length-1,lastIndex+(e.key==='ArrowLeft'?-1:1))))}};
    if(host.id==='trend'&&chart.point){
        const savedIdx=keys.indexOf(chart.point);
        if(savedIdx>=0)requestAnimationFrame(()=>{if(svg.isConnected)inspect(savedIdx,true)});
        else chart.point=null;
    }
}
let activePlotTip=null;
function positionPlotTip(){
    if(!activePlotTip)return;
    const {host,svg,marker,tip}=activePlotTip;
    if(!tip.isConnected||!svg.getClientRects().length){dismissTip(true);return}
    const box=host.getBoundingClientRect(),graph=svg.getBoundingClientRect(),dot=marker.getBoundingClientRect();
    const anchor=(dot.left+dot.right)/2-box.left;
    const left=Math.max(2,Math.min(box.width-tip.offsetWidth-2,anchor-tip.offsetWidth/2));
    const topLimit=host.closest('#subpage')?.querySelector('.subHeader')?.getBoundingClientRect().bottom||0;
    const nav=host.closest('#home')?.querySelector('nav:not([hidden])');
    const bottomLimit=nav?.getBoundingClientRect().top||window.innerHeight;
    const spaceAbove=graph.top-topLimit,spaceBelow=bottomLimit-graph.bottom;
    const below=spaceAbove<tip.offsetHeight+8&&spaceBelow>spaceAbove;
    tip.classList.toggle('below',below);
    tip.style.left=left+'px';
    tip.style.top=((below?graph.bottom+7:graph.top-tip.offsetHeight-7)-box.top)+'px';
    tip.style.setProperty('--arrow',Math.max(5,Math.min(tip.offsetWidth-5,anchor-left))+'px');
}
window.addEventListener('resize',positionPlotTip);
window.addEventListener('scroll',positionPlotTip,{passive:true});
function dismissTip(keepPoint=false){
    if(keepPoint!==true&&activePlotTip?.host?.id==='trend')chart.point=null;
    if(!activePlotTip)return false;
    activePlotTip.marker.remove();activePlotTip.tip.remove();activePlotTip=null;return true;
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.linePlot,#rewindLink'))dismissTip()},true);
function rankRow(name,icon,cents,total,action,day,largest=total){
    const row=el(action?'button':'div','rankRow'),body=el('div','rankBody'),line=el('div','rankLine');
    const pct=total?100*cents/total:0;
    line.append(el('span','rankName',name),el('span','share',pct.toFixed(1)+'%'),el('span','rankValue',numberText(cents)));
    const bar=el('div','rankBar');bar.style.width=(largest?100*cents/largest:0)+'%';
    body.append(line,bar);if(day)body.append(el('small','muted',day));
    row.append(iconBadge(icon),body);if(action)row.onclick=action;return row;
}
function donut(groups,total,label,host=$('pie'),onSelect=null){
    host.replaceChildren();
    if(!total){host.append(el('p','muted','该时段暂无记录'));return}
    const circle=el('div','donut'),center=el('div'),legend=el('div','ringLegend');
    center.append(el('span','',label),el('b','',numberText(total)));circle.append(center);
    let stop=0;const slices=[];
    groups.forEach(([name,cents],i)=>{
        let colorIdx=i%palette.length;
        if(i===groups.length-1&&groups.length>1&&colorIdx===0)colorIdx=1;
        const part=cents/total*100,color=palette[colorIdx];
        slices.push(color+' '+stop+'% '+(stop+part)+'%');stop+=part;
        const line=onSelect?action('',()=>onSelect(name),'ringItem ringAction'):el('div','ringItem');
        const dot=el('i','dot');dot.style.background=color;
        line.append(dot,el('span','',name),el('b','',part.toFixed(1)+'%'));legend.append(line);
    });
    circle.style.background='conic-gradient('+slices.join(',')+')';host.append(circle,legend);
}
function drawCharts(){
    document.querySelector('#home nav').hidden=chart.group!==null;
    chart.anchor=chart.anchor||date;
    const [start,end]=chart.linked?detailBounds():interval(chart.unit,chart.anchor);
    controls(start,end);
    const data=JSON.parse(Ledger.range(start,end,chart.linked?$('search').value.trim():''));
    if(!data){notice('读取账目失败');return}
    const list=data.filter(r=>r.kind===chart.kind&&(chart.group===null||r.group===chart.group));
    const dayCount=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000+1;
    const span=dayCount(start,end),width=span>1096?4:span>62?7:10;
    let keys=[];
    if(width===10)keys=datesBetween(start,end);
    else{
        const cursor=new Date(start.slice(0,width===4?4:7)+(width===4?'-01-01':'-01')+'T12:00:00');
        while(cursor.getFullYear()<=9999){
            const key=localISO(cursor).slice(0,width);
            if(key>end.slice(0,width))break;
            keys.push(key);
            if(width===4)cursor.setFullYear(cursor.getFullYear()+1);else cursor.setMonth(cursor.getMonth()+1);
        }
    }
    const series=new Map(grouped(list,r=>r.day.slice(0,width))),values=keys.map(k=>series.get(k)||0);
    const total=values.reduce((a,b)=>a+b,0),today=localISO();
    const elapsed=today<start?span:dayCount(start,today<end?today:end);
    const type=chart.kind==='out'?'支出':'收入',avg=total/elapsed;
    $('sumText').textContent='总'+type+'：'+numberText(total);
    $('avgText').textContent='日均：'+money(Math.round(avg));
    plot($('trend'),keys,values,width===10?avg:total/(keys.filter(k=>k<=today.slice(0,width)).length||keys.length),
        list,chart.kind,chart.linked?'linked':chart.unit);
    show('explore',chart.kind==='out'&&(chart.group===null||chart.group==='餐饮'));
    show('heatLink',chart.group===null);
    const selected=list;
    const subtotal=selected.reduce((a,r)=>a+r.cents,0),detail=chart.group!==null;
    $('rankTitle').textContent=type+'排行榜';show('sorter',detail);
    for(const b of $('sorter').children){b.classList.toggle('on',chart.sort===b.dataset.sort);b.onclick=()=>{chart.sort=b.dataset.sort;drawCharts()}}
    const host=$('rankList');host.replaceChildren();$('tagList').replaceChildren();
    const groups=grouped(selected,r=>r.group);
    if(!selected.length)host.append(el('p','muted','这段时间暂无'+type));
    if(detail){
        selected.sort((a,b)=>chart.sort==='amount'?b.cents-a.cents||b.id-a.id:b.day.localeCompare(a.day)||b.id-a.id);
        const biggest=selected.reduce((max,r)=>Math.max(max,r.cents),1);
        for(const r of (chart.expanded?selected:selected.slice(0,3))){
            const dayText=prettyDay(r.day).split(' ')[0];
            host.append(rankRow(r.note||r.category,r.category,r.cents,subtotal,()=>openReceipt(r),r.note?r.category+' · '+dayText:dayText,biggest));
        }
        if(selected.length>3){const more=el('button','expandRank',chart.expanded?'收起排行 ⌃':'展开全部 ﹀');more.onclick=()=>{chart.expanded=!chart.expanded;drawCharts()};host.append(more)}
        const hasLegacyTags=selected.some(r=>r.tag);
        const groups=grouped(selected,r=>hasLegacyTags?(r.tag?'#'+r.tag:'未标记'):(r.note||'未填备注'));
        $('pieTitle').textContent=hasLegacyTags?'标签排行榜':'备注排行榜';donut(groups,subtotal,'总'+type);
        for(const [name,cents] of groups)$('tagList').append(rankRow(name,chart.group,cents,subtotal));
    }else{
        const openGroup=name=>{chart.group=name;chart.point=null;chart.expanded=false;drawCharts();window.scrollTo(0,0)};
        for(const [name,cents] of groups)host.append(rankRow(name,name,cents,subtotal,()=>openGroup(name)));
        $('pieTitle').textContent='分类占比';donut(groups,subtotal,'总'+type,$('pie'),openGroup);
    }
}
