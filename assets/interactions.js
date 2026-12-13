'use strict';

function cue(name){window.Ledger?.sound?.(name)}
let lastTick=-Infinity;
function tick(){
    const now=performance.now();
    if(now-lastTick>=45){lastTick=now;cue('tick')}
}

// Capture clicks before a category selection or a navigation replaces its DOM.
document.addEventListener('click',e=>{
    const b=e.target.closest('button,input,select,.keyDate,.wheel');
    if(!b||b.id==='save'||b.closest('.wheel')||b.matches('[data-delete],#remove'))return;
    if(b.closest('#keypad')&&!b.closest('.keyDate')){
        cue(b.textContent==='⌫'?'erase':(/^\d$|^\.$/.test(b.textContent)?'type':'choose'));
    }else if(b.closest('#choices,#meals,#kinds,#chartScale,#periodStrip,#scales,#sorter,.segment,.miniOp,.periodStep'))cue('choose');
    else if(b.closest('.back,#close,#chartBack,#dateCancel'))cue('back');
    else if(b.closest('nav,.quickLinks,.record,.reportRow,.billLine,.rankRow,.ringAction,.keyDate,.calendar'))cue('navigate');
    else cue('tap');
},true);
document.addEventListener('input',e=>{
    if(e.target.matches('input:not([type=date]):not([type=month])'))cue(e.inputType?.startsWith('delete')?'erase':'type');
});
document.addEventListener('change',e=>{if(e.target.matches('select,input[type=date],input[type=month]'))cue('choose')},true);
// One tactile tick as a finger starts scrolling a list; inertia has no extra ticks.
let scrollTouch=null;
document.addEventListener('touchstart',e=>{
    scrollTouch=e.touches.length===1&&!e.target.closest('.wheel,.linePlot,input,textarea')
        ?e.touches[0].clientY:null;
},{passive:true});
document.addEventListener('touchmove',e=>{
    if(scrollTouch!==null&&Math.abs(e.touches[0].clientY-scrollTouch)>12){scrollTouch=null;tick()}
},{passive:true});
document.addEventListener('touchend',()=>{scrollTouch=null},{passive:true});

// Preserve editing gestures inside real text fields and the custom record menu.
const editableText='input:not([type=date]):not([type=month]),textarea,[contenteditable=true]';
document.addEventListener('pointerdown',e=>document.body.classList.toggle('touchMode',e.pointerType==='touch'),true);
document.addEventListener('keydown',e=>{if(e.key==='Tab')document.body.classList.remove('touchMode')},true);
document.addEventListener('selectstart',e=>{if(!e.target.closest(editableText))e.preventDefault()});
document.addEventListener('contextmenu',e=>{if(!e.target.closest(editableText))e.preventDefault()});

let rowMenu=null;
function dismissRowMenu(){
    if(!rowMenu)return false;
    rowMenu.anchor.classList.remove('held');
    rowMenu.anchor.setAttribute('aria-expanded','false');
    rowMenu.layer.remove();
    rowMenu=null;
    return true;
}
function openActionMenu(anchor,label,choices){
    if(rowMenu?.anchor===anchor)return;
    dismissRowMenu();
    const layer=el('div','rowOverlay'),panel=el('div','rowMenu');
    panel.setAttribute('role','menu');
    panel.setAttribute('aria-label',label);
    for(const [name,fn] of choices){
        const option=action(name,()=>{dismissRowMenu();fn()});
        option.setAttribute('role','menuitem');
        if(name.startsWith('删除'))option.dataset.delete='';
        panel.append(option);
    }
    // A WebView can retarget the long press's release click to the newly opened
    // overlay. Only a fresh press may choose an action or dismiss the menu.
    let freshPress=false;
    layer.onpointerdown=()=>{freshPress=true};
    layer.addEventListener('click',e=>{
        if(!freshPress && e.detail!==0){e.preventDefault();e.stopImmediatePropagation()}
        freshPress=false;
    },true);
    layer.onclick=e=>{if(e.target===layer){dismissRowMenu();cue('back')}};
    layer.append(panel);document.body.append(layer);rowMenu={layer,anchor};
    anchor.classList.add('held');anchor.setAttribute('aria-expanded','true');
    const bounds=anchor.getBoundingClientRect(),bottom=innerHeight-panel.offsetHeight-4;
    panel.style.left=Math.max(4,Math.min(bounds.left,innerWidth-panel.offsetWidth-4))+'px';
    panel.style.top=Math.max(4,bounds.bottom<=bottom?bounds.bottom:Math.min(bottom,bounds.top-panel.offsetHeight))+'px';
    cue('choose');
}
function bindRecord(button,row){
    bindHold(button,()=>openReceipt(row),()=>openActionMenu(button,'账目操作',[
        ['删除',()=>deleteEntry(row)],['修改',()=>{homeScroll=scrollY;openEditor(row)}],['查看明细',()=>openReceipt(row)],
        ['再记一笔',()=>{homeScroll=scrollY;openEditor(row,true)}],
        ['存为模板',()=>templateDialog(row,false)]
    ]));
}
function bindHold(button,onTap,onHold){
    let timer,origin,held=false;
    function cancelHold(){clearTimeout(timer);origin=null}
    button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false');
    button.onpointerdown=e=>{
        if(!e.isPrimary||e.button!==0)return;
        cancelHold();held=false;origin=[e.clientX,e.clientY];
        timer=setTimeout(()=>{if(button.isConnected){held=true;onHold()}},480);
    };
    button.onpointermove=e=>{
        if(origin&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>9)cancelHold();
    };
    button.onpointerleave=button.onpointercancel=button.onpointerup=cancelHold;
    button.oncontextmenu=e=>{e.preventDefault();cancelHold();held=true;onHold()};
    button.onclick=()=>{if(held){held=false;return}onTap()};
}
window.addEventListener('resize',dismissRowMenu);
document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&dismissRowMenu()){e.preventDefault();cue('back')}
});

let actionTimer;
function dismissActionNotice(){clearTimeout(actionTimer);$('undoBar').hidden=true}
function actionNotice(text,label,onAction){
    dismissActionNotice();$('undoText').textContent=text;
    $('undoButton').textContent=label;
    $('undoButton').onclick=()=>{dismissActionNotice();onAction()};
    $('undoBar').hidden=false;
    actionTimer=setTimeout(dismissActionNotice,5000);
}
function deleteEntry(row){
    if(!row||!Ledger.remove(row.uid)){cue('alert');notice('删除失败，请重试');return}
    if(topPage()?.type==='receipt'&&topPage().row.id===row.id)pages.pop();
    if(!$('editor').hidden){edit=null;Ledger.storeDraft('');lastDraft='';show('editor',false)}
    if(!$('home').hidden&&!topPage())draw();
    else renderRoute();
    cue('erase');
    actionNotice('已删除'+row.category+' ¥'+money(row.cents),'撤销',()=>{
        if(!Ledger.restoreDeleted(row.uid)){notice('恢复失败');return}
        if($('editor').hidden)renderRoute();
        notice('已恢复');cue('saved');
    });
}
