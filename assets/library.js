'use strict';
function openLibrary(){
    if($('restoreProgress').open)return;
    if(!$('editor').hidden){notice('请先完成当前草稿');return}
    dismissActionNotice();dismissRowMenu();
    document.querySelectorAll('dialog[open]').forEach(d=>d.close());
    if(topPage()?.type!=='library')pushPage({type:'library'});
    else renderRoute();
}
function bookTitle(){
    const title=Ledger.bookTitle?.()||'日常账本';
    $('bookName').textContent=title;
    $('bookLink').setAttribute('aria-label',title+'，切换或管理账本');
    $('writingIn').textContent=title;
}
function restoreBusy(on){
    const dlg=$('restoreProgress');
    if(on&&!dlg.open)dlg.showModal();
    if(!on&&dlg.open)dlg.close();
}
function resetBookState(){
    clearTimeout(searchTimer);dismissActionNotice();dismissRowMenu();dismissTip();
    document.querySelectorAll('dialog[open]').forEach(d=>d.close());
    pages.length=0;homeScroll=0;rows=[];tab='detail';lastDraft='';
    edit=editorSeed=null;category='';kind='out';scale='month';date=localISO();
    selectedRange=null;explicitDateFilter=searchAll=false;
    Object.assign(chart,{unit:'month',linked:true,anchor:null,kind:'out',group:null,sort:'amount',point:null,expanded:false});
    $('chartKind').value='out';$('search').value='';$('searchScope').textContent='当前时段';
    $('searchScope').classList.remove('on');$('subpage').replaceChildren();
    for(const id of ['editor','searchRow','toast'])show(id,false);
    bookTitle();renderRoute();resumeDraft();
}
function portfolioBalance(list){
    return list.reduce((n,b)=>n+b.income-b.expense,0);
}
function libraryPage(page,header,body){
    header.append(el('h1','','我的账本'));
    const list=JSON.parse(Ledger.books());
    if(!list?.length)throw Error();
    const hero=el('div','libraryHero'),total=portfolioBalance(list);
    const month=localISO().slice(0,7).split('-');
    hero.append(el('span','',month[0]+' 年 '+Number(month[1])+' 月 · 全部 '+list.length+' 本结余'),
        el('strong','',money(total)),el('small','','含已折叠账本 · 点击账本切换'));
    body.append(hero);
    function change(action,book,name=''){
        if(!Ledger.changeBook(action,book?.id||'',name)){cue('alert');notice('未能保存，请检查名称是否重复');return}
        cue('saved');
        if(action==='switch'||action==='create'){resetBookState();return}
        bookTitle();page.form=null;renderRoute();
    }
    function editName(book){
        page.form={book};renderRoute();
        const field=$('libraryName');field.focus();field.select();
    }
    const bar=el('div','libraryBar');
    bar.append(el('h2','','账本列表'),action('＋ 新建账本',()=>editName(null),'createBook'));body.append(bar);
    if(page.form){
        const book=page.form.book,form=el('form','bookForm'),input=el('input');
        input.id='libraryName';input.placeholder='例如 旅行、家庭、工作';input.maxLength=20;
        input.value=book?.name||'';input.autocomplete='off';input.required=true;
        input.setAttribute('aria-label','账本名称');
        form.append(input,action('取消',e=>{e.preventDefault();page.form=null;renderRoute()}),
            el('button','createBook',book?'保存':'创建并切换'));
        form.onsubmit=e=>{
            e.preventDefault();
            const name=input.value.trim();
            if(!name||list.some(b=>b.id!==book?.id&&b.name===name)){notice(name?'已有同名账本':'请输入账本名称');return}
            change(book?'rename':'create',book,name);
        };
        body.append(form);return;
    }
    const colors=new Map(list.map((b,i)=>[b.id,i%5]));
    function card(b){
        const box=el('div','ledgerCard'+(b.active?' currentBook':''));
        const button=action('',()=>change('switch',b),'openBook');
        const icon=el('i','cover');
        icon.style.backgroundColor=['#f6cf52','#88cbb1','#94baf8','#f5a88c','#c9aceb'][colors.get(b.id)];
        button.append(icon,el('strong','',b.name),el('span','',b.active?'当前账本':'切换 ›'));
        const details=el('div','ledgerFigures');
        for(const [label,cents] of [['收入',b.income],['支出',b.expense],['结余',b.income-b.expense]]){
            const cell=el('div');cell.append(el('small','',label),el('b','',money(cents)));details.append(cell);
        }
        const tools=el('div','bookTools');
        tools.append(el('small','','本月 '+b.count+' 笔'),action('改名',()=>editName(b),'renameBook'));
        if(!b.active)tools.append(action(b.folded?'展开':'折叠',()=>change(b.folded?'show':'fold',b),'foldBook'));
        box.append(button,details,tools);body.append(box);
    }
    list.filter(b=>!b.folded).forEach(card);
    const folded=list.filter(b=>b.folded);
    if(folded.length){
        body.append(action('已折叠 · '+folded.length+(page.expanded?'  ▴':'  ▾'),()=>{
            page.expanded=!page.expanded;page.scroll=window.scrollY;renderRoute();
        },'foldedLink'));
        if(page.expanded)folded.forEach(card);
    }
    body.append(el('p','bookHelp','各账本独立统计，桌面小部件跟随当前账本。折叠仅收起列表中的账本，周期记账和提醒照常运行。'));
}
