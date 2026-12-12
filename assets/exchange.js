'use strict';

const commonCurrencies={USD:'美元',CNY:'人民币',HKD:'港元',EUR:'欧元',JPY:'日元',GBP:'英镑',TWD:'新台币',KRW:'韩元',AUD:'澳元',CAD:'加元',SGD:'新加坡元',THB:'泰铢'};
let fxLoading=false,fxTimer;
function currencyName(code){
    if(commonCurrencies[code])return commonCurrencies[code];
    try{return new Intl.DisplayNames(['zh-CN'],{type:'currency'}).of(code)}catch(e){return code}
}
function fxRequest(){
    if(fxLoading||topPage()?.type!=='fx')return;
    fxLoading=true;$('fxRetry').disabled=true;$('fxState').textContent='正在检查最新汇率…';
    Ledger.updateRates();
}
function receiveRates(quote,error){
    fxLoading=false;
    const page=topPage();if(page?.type!=='fx')return;
    if(quote)page.quote=quote;
    updateFx(page);
    $('fxRetry').disabled=false;
    const stale=page.quote&&Date.now()/1000>=page.quote.next;
    $('fxState').textContent=error?(error+(page.quote?'。当前使用已保存的报价。':'')):stale?'数据源尚未发布新报价，当前使用上次报价。':'';
    clearTimeout(fxTimer);
    if(page.quote)fxTimer=setTimeout(fxRequest,Math.max(60000,Math.min(86400000,error||stale?3600000:page.quote.next*1000-Date.now())));
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)fxRequest()});
function fraction(decimal){
    const [mantissa,exponent='0']=String(decimal).toLowerCase().split('e');
    const [whole,part='']=mantissa.split('.');
    const places=part.length-Number(exponent),digits=BigInt((whole+part)||'0');
    return places>=0?[digits,10n**BigInt(places)]:[digits*10n**BigInt(-places),1n];
}
function convertedUnits(amount,from,to,places){
    const [a,b]=fraction(amount),[c,d]=fraction(from),[e,f]=fraction(to);
    const scale=10n**BigInt(places),den=b*c*f;
    return (2n*a*d*e*scale+den)/(2n*den);
}
function converted(amount,from,to,places){
    const scale=10n**BigInt(places);
    const rounded=convertedUnits(amount,from,to,places);
    return (rounded/scale).toLocaleString('zh-CN')+(places?'.'+String(rounded%scale).padStart(places,'0'):'');
}
function fxCnyCents(page){
    const quote=page.quote,amount=page.amount.trim();
    if(!quote||!amount||!/^(?:\d{1,15}(?:\.\d{0,8})?|\.\d{1,8})$/.test(amount))return 0;
    const fromRate=quote.rates[page.from],cnyRate=quote.rates.CNY;
    if(!fromRate||!cnyRate)return 0;
    const cents=convertedUnits(amount,fromRate,cnyRate,2);
    if(cents<=0n||cents>99999999999n)return 0;
    return Number(cents);
}
function fxAmount(page){
    const quote=page.quote,amount=page.amount.trim(),out=$('fxResult'),rec=$('fxRecord');
    if(!quote||!amount){out.textContent='—';if(rec)rec.disabled=true;return}
    if(!/^(?:\d{1,15}(?:\.\d{0,8})?|\.\d{1,8})$/.test(amount)){out.textContent='请输入有效金额';if(rec)rec.disabled=true;return}
    const places=new Intl.NumberFormat('zh-CN',{style:'currency',currency:page.to}).resolvedOptions().maximumFractionDigits;
    out.textContent=converted(amount,quote.rates[page.from],quote.rates[page.to],places);
    if(rec){
        const cents=fxCnyCents(page);
        rec.disabled=cents<=0;
        rec.textContent=page.to==='CNY'?'用此金额记一笔':(cents>0?'按 ¥'+money(cents)+' 记一笔':'用此金额记一笔');
    }
}
function updateFx(page){
    const rates=page.quote?.rates||commonCurrencies;
    const codes=[...new Set([...Object.keys(commonCurrencies),...Object.keys(rates).sort()])].filter(c=>Object.prototype.hasOwnProperty.call(rates,c));
    for(const [id,key,def] of [['fxFrom','from','USD'],['fxTo','to','CNY']]){
        if(!codes.includes(page[key]))page[key]=def;
        const select=$(id);select.replaceChildren();
        for(const code of codes)select.add(new Option(currencyName(code)+' · '+code,code));
        select.value=page[key];
    }
    $('fxUnit').textContent=page.to;
    $('fxRatio').textContent=page.quote?'1 '+page.from+' ≈ '+(rates[page.to]/rates[page.from]).toLocaleString('zh-CN',{maximumSignificantDigits:7})+' '+page.to:'首次使用需要联网获取报价';
    $('fxDate').textContent=page.quote?'报价时间 '+new Date(page.quote.date*1000).toLocaleString('zh-CN',{hour12:false}):'暂无报价';
    fxAmount(page);
}
function exchangePage(page,header,body){
    header.append(el('h1','','汇率计算器'));
    page.quote=JSON.parse(Ledger.cachedRates());
    const card=el('section','fxCard'),pair=el('div','fxPair');
    const selector=(title,id,key)=>{
        const label=el('label','',title),s=el('select');s.id=id;
        s.onchange=()=>{page[key]=s.value;updateFx(page)};label.append(s);return label;
    };
    const swap=action('⇄',()=>{[page.from,page.to]=[page.to,page.from];updateFx(page)},'fxSwap');
    swap.setAttribute('aria-label','交换币种');
    pair.append(selector('原币种','fxFrom','from'),swap,selector('目标币种','fxTo','to'));
    const label=el('label','fxValue','金额'),input=el('input');input.id='fxInput';input.inputMode='decimal';
    input.value=page.amount;input.maxLength=24;input.oninput=()=>{page.amount=input.value;fxAmount(page)};label.append(input);
    const result=el('div','fxValue fxTotal'),line=el('div'),out=el('output'),unit=el('span');
    out.id='fxResult';unit.id='fxUnit';line.append(out,unit);result.append(el('small','','换算结果'),line);
    const ratio=el('p','fxRatio');ratio.id='fxRatio';
    const record=action('用此金额记一笔',()=>{
        const cents=fxCnyCents(page);
        if(cents<=0)return;
        const noteText=page.from==='CNY'?'':(page.amount.trim()+' '+page.from);
        openEditorFromFx(cents,noteText);
    },'fxRecord');
    record.id='fxRecord';
    result.append(ratio,record);card.append(pair,label,result);
    const info=el('div','fxInfo'),date=el('span'),retry=action('检查更新',fxRequest);date.id='fxDate';retry.id='fxRetry';info.append(date,retry);
    const state=el('p','fxState');state.id='fxState';state.setAttribute('role','status');
    const source=el('a','fxSource','汇率来源 · ExchangeRate-API ↗');source.href='https://www.exchangerate-api.com';
    source.onclick=e=>{e.preventDefault();cue('tap');Ledger.rateSource()};
    body.append(card,info,state,source);updateFx(page);clearTimeout(fxTimer);fxRequest();
}
