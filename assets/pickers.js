'use strict';

function categoryForm(from){
    const dialog=$('categoryForm'),input=$('catName');
    $('catTitle').textContent=from?'修改分类':'添加'+(kind==='in'?'收入':'支出')+'分类';
    $('catError').textContent='';input.value=from;
    $('catCancel').onclick=()=>dialog.close();
    $('catFields').onsubmit=e=>{
        e.preventDefault();
        const name=input.value.trim();
        if(!name){$('catError').textContent='请输入分类名称';return}
        if(name===from){dialog.close();return}
        const reserved=[...baseCats[kind],'自定义'];
        if(kind==='out')reserved.push('餐饮');
        const hiddenSet=new Set(JSON.parse(Ledger.hiddenCategories(kind)));
        if(!from&&hiddenSet.has(name)&&(baseCats[kind].includes(name)||(kind==='out'&&name==='餐饮')||JSON.parse(Ledger.categories(kind)).includes(name))){
            setCategoryHidden(name,false);
            category=kind==='out'&&name==='餐饮'?firstCategory():name;
            refreshChoices();dialog.close();return;
        }
        if(reserved.includes(name)||JSON.parse(Ledger.categories(kind)).includes(name)){
            $('catError').textContent='已有同名分类，请换一个名称';cue('alert');return;
        }
        if(changeCategory(from,name))dialog.close();
        else $('catError').textContent='保存失败，请重试';
    };
    dialog.showModal();input.focus();input.select();
}
function changeCategory(from,to){
    if(!Ledger.changeCategory(kind,from,to)){cue('alert');notice('分类更新失败');return false}
    if(!from||category===from){
        const keepHistorical=!to&&editorSeed?.kind===kind&&editorSeed.category===from;
        category=to||(keepHistorical?from:firstCategory());
    }
    if(from&&to){
        if(chart.kind===kind&&chart.group===from)chart.group=to;
        for(const row of [edit,topPage()?.row]){
            if(row?.kind===kind&&row.category===from){row.category=to;row.group=to}
        }
    }
    refreshChoices();cue(to?'saved':'erase');notice(to?'分类已保存':'分类已删除，历史账目已保留');
    return true;
}

function openCalendar(source){
    const dialog=$('filterCalendar'),host=$('calContent');
    const detail=source==='detail',initial=detail?(selectedRange?.[0]||date):chart.anchor||localISO();
    let year=Number(initial.slice(0,4)),month=Number(initial.slice(5,7)),jump=false;
    let rangeMode=detail,first=null;
    const today=localISO();
    function apply(iso,unit){
        dialog.close();
        if(detail){selectedRange=null;explicitDateFilter=true;date=iso;scale=unit;draw()}
        else{chart.linked=false;chart.anchor=iso;chart.point=null;drawCharts()}
    }
    function pick(iso){
        if(!rangeMode){apply(iso,'day');return}
        if(first===null){first=iso;render();return}
        selectedRange=[first,iso].sort();explicitDateFilter=true;
        date=selectedRange[0];scale='day';dialog.close();draw();
    }
    function move(n){
        const d=new Date(year,month-1+n,1,12);
        if(d.getFullYear()<1000||d.getFullYear()>9999)return;
        year=d.getFullYear();month=d.getMonth()+1;render();
    }
    function render(){
        host.replaceChildren();
        if(detail){
            host.append(segment([['range','时间段'],['single','单日']],rangeMode?'range':'single',key=>{
                rangeMode=key==='range';first=null;render();
            }));
            if(rangeMode)host.append(el('p','calHint',first?first+' 起 · 请选择另一个日期':'依次点选开始和结束日期，可跨月选择'));
        }
        const ym=year+'-'+String(month).padStart(2,'0');
        const heading=el('div','monthHeading');
        const prev=action('‹',()=>move(-1),'calArrow'),next=action('›',()=>move(1),'calArrow');
        prev.setAttribute('aria-label','上个月');next.setAttribute('aria-label','下个月');
        const title=action(year+' 年 '+month+' 月  ⌄',()=>{jump=!jump;render()},'calMonth');
        title.setAttribute('aria-label','快速切换年份和月份');
        heading.append(prev,title,next);host.append(heading);
        if(jump){
            const strip=el('div','calYear'),input=el('input');
            input.type='number';input.min=1000;input.max=9999;input.value=year;input.setAttribute('aria-label','年份');
            input.oninput=()=>{const y=Number(input.value);if(Number.isInteger(y)&&y>=1000&&y<=9999){year=y;title.textContent=year+' 年 '+month+' 月  ⌄'}};
            input.onchange=()=>{input.value=year};
            strip.append(action('上一年',()=>move(-12)),input,action('下一年',()=>move(12)));host.append(strip);
            const months=el('div','calMonths');
            for(let m=1;m<=12;m++)months.append(action(m+'月',()=>{month=m;jump=false;render()},m===month?'chosen':''));
            host.append(months);
        }else{
            const marks=new Set((JSON.parse(Ledger.list(ym,''))||[]).map(r=>r.day));
            const grid=el('div','calGrid');
            for(const w of '一二三四五六日')grid.append(el('span','weekName',w));
            const offset=(new Date(year,month-1,1).getDay()+6)%7;
            for(let i=0;i<offset;i++)grid.append(el('span'));
            const days=new Date(year,month,0).getDate();
            for(let d=1;d<=days;d++){
                const iso=ym+'-'+String(d).padStart(2,'0');
                const b=action(d,()=>pick(iso),'calDay');
                b.dataset.day=iso;b.setAttribute('aria-label',iso+(marks.has(iso)?' 有账目':''));
                if(rangeMode){
                    b.classList.toggle('chosen',first?iso===first:!!selectedRange?.includes(iso));
                    b.classList.toggle('insideRange',!first&&!!selectedRange&&iso>selectedRange[0]&&iso<selectedRange[1]);
                }else b.classList.toggle('chosen',iso===initial&&(!detail||scale==='day'));
                if(iso===today)b.classList.add('today');
                if(marks.has(iso))b.classList.add('hasEntries');
                grid.append(b);
            }
            host.append(grid);
        }
        const foot=el('footer','calFooter');
        foot.append(action('今天',()=>{if(first)pick(today);else apply(today,'day')}));
        if(detail)foot.append(action(jump?'查看全年':'查看整月',()=>apply(ym+'-01',jump?'year':'month'),'apply'));
        if(detail&&(selectedRange||explicitDateFilter))foot.append(action('清除筛选',()=>{dialog.close();clearDateFilter()}));
        host.append(foot);
    }
    $('calTitle').textContent=detail?'日期筛选':'选择日期';
    $('calClose').onclick=()=>dialog.close();
    render();dialog.showModal();
}
