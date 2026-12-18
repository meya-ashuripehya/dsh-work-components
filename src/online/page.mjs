export function onlinePage() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>联机牌桌／棋桌</title>
<style>
:root{
  color-scheme:dark;
  --room:#1a120c;
  --wood:#5a3a22;
  --wood-2:#3b2414;
  --felt:#0d5a38;
  --felt-2:#147a4c;
  --ink:#f6efe3;
  --muted:#d8c7ad;
  --gold:#e0c48a;
  --face:#f7f1e4;
  --red:#c1352a;
  --shadow:0 10px 28px rgba(0,0,0,.38);
  font-family:"Segoe UI",system-ui,"Microsoft YaHei",sans-serif;
}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:
  radial-gradient(1200px 600px at 50% -10%,#3a2618 0%,transparent 55%),
  linear-gradient(180deg,#24180f,#140e0a 70%);}
body{color:var(--ink)}
button,input,select{font:inherit}
button{cursor:pointer}
#join{max-width:420px;margin:12vh auto;padding:28px 26px;border-radius:20px;background:linear-gradient(180deg,#2a1c12,#1c130d);border:1px solid #6a4a2c;box-shadow:var(--shadow)}
#join h1{margin:0 0 8px;font-size:24px}
#join p{margin:0 0 16px;color:var(--muted);line-height:1.6}
#join label{display:block;margin-bottom:6px;color:var(--gold)}
#join input{width:100%;margin:0 0 14px;padding:12px 14px;border-radius:12px;border:1px solid #6a4a2c;background:#120c08;color:inherit}
#join button{width:100%;padding:12px;border:0;border-radius:12px;background:linear-gradient(180deg,#f0d7a2,#c9a56a);color:#2a1c10;font-weight:700}
#game{display:none;min-height:100vh;padding:14px 308px 168px 14px}
#chat-panel{position:fixed;z-index:6;right:14px;top:74px;bottom:188px;width:280px;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:16px;background:rgba(20,12,8,.9);border:1px solid rgba(224,196,138,.28);box-shadow:var(--shadow)}
#chat-panel[hidden]{display:none}
#chat-panel h2{margin:0;font-size:14px;color:var(--gold);font-weight:700}
#chat-log{flex:1;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:8px}
#chat-log p{margin:0;line-height:1.45;word-break:break-word}
#chat-log b{color:var(--gold)}
#chat-form{display:flex;gap:6px}
#chat-text{flex:1;min-width:0;padding:8px 10px;border-radius:10px;border:1px solid #6a4a2c;background:#160f0b;color:inherit}
#chat-form button{border:0;border-radius:10px;padding:8px 12px;background:linear-gradient(180deg,#f0d7a2,#c9a56a);color:#2a1c10;font-weight:700}
header{display:flex;justify-content:space-between;gap:12px;align-items:center;max-width:1100px;margin:0 auto}
header small{color:var(--gold);letter-spacing:.08em}
h1{margin:2px 0 0;font-size:22px}
#share,#ready,#play,#pass,.ghost{border:1px solid #8a6840;background:#2a1c12;color:var(--ink);border-radius:999px;padding:8px 14px}
#share:hover,#ready:hover,#play:hover,#pass:hover,.ghost:hover{border-color:var(--gold)}
.primary,#ready.primary,#play.primary{background:linear-gradient(180deg,#f0d7a2,#c9a56a);color:#2a1c10;border-color:transparent;font-weight:700}
button:disabled{opacity:.45;cursor:default}
#status{max-width:1100px;margin:8px auto 0;color:var(--muted)}
.stage{position:relative;max-width:1100px;margin:10px auto 0;min-height:520px}
.felt{position:absolute;left:6%;right:6%;top:28px;bottom:18px;border-radius:48%;background:radial-gradient(ellipse at 50% 42%,var(--felt-2),var(--felt) 68%);border:14px solid var(--wood);box-shadow:inset 0 0 40px rgba(0,0,0,.35),0 18px 40px rgba(0,0,0,.35)}
.felt:before{content:"";position:absolute;inset:10px;border-radius:46%;border:2px solid rgba(224,196,138,.28);pointer-events:none}
#seats{position:absolute;inset:0;pointer-events:none}
#seats.row{position:relative;inset:auto;display:flex;justify-content:center;gap:12px;flex-wrap:wrap;padding:4px 8px 0;z-index:4;width:100%}
#seats.row .seat{position:relative;left:auto!important;top:auto!important;margin:0;width:148px}
#game.board-mode .stage{min-height:0;display:flex;flex-direction:column;align-items:center;gap:10px}
#game.board-mode .felt{display:none}
#game.board-mode #center{position:static;left:auto;top:auto;transform:none}
#game.board-mode #board-wrap{max-width:min(92vw,640px);max-height:68vh}
#game.board-mode #board{max-height:68vh}
.seat{position:absolute;width:132px;margin-left:-66px;display:flex;flex-direction:column;align-items:center;gap:4px;transition:transform .2s ease}
.seat.turn{transform:translateY(-4px)}
.seat-card{width:100%;padding:8px 10px;border-radius:14px;background:rgba(20,12,8,.78);border:1px solid rgba(224,196,138,.28);text-align:center;backdrop-filter:blur(8px)}
.seat.mine .seat-card{border-color:var(--gold);box-shadow:0 0 0 2px rgba(224,196,138,.25)}
.seat.turn .seat-card{box-shadow:0 0 18px rgba(240,215,162,.45)}
.seat-name{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.badge{display:block;margin-top:2px;font-size:12px;color:var(--gold)}
.mini-fan{position:relative;height:36px;width:96px}
.mini-fan .card{position:absolute;left:0;top:0;width:22px;height:32px;font-size:9px}
#center{position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;gap:18px;min-width:280px;z-index:3}
#public{display:flex;align-items:center;justify-content:center;gap:22px}
#board-wrap{position:relative;display:none;max-width:min(78vw,620px);max-height:62vh}
#board{display:block;width:100%;height:auto;max-height:62vh;border-radius:12px;box-shadow:0 10px 24px rgba(0,0,0,.35);cursor:pointer;touch-action:manipulation}
#marks{position:absolute;inset:0;pointer-events:none}
.mark{position:absolute;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:3px solid #f6e27a;box-shadow:0 0 0 4px rgba(246,226,122,.28)}
.mark.ghost-stone{background:rgba(20,20,20,.45);border-color:#fff3c4}
.mark.ghost-stone.white{background:rgba(255,255,255,.55)}
.mark.from{border-color:#7ee0ff;box-shadow:0 0 0 4px rgba(126,224,255,.28)}
.pile{display:flex;flex-direction:column;align-items:center;gap:8px}
.pile-title{font-size:12px;color:#e7f3ea;background:rgba(8,24,16,.55);padding:2px 8px;border-radius:999px}
.stack{position:relative;width:78px;height:108px}
.stack .card{position:absolute;left:0;top:0}
.stack .card:nth-child(1){transform:translate(4px,-6px);opacity:.55}
.stack .card:nth-child(2){transform:translate(2px,-3px);opacity:.8}
.draw-hit{border:0;background:transparent;padding:0;color:inherit}
.draw-hit:hover .stack{transform:translateY(-4px);filter:brightness(1.08)}
.public-cards{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:280px}
.info{max-width:280px;text-align:center;font-size:13px;color:#d9eadf}
#hint{max-width:1100px;margin:8px auto 0;min-height:22px;color:var(--gold);text-align:center}
#recent{max-width:1100px;margin:6px auto 0;display:flex;gap:8px;flex-wrap:wrap}
#recent span{padding:4px 10px;border-radius:999px;background:rgba(20,12,8,.55);color:var(--muted);font-size:12px}
footer{position:fixed;left:0;right:0;bottom:0;padding:10px max(14px,calc((100vw - 1080px)/2)) max(12px,env(safe-area-inset-bottom));background:linear-gradient(180deg,rgba(20,12,8,.2),rgba(16,10,7,.94) 28%);backdrop-filter:blur(12px);border-top:1px solid rgba(224,196,138,.18)}
#identity{display:block;color:var(--muted);font-size:12px;margin-bottom:4px}
#hand{position:relative;height:118px}
#hand .card{position:absolute;left:0;bottom:8px;width:58px;height:84px;transform-origin:50% 120%;cursor:pointer;transition:transform .16s ease,box-shadow .16s ease,filter .16s ease}
#hand .card.near{transform:translate(var(--x),calc(var(--y) - 8px)) rotate(var(--rot)) scale(1.06)}
#hand .card.lift,#hand .card:focus-visible{transform:translate(var(--x),calc(var(--y) - 26px)) rotate(var(--rot)) scale(1.12);z-index:40!important;box-shadow:0 10px 18px rgba(0,0,0,.45)}
#hand .card.sel{transform:translate(var(--x),calc(var(--y) - 18px)) rotate(var(--rot));box-shadow:0 0 0 2px var(--gold),0 8px 16px rgba(0,0,0,.4)}
#hand .card.dim{filter:brightness(.55) saturate(.65);cursor:default}
.card{width:64px;height:90px;border-radius:8px;background:var(--face);color:#1c1915;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:800;border:1px solid rgba(0,0,0,.28);box-shadow:0 4px 10px rgba(0,0,0,.28);user-select:none;position:relative}
.card .rank{font-size:18px;line-height:1}
.card .pip{font-size:22px;line-height:1}
.card.red,.card.r-face{color:var(--red)}
.card.back{background:repeating-linear-gradient(45deg,#12382f 0 5px,#1a4d42 5px 10px);border:2px solid var(--gold);color:var(--gold)}
.card.uno{color:#fff}
.card.uno.y{color:#2a2108}
.card.wild{background:conic-gradient(#c1352a 0 25%,#2b61a1 0 50%,#d5b348 0 75%,#247a52 0);color:#fff;text-shadow:0 1px 2px #000}
#controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px}
#action{flex:1;min-width:140px;padding:9px 12px;border-radius:10px;border:1px solid #6a4a2c;background:#160f0b;color:inherit}
#choices{padding:9px 12px;border-radius:10px;border:1px solid #6a4a2c;background:#160f0b;color:inherit}
#error{max-width:1100px;margin:6px auto 0;color:#ffc2a9;min-height:20px}
.chooser{position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:80;display:flex;gap:8px;padding:10px;border-radius:14px;background:rgba(20,12,8,.92);border:1px solid var(--gold);box-shadow:var(--shadow)}
.chooser button{width:48px;height:64px;border:0;border-radius:8px;font-weight:800;color:#fff}
.fly{position:fixed;z-index:90;pointer-events:none;transition:transform .38s cubic-bezier(.2,.8,.2,1),opacity .38s ease}
@media (max-width:720px){
  .felt{left:2%;right:2%;border-width:10px}
  .seat{width:108px;margin-left:-54px}
  #game{padding-right:14px;padding-bottom:320px}
  #chat-panel{left:14px;right:14px;top:auto;width:auto;height:128px;bottom:188px}
  h1{font-size:18px}
}
@media (prefers-reduced-motion:reduce){
  #hand .card,.seat,.fly{transition:none}
}
</style>
</head>
<body>
<section id="join">
  <h1>进入联机桌面</h1>
  <p>有空位自动入座，满座后进入旁观席。请保留此浏览器，以便刷新后恢复座位。</p>
  <form id="join-form">
    <label for="name">昵称</label>
    <input id="name" maxlength="32" placeholder="输入你的昵称" required>
    <button class="primary">进入对局</button>
  </form>
</section>
<section id="game">
  <header>
    <div><small>联机桌面</small><h1 id="title">正在连接…</h1></div>
    <button id="share" type="button">复制邀请链接</button>
  </header>
  <p id="status" aria-live="polite"></p>
  <div class="stage">
    <div class="felt" aria-hidden="true"></div>
    <div id="seats"></div>
    <div id="center">
      <div id="board-wrap">
        <img id="board" alt="当前棋盘。五子棋和围棋第一次点击选中落点，再次点击同一位置落子。">
        <div id="marks"></div>
      </div>
      <div id="public"></div>
    </div>
  </div>
  <p id="hint"></p>
  <div id="recent"></div>
  <p id="error" role="alert"></p>
  <aside id="chat-panel" hidden>
    <h2>桌内对话</h2>
    <div id="chat-log" aria-live="polite"></div>
    <form id="chat-form">
      <input id="chat-text" maxlength="200" placeholder="说一句，桌上的人都能看到" autocomplete="off">
      <button type="submit">发送</button>
    </form>
  </aside>
</section>
<footer id="personal" hidden>
  <small id="identity"></small>
  <div id="hand"></div>
  <div id="controls">
    <button id="ready" class="primary" type="button">准备</button>
    <button id="play" class="primary" type="button">出牌</button>
    <button id="pass" type="button">不出</button>
    <input id="action" aria-label="出牌或走棋" placeholder="输入动作，或点击手牌／棋盘" list="legal">
    <datalist id="legal"></datalist>
    <select id="choices" aria-label="选择合法动作"><option value="">合法动作</option></select>
    <button id="confirm" class="ghost" type="button">确认操作</button>
  </div>
</footer>
<script>
const $=id=>document.getElementById(id);
const base=location.pathname.replace(/\\/$/,'');
const storageKey='dsh-table:'+base;
const reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let token='',state=null,busy=false,selected=[],from=null,place=null,imageVersion='',prevHand=[],prevTop='',prevMove=-1,hover=-1;
try{token=localStorage.getItem(storageKey)||localStorage.getItem('dsh-table-player')||'';$('name').value=localStorage.getItem('dsh-table-name')||''}catch{}
function error(e){$('error').textContent=e&&e.message||String(e||'')}
function hint(text){$('hint').textContent=text||''}
function handOf(v){return Array.isArray(v.yourHand)?v.yourHand.slice():typeof v.yourHand==='string'?[...v.yourHand]:[]}
function cardName(code){
  const s=String(code),colors={r:'红',g:'绿',b:'蓝',y:'黄'},traits={skip:'跳过',reverse:'反转',draw_2:'+2',wild:'变色',wild_draw_4:'+4'};
  if(/^[rgby]-/.test(s)){const i=s.indexOf('-'),t=s.slice(i+1);return colors[s[0]]+' '+(traits[t]||t)}
  const labels={draw:'摸牌',pass:'过',call:'跟注',raise:'加注',fold:'弃牌',check:'过牌'};
  if(labels[s])return labels[s];
  return s.replace(/S$/,'♠').replace(/H$/,'♥').replace(/D$/,'♦').replace(/C$/,'♣');
}
function parseCard(code,index){
  const s=String(code||'');
  if(/^[rgby]-/.test(s)){
    const color=s[0],trait=s.slice(2),faces={skip:'⊘',reverse:'⇄',draw_2:'+2',wild:'W',wild_draw_4:'+4'};
    return {kind:'uno',code:s,text:faces[trait]||trait,tone:color,wild:trait.indexOf('wild')===0};
  }
  if(/^[3456789TJQKA2BR]$/.test(s)){
    const pips=['♠','♥','♣','♦'],pip=s==='B'||s==='R'?'JOKER':pips[(index||0)%4];
    return {kind:'ddz',code:s,text:s==='T'?'10':s==='B'?'小王':s==='R'?'大王':s,pip:pip,red:s==='R'||pip==='♥'||pip==='♦'};
  }
  const m=/^(10|[2-9AJQK])([SHDC])$/.exec(s);
  if(m){const pip={S:'♠',H:'♥',D:'♦',C:'♣'}[m[2]];return {kind:'poker',code:s,text:m[1],pip:pip,red:m[2]==='H'||m[2]==='D'}}
  return {kind:'plain',code:s,text:cardName(s)};
}
function cardEl(code,index,mini){
  const info=typeof code==='object'&&code?code:parseCard(code,index);
  const node=document.createElement('div');
  if(!info||info.hidden){node.className='card back'+(mini?' mini':'');return node}
  node.className='card'+(mini?' mini':'');
  if(info.kind==='uno'){
    node.classList.add('uno',info.tone||'');
    if(info.wild&&!info.played)node.classList.add('wild');
    else node.style.background=info.tone==='r'?'#c1352a':info.tone==='g'?'#247a52':info.tone==='b'?'#2b61a1':info.tone==='y'?'#d5b348':'#333';
    node.textContent=info.text;
    return node;
  }
  if(info.red)node.classList.add('red');
  const rank=document.createElement('span');rank.className='rank';rank.textContent=info.text;
  node.append(rank);
  if(info.pip){const pip=document.createElement('span');pip.className='pip';pip.textContent=info.pip;node.append(pip)}
  return node;
}
function fanLayout(n,width,cardW,maxStep,maxSpread,depth){
  const out=[];if(n<=0)return out;
  const step=n>1?Math.min(maxStep,Math.max(1,(width-cardW)/(n-1))):0;
  const total=step*(n-1)+cardW;
  const spread=Math.min(maxSpread,n*5);
  const sink=Math.min(depth,depth*(total/Math.max(width,1))+2);
  for(let i=0;i<n;i++){
    const t=n>1?(i/(n-1))*2-1:0;
    out.push({x:(width-total)/2+i*step,y:t*t*sink,rot:t*spread/2});
  }
  return out;
}
function fly(from,to,face){
  if(reduce||!from||!to)return;
  const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
  const node=cardEl(face);
  node.classList.add('fly');
  node.style.left=a.left+'px';node.style.top=a.top+'px';
  node.style.transform='translate(0,0)';
  document.body.append(node);
  requestAnimationFrame(()=>{node.style.transform='translate('+(b.left-a.left)+'px,'+(b.top-a.top)+'px) rotate(8deg)';node.style.opacity='.2'});
  setTimeout(()=>node.remove(),420);
}
function publicCodes(v){
  if(v.topCard)return [v.topCard];
  if(Array.isArray(v.board)&&v.board.length)return v.board;
  const codes=[];
  for(const row of v.rows||[]){if(row.label==='T'||row.label==='BD')for(const c of row.cards||[])if(c&&c.code)codes.push(c)}
  if(!codes.length&&v.lastPlay&&v.lastPlay!=='pass')return [...String(v.lastPlay)].map((ch,i)=>parseCard(ch,i));
  return codes;
}
function renderPublic(v){
  const host=$('public');host.replaceChildren();
  if(v.deckCount!=null){
    const pile=document.createElement('button');
    pile.type='button';pile.className='draw-hit';pile.id='draw-pile';
    pile.setAttribute('aria-label','摸牌堆，剩余 '+(v.deckCount||0)+' 张');
    const title=document.createElement('div');title.className='pile-title';title.textContent='牌堆 '+(v.deckCount||0);
    const stack=document.createElement('div');stack.className='stack';
    const n=Math.max(1,Math.min(3,v.deckCount||1));
    for(let i=0;i<n;i++)stack.append(cardEl({hidden:true}));
    pile.append(title,stack);
    pile.disabled=!state.canAct||!(v.legal||[]).includes('draw');
    pile.onclick=()=>{if(!pile.disabled)playAction('draw')};
    host.append(pile);
  }
  const discard=document.createElement('div');discard.className='pile';discard.id='discard';
  const cap=document.createElement('div');cap.className='pile-title';
  cap.textContent=v.game==='uno'?'弃牌':v.game==='doudizhu'?(v.lastPlay?'上一手':'底牌'):'公共牌';
  const faces=document.createElement('div');faces.className='public-cards';
  const codes=publicCodes(v);
  if(!codes.length){const empty=cardEl({hidden:true});empty.style.opacity='.35';faces.append(empty)}
  else codes.forEach((code,i)=>{
    if(code&&typeof code==='object'){
      const pipMap={S:'♠',H:'♥',D:'♦',C:'♣'};
      faces.append(cardEl({kind:code.tone?'uno':code.pip?'ddz':'poker',text:code.text||code.code,pip:code.pip==='J'?'JOKER':(pipMap[code.pip]||code.pip),red:code.color==='red'||code.pip==='H'||code.pip==='D',tone:code.tone,wild:code.wild,played:true},i));
    }else faces.append(cardEl(code,i));
  });
  discard.append(cap,faces);
  const info=document.createElement('div');info.className='info';
  info.textContent=[v.lastPlayBy?'上次：'+v.lastPlayBy:'',v.pot!=null?'底池 '+v.pot:'',v.direction==='counterclockwise'?'逆时针':v.direction==='clockwise'?'顺时针':''].filter(Boolean).join(' · ');
  discard.append(info);
  host.append(discard);
}
function placeSeats(){
  if($('seats').classList.contains('row'))return;
  const seats=[...$('seats').children];
  const stage=document.querySelector('.stage');
  const W=stage.clientWidth,H=stage.clientHeight;
  seats.forEach((el,i)=>{
    const n=seats.length||1;
    const mine=el.classList.contains('mine');
    const deg=90+i*360/n;
    const rad=deg*Math.PI/180;
    const x=W/2+Math.cos(rad)*(W*0.34);
    const y=H/2+Math.sin(rad)*(H*0.36);
    el.style.left=Math.max(70,Math.min(W-70,x))+'px';
    el.style.top=Math.max(8,Math.min(H-90,y-20))+'px';
    const fan=el.querySelector('.mini-fan');
    if(!fan)return;
    const cards=[...fan.children];
    const pos=fanLayout(cards.length,92,22,12,42,4);
    cards.forEach((c,k)=>{c.style.transform='translate('+pos[k].x+'px,'+pos[k].y+'px) rotate('+pos[k].rot+'deg)';c.style.zIndex=String(k+1)});
  });
}
function placeHand(){
  const fan=$('hand'),cards=[...fan.querySelectorAll('.card')];
  const pos=fanLayout(cards.length,Math.max(40,fan.clientWidth-24),58,34,40,14);
  cards.forEach((c,i)=>{
    c.style.setProperty('--x',(pos[i].x+12)+'px');
    c.style.setProperty('--y',pos[i].y+'px');
    c.style.setProperty('--rot',pos[i].rot+'deg');
    c.style.transform='translate(var(--x),var(--y)) rotate(var(--rot))';
    c.style.zIndex=String(i+1);
  });
}
function boardGeom(v){
  if(v.game==='chess')return {kind:'chess',m:40,s:80,n:8,w:720,h:720};
  if(v.game==='xiangqi')return {kind:'xiangqi',m:60,s:70,w:680,h:750};
  const n=v.game==='gomoku'?15:(v.board&&v.board.size)||19;
  const m=v.game==='gomoku'?50:44;
  const s=v.game==='gomoku'?44:n<=9?64:n<=13?50:36;
  return {kind:'grid',n:n,m:m,s:s,w:m*2+s*(n-1),h:m*2+s*(n-1)};
}
function pointToXY(v,point){
  const g=boardGeom(v);
  if(g.kind==='chess'){
    const col='abcdefgh'.indexOf(point[0]),row=8-Number(point[1]);
    return {x:g.m+col*g.s+g.s/2,y:g.m+row*g.s+g.s/2,w:g.w,h:g.h};
  }
  if(g.kind==='xiangqi'){
    const parts=String(point).split(',');
    return {x:g.m+Number(parts[0])*g.s,y:g.m+Number(parts[1])*g.s,w:g.w,h:g.h};
  }
  const cols=v.game==='gomoku'?'ABCDEFGHIJKLMNO':'ABCDEFGHJKLMNOPQRSTUVWXYZ';
  const col=cols.indexOf(point[0]),row=v.game==='gomoku'?Number(point.slice(1))-1:g.n-Number(point.slice(1));
  return {x:g.m+col*g.s,y:g.m+row*g.s,w:g.w,h:g.h};
}
function paintMarks(){
  const marks=$('marks');marks.replaceChildren();
  if(!state||state.type!=='board')return;
  const v=state.view,img=$('board');
  const add=(point,cls)=>{
    if(!point||!img.naturalWidth)return;
    const p=pointToXY(v,point);
    const el=document.createElement('div');
    el.className='mark '+cls;
    el.style.left=(p.x/p.w*100)+'%';
    el.style.top=(p.y/p.h*100)+'%';
    marks.append(el);
  };
  if(from)add(from,'from');
  if(place){
    const white=v.turnSide==='white'||(v.board&&v.board.turnSide==='white');
    add(place,'ghost-stone'+(white?' white':''));
  }
}
function occupied(v,point){
  if(v.game==='gomoku'){
    const col=point.charCodeAt(0)-65,row=Number(point.slice(1))-1;
    const cells=v.board&&v.board.board||[];
    return !!cells[row*15+col];
  }
  if(v.game==='go'){
    const n=(v.board&&v.board.size)||19;
    const cols='ABCDEFGHJKLMNOPQRSTUVWXYZ';
    const x=cols.indexOf(point[0]),y=n-Number(point.slice(1));
    const map=v.board&&v.board.signMap||[];
    return !!(map[y]&&map[y][x]);
  }
  return false;
}
async function api(op,body){
  const res=await fetch(base+'/'+op,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-table-request':'1',...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'连接失败');
  return data;
}
async function join(){
  busy=true;
  try{
    const data=await api('join',{name:$('name').value||'玩家'});
    token=data.token;
    try{localStorage.setItem(storageKey,token);localStorage.setItem('dsh-table-player',token);localStorage.setItem('dsh-table-name',$('name').value)}catch{}
    $('join').hidden=true;$('game').style.display='block';$('personal').hidden=false;$('chat-panel').hidden=false;
    draw(data);$('error').textContent='';
  }catch(e){error(e)}finally{busy=false}
}
$('join-form').onsubmit=e=>{e.preventDefault();join()};
function legalPlays(card,legal){
  const s=String(card);
  if(/^[rgby]-wild/.test(s)){const trait=s.slice(2);return (legal||[]).filter(a=>a.slice(2)===trait)}
  return (legal||[]).filter(a=>a===s);
}
function ddzAction(){
  const hand=handOf(state.view);
  const ranks=selected.map(i=>hand[i]).sort((a,b)=>'3456789TJQKA2BR'.indexOf(a)-'3456789TJQKA2BR'.indexOf(b));
  return ranks.join('');
}
function closeChooser(){const old=document.querySelector('.chooser');if(old)old.remove()}
function chooseColor(plays){
  closeChooser();
  const box=document.createElement('div');box.className='chooser';box.setAttribute('role','dialog');
  const names={r:'红',g:'绿',b:'蓝',y:'黄'};
  plays.forEach(action=>{
    const b=document.createElement('button');
    const color=action[0];
    b.style.background=color==='r'?'#c1352a':color==='g'?'#247a52':color==='b'?'#2b61a1':'#d5b348';
    if(color==='y')b.style.color='#2a2108';
    b.textContent=names[color]||color;
    b.onclick=()=>{closeChooser();playAction(action)};
    box.append(b);
  });
  const x=document.createElement('button');x.className='ghost';x.textContent='取消';x.onclick=closeChooser;box.append(x);
  document.body.append(box);
}
function draw(next){
  const changed=!state||state.view.id!==next.view.id||state.view.moveCount!==next.view.moveCount;
  const oldHand=prevHand.slice(),oldTop=prevTop,oldMove=prevMove;
  state=next;
  const v=state.view,hand=handOf(v);
  if(changed){selected=[];from=null;place=null;$('action').value='';closeChooser()}
  $('title').textContent=v.label||'联机桌面';
  $('status').textContent=v.over?'本局已结束':!state.started?'等待玩家入座并准备':'轮到 '+(v.turnName||'玩家')+' · 已行动 '+v.moveCount+' 步';
  $('identity').textContent=state.role==='spectator'?'旁观席 · '+state.spectatorCount+' 人':'我的操作区 · 手牌仅自己可见';
  $('seats').replaceChildren();
  $('seats').classList.toggle('row',state.type==='board');
  $('game').classList.toggle('board-mode',state.type==='board');
  const mineIndex=state.seats.findIndex(s=>s.mine);
  const ordered=state.seats.slice(mineIndex<0?0:mineIndex).concat(state.seats.slice(0,mineIndex<0?0:mineIndex));
  ordered.forEach(seat=>{
    const el=document.createElement('div');
    el.className='seat'+(seat.mine?' mine':'')+(v.turnName&&seat.name===v.turnName?' turn':'');
    const card=document.createElement('div');card.className='seat-card';
    const name=document.createElement('div');name.className='seat-name';name.textContent=seat.number+'号 · '+seat.name;
    const badge=document.createElement('span');badge.className='badge';
    badge.textContent=(seat.cards!=null?seat.cards+' 张 · ':'')+(seat.landlord?'地主 · ':'')+(seat.mine?'你 · ':'')+(seat.kind==='ai'?'AI':!seat.occupied?'等待加入':seat.ready?'已准备':'未准备');
    card.append(name,badge);
    if(!seat.mine&&seat.cards){
      const fan=document.createElement('div');fan.className='mini-fan';
      for(let i=0;i<Math.min(seat.cards,8);i++)fan.append(cardEl({hidden:true},i,true));
      el.append(fan);
    }
    el.append(card);$('seats').append(el);
  });
  $('ready').hidden=state.role!=='player'||state.started||state.ready;
  $('play').hidden=v.game!=='doudizhu';
  $('pass').hidden=!(v.legal||[]).includes('pass');
  $('play').disabled=!state.canAct||busy||(v.game==='doudizhu'&&!selected.length);
  $('pass').disabled=!state.canAct||busy;
  $('action').disabled=!state.canAct;$('choices').disabled=!state.canAct;$('confirm').disabled=!state.canAct||busy;
  const fan=$('hand');fan.replaceChildren();
  hand.forEach((card,i)=>{
    const node=cardEl(card,i);
    node.tabIndex=state.canAct?0:-1;
    node.setAttribute('role','button');
    node.setAttribute('aria-label','第 '+(i+1)+' 张：'+cardName(card));
    if(selected.includes(i))node.classList.add('sel');
    const plays=legalPlays(card,v.legal);
    const ddzPlayable=v.game==='doudizhu'&&(v.legal||[]).some(a=>a!=='pass'&&a.includes(card));
    if(state.canAct&&v.game==='uno'&&!plays.length)node.classList.add('dim');
    if(state.canAct&&v.game==='doudizhu'&&!ddzPlayable)node.classList.add('dim');
    node.onmouseenter=()=>{hover=i;paintHover()};
    node.onmouseleave=()=>{hover=-1;paintHover()};
    node.onclick=()=>onHandClick(i,card);
    node.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();onHandClick(i,card)}};
    fan.append(node);
  });
  placeHand();paintHover();
  $('legal').replaceChildren();$('choices').replaceChildren(new Option('选择合法动作',''));
  for(const action of (v.legal||[]).slice(0,300)){$('legal').append(new Option(cardName(action),action));$('choices').append(new Option(cardName(action),action))}
  if(state.type==='board'){
    $('board-wrap').style.display='block';$('public').replaceChildren();
    const version=v.id+':'+v.moveCount;
    if(version!==imageVersion){
      imageVersion=version;
      fetch(base+'/image',{headers:{authorization:'Bearer '+token}}).then(r=>{if(!r.ok)throw Error('棋盘加载失败');return r.blob()}).then(b=>{
        const old=$('board').src;$('board').src=URL.createObjectURL(b);if(old.startsWith('blob:'))URL.revokeObjectURL(old);
        $('board').onload=()=>paintMarks();
      }).catch(error);
    }else paintMarks();
    if(place)hint('已选中 '+place+'，再次点击同一位置落子');
    else if(from)hint('已选择 '+from+'，请点击目标位置');
    else if(state.canAct)hint(v.game==='gomoku'||v.game==='go'?'第一次点击选中交叉点，再次点击同一位置落子':'先点选棋子，再点目标位置');
    else hint(state.role==='spectator'?'旁观中':'等待对手');
  }else{
    $('board-wrap').style.display='none';
    renderPublic(v);
    if(state.canAct){
      if(v.game==='uno')hint(selected.length?'再次点击已选中的牌即可打出':'点击手牌选中，再点一次出牌；也可点牌堆摸牌');
      else if(v.game==='doudizhu')hint(selected.length?'已选 '+selected.length+' 张，点「出牌」打出':'点击手牌进行选择');
      else hint('选择合法动作后确认，或点击对应按钮');
    }else hint(state.role==='spectator'?'旁观中':'等待对手');
  }
  $('recent').replaceChildren();
  for(const event of (v.recent||[]).slice(-8)){const p=document.createElement('span');p.textContent=event.name+'：'+cardName(event.action);$('recent').append(p)}
  renderChat(state.chat||[]);
  placeSeats();
  if(oldMove>=0&&v.moveCount>oldMove){
    const discard=$('discard')||$('board');
    if(hand.length>oldHand.length&&$('draw-pile'))fly($('draw-pile'),$('hand'),{hidden:true});
    else if((v.topCard&&v.topCard!==oldTop)||v.lastPlay)fly($('hand'),discard,v.topCard||parseCard((v.lastPlay||'')[0]||'',0));
  }
  prevHand=hand;prevTop=v.topCard||v.lastPlay||'';prevMove=v.moveCount;
}
function paintHover(){
  [...$('hand').querySelectorAll('.card')].forEach((c,i)=>{
    c.classList.toggle('lift',i===hover);
    c.classList.toggle('near',hover>=0&&Math.abs(i-hover)===1);
  });
}
function onHandClick(i,card){
  if(!state||!state.canAct)return;
  const v=state.view;
  if(v.game==='doudizhu'){
    selected=selected.includes(i)?selected.filter(x=>x!==i):selected.concat(i);
    $('action').value=ddzAction();
    draw(state);return;
  }
  if(v.game==='uno'){
    if(selected[0]===i){
      const plays=legalPlays(card,v.legal);
      if(!plays.length){error(Error('这张牌现在不能出'));return}
      if(plays.length>1)chooseColor(plays);
      else playAction(plays[0]);
      return;
    }
    selected=[i];$('action').value=card;draw(state);return;
  }
  selected=[i];$('action').value=card;draw(state);
}
async function act(op,body){
  if(busy)return;
  busy=true;$('play').disabled=true;$('confirm').disabled=true;
  try{draw(await api(op,body));$('error').textContent=''}catch(e){error(e)}
  finally{busy=false;if(state){$('play').disabled=!state.canAct;$('confirm').disabled=!state.canAct}}
}
async function playAction(action){
  if(!state||!action)return;
  const fromCard=$('hand').querySelector('.sel')||$('hand');
  if(action!=='draw'&&action!=='pass')fly(fromCard,$('discard')||$('public'),action);
  await act('play',{action:action,gameId:state.view.id,moveCount:state.view.moveCount});
}
function renderChat(lines){
  const log=$('chat-log');
  if(!log)return;
  const stick=log.scrollHeight-log.scrollTop-log.clientHeight<28;
  log.replaceChildren();
  for(const line of lines){
    const row=document.createElement('p');
    const who=document.createElement('b');
    who.textContent=line.role==='spectator'?line.name+'（旁观）':line.name;
    row.append(who,document.createTextNode('：'+line.text));
    log.append(row);
  }
  if(stick)log.scrollTop=log.scrollHeight;
}
$('chat-form').onsubmit=async(ev)=>{
  ev.preventDefault();
  const text=$('chat-text').value;
  if(!text.trim()||!token)return;
  try{draw(await api('chat',{text}));$('chat-text').value='';$('error').textContent=''}catch(e){error(e)}
};
$('ready').onclick=()=>act('ready',{});
$('play').onclick=()=>{if(state&&state.view.game==='doudizhu'){const action=ddzAction();if(action)playAction(action)}};
$('pass').onclick=()=>playAction('pass');
$('confirm').onclick=()=>{if(state)playAction($('action').value)};
$('choices').onchange=()=>{$('action').value=$('choices').value};
$('share').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+base);$('share').textContent='已复制'}catch{$('error').textContent='邀请链接：'+location.origin+base}};
$('board').onclick=e=>{
  if(!state||!state.canAct)return;
  const v=state.view,img=$('board'),r=img.getBoundingClientRect();
  const x=(e.clientX-r.left)*img.naturalWidth/r.width,y=(e.clientY-r.top)*img.naturalHeight/r.height;
  let point;
  if(v.game==='chess'){const col=Math.floor((x-40)/80),row=Math.floor((y-40)/80);if(col<0||col>7||row<0||row>7)return;point='abcdefgh'[col]+(8-row)}
  else if(v.game==='xiangqi'){const col=Math.round((x-60)/70),row=Math.round((y-60)/70);if(col<0||col>8||row<0||row>9)return;point=col+','+row}
  else{const n=v.game==='gomoku'?15:v.board.size||19,m=v.game==='gomoku'?50:44,s=v.game==='gomoku'?44:n<=9?64:n<=13?50:36,col=Math.round((x-m)/s),row=Math.round((y-m)/s);if(col<0||col>=n||row<0||row>=n)return;point=(v.game==='gomoku'?'ABCDEFGHIJKLMNO':'ABCDEFGHJKLMNOPQRSTUVWXYZ')[col]+(v.game==='gomoku'?row+1:n-row)}
  if(v.game==='chess'||v.game==='xiangqi'){
    if(!from){from=point;$('action').value='';hint('已选择 '+point+'，请点击目标位置');paintMarks();return}
    if(from===point){from=null;hint('先点选棋子，再点目标位置');paintMarks();return}
    const action=from+(v.game==='xiangqi'?'-':'')+point;
    from=null;$('action').value=action;playAction(action);return;
  }
  if(occupied(v,point)){hint('这里已有棋子');return}
  if(place===point){place=null;$('action').value=point;playAction(point);return}
  place=point;$('action').value=point;hint('已选中 '+point+'，再次点击同一位置落子');paintMarks();
};
window.addEventListener('resize',()=>{placeSeats();placeHand();paintMarks()});
setInterval(async()=>{if(!token||busy||$('join').hidden!==true)return;try{draw(await api('state'));$('error').textContent=''}catch(e){error(e)}},1500);
if(token)join();
</script>
</body>
</html>`
}
