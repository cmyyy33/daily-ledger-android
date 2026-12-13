'use strict';

// Leave the first moving touch to the native scroller. Once the hold is armed,
// keep the source in the DOM so Android continues delivering touch events to it.
function bindCategory(button,name,onTap,onMenu,onDrop){
    button.dataset.category=name;button.setAttribute('aria-haspopup','menu');
    let press=null,timer,frame,ghost,consume=false;
    const host=()=>button.parentElement;
    function start(x,y){
        reset();consume=false;press={x,y,startX:x,startY:y,armed:false};
        timer=setTimeout(()=>{
            if(!press||!button.isConnected)return;
            press.armed=true;button.classList.add('held');cue('choose');
        },480);
    }
    function reset(){
        clearTimeout(timer);cancelAnimationFrame(frame);ghost?.remove();ghost=null;
        button.classList.remove('held','dragSource');
        if(press?.items)for(const b of host()?.children||[])b.style.order='';
        press=null;
    }
    function preview(){
        if(!press||!ghost)return;
        if(!button.isConnected||!button.getClientRects().length){reset();return}
        const scroller=button.closest('.categoryScroll,.templateList');
        if(scroller){
            const r=scroller.getBoundingClientRect(),y=press.y;
            if(y<r.top+32)scroller.scrollTop-=8;
            else if(y>r.bottom-32)scroller.scrollTop+=8;
        }
        const h=host(),r=h.getBoundingClientRect();
        const view=(scroller||h).getBoundingClientRect();
        const target=document.elementFromPoint(Math.max(r.left+2,Math.min(r.right-2,press.x)),Math.max(view.top+2,Math.min(view.bottom-2,press.y)))?.closest('button[data-category]');
        if(target&&target.parentElement===h&&target!==button){
            const items=press.items,from=items.indexOf(button),to=items.indexOf(target);
            if(to>=0&&from!==to){
                items.splice(from,1);items.splice(to,0,button);
                press.target=target.dataset.category;
                items.forEach((b,i)=>{b.style.order=i});
                tick();
            }
        }
        frame=requestAnimationFrame(preview);
    }
    function move(x,y,event){
        if(!press)return;
        const distance=Math.hypot(x-press.startX,y-press.startY);
        if(!press.armed){if(distance>9)reset();return}
        if(event.cancelable)event.preventDefault();
        press.x=x;press.y=y;
        if(!ghost&&distance>=7){
            const h=host(),r=button.getBoundingClientRect();
            press.items=[...h.querySelectorAll('button[data-category]')];
            press.items.forEach((b,i)=>{b.style.order=i});
            if(h.lastElementChild&&!h.lastElementChild.dataset.category)h.lastElementChild.style.order=press.items.length;
            ghost=button.cloneNode(true);ghost.removeAttribute('data-category');ghost.className='categoryGhost';
            ghost.setAttribute('aria-hidden','true');ghost.style.width=r.width+'px';
            if(h.classList.contains('templateList'))ghost.classList.add('templateGhost');
            document.body.append(ghost);button.classList.add('dragSource');frame=requestAnimationFrame(preview);
        }
        if(ghost){ghost.style.left=x+'px';ghost.style.top=y+'px';}
    }
    function finish(event){
        if(!press)return;
        if(ghost){cancelAnimationFrame(frame);preview();if(!press)return}
        const held=press.armed,items=press.items?.map(b=>b.dataset.category),target=press.target;
        if(held&&event.cancelable)event.preventDefault();
        reset();consume=held;
        if(items){if(target)onDrop(items,target);}
        else if(held)onMenu();
    }
    button.addEventListener('touchstart',e=>{
        if(e.touches.length===1)start(e.touches[0].clientX,e.touches[0].clientY);else reset();
    },{passive:true});
    button.addEventListener('touchmove',e=>{
        if(e.touches.length!==1){reset();return}move(e.touches[0].clientX,e.touches[0].clientY,e);
    },{passive:false});
    button.addEventListener('touchend',finish,{passive:false});
    button.ontouchcancel=reset;
    button.onpointerdown=e=>{
        if(e.pointerType!=='touch'&&e.button===0){button.setPointerCapture(e.pointerId);start(e.clientX,e.clientY)}
    };
    button.onpointermove=e=>{if(e.pointerType!=='touch')move(e.clientX,e.clientY,e)};
    button.onpointerup=e=>{if(e.pointerType!=='touch')finish(e)};
    button.onpointercancel=e=>{if(e.pointerType!=='touch')reset()};
    button.oncontextmenu=e=>{e.preventDefault();if(!press)onMenu()};
    button.onclick=()=>{if(!consume)onTap();consume=false};
}
