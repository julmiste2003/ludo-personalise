const $ = id => document.getElementById(id);
const COLORS = ['red','green','yellow','blue'];
const COLOR_NAMES = {red:'Rouge',green:'Vert',yellow:'Jaune',blue:'Bleu'};
const SAFE = new Set([0,8,13,21,26,34,39,47]);
const START = {red:0,green:13,yellow:26,blue:39};
const socket = typeof io === 'function' ? io() : null;
let profile = JSON.parse(localStorage.getItem('ludoProfile') || 'null');
let mode = null, state = null, players = [], roomCode = null, myColor = null;
let offlineTurn = 0, offlineDice = null, offlineMoves = [], aiEnabled = true;

function saveProfile(){
  const name = $('playerName').value.trim();
  if(name.length < 2){$('profileStatus').textContent='Choisis un pseudo de 2 caractères minimum.';return;}
  profile = {id: profile?.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())), name, avatar:$('avatar').value};
  localStorage.setItem('ludoProfile',JSON.stringify(profile));
  $('profileStatus').textContent='Profil enregistré !';
  if(socket) socket.emit('profile:unused');
}
if(profile){$('playerName').value=profile.name;$('avatar').value=profile.avatar||'😀';}
$('saveProfile').onclick=saveProfile;
function ensureProfile(){if(!profile) saveProfile();return !!profile;}
function showGame(){ $('menu').classList.add('hidden');$('profile').classList.add('hidden');$('gamePanel').classList.remove('hidden');}
function showMenu(){ $('gamePanel').classList.add('hidden');$('menu').classList.remove('hidden');$('profile').classList.remove('hidden');mode=null; }
$('backMenu').onclick=showMenu;

function freshState(playerList){
  const pieces={};COLORS.forEach(c=>pieces[c]=[-1,-1,-1,-1]);
  return {players:playerList,pieces,turn:0,phase:'roll',winner:null};
}
function renderBoard(){
  const board=$('board');board.innerHTML='';
  const cells=Array.from({length:121},()=>null);
  // Parcours stylisé de 52 cases autour du plateau.
  const path=[];
  for(let c=0;c<11;c++)path.push([0,c]);
  for(let r=1;r<11;r++)path.push([r,10]);
  for(let c=9;c>=0;c--)path.push([10,c]);
  for(let r=9;r>0;r--)path.push([r,0]);
  // Le parcours visuel contient 40 positions; les 52 progressions sont indiquées par les pions.
  path.forEach(([r,c],i)=>{cells[r*11+c]={kind:'path',i};});
  const homes=[{r:1,c:1,color:'red'},{r:1,c:8,color:'green'},{r:8,c:8,color:'yellow'},{r:8,c:1,color:'blue'}];
  homes.forEach(h=>{for(let r=h.r;r<h.r+2;r++)for(let c=h.c;c<h.c+2;c++)cells[r*11+c]={kind:'home',color:h.color};});
  for(let r=4;r<=6;r++)for(let c=4;c<=6;c++)cells[r*11+c]={kind:'center'};
  cells.forEach((item,index)=>{
    const el=document.createElement('div');el.className='cell';
    if(item?.kind==='home'){el.classList.add(item.color);el.textContent='🏠';}
    else if(item?.kind==='center'){el.textContent='★';el.style.background='#e2e8f0';}
    else if(item?.kind==='path'){el.textContent='·';}
    board.appendChild(el);
  });
  renderTokens();
}
function progressToCell(color,p){
  if(p<0||p>51)return null;
  const visual=(START[color]+p)%40;
  return visual;
}
function renderTokens(){
  const board=$('board');if(!board.children.length)return;
  document.querySelectorAll('.token').forEach(e=>e.remove());
  const visualPath=[];
  for(let c=0;c<11;c++)visualPath.push([0,c]);
  for(let r=1;r<11;r++)visualPath.push([r,10]);
  for(let c=9;c>=0;c--)visualPath.push([10,c]);
  for(let r=9;r>0;r--)visualPath.push([r,0]);
  const emoji={red:'🔴',green:'🟢',yellow:'🟡',blue:'🔵'};
  COLORS.forEach(color=>(state?.pieces?.[color]||[]).forEach((p,i)=>{
    if(p<0||p>51)return;
    const pos=visualPath[progressToCell(color,p)];
    if(!pos)return;
    const index=pos[0]*11+pos[1],cell=board.children[index];
    const token=document.createElement('span');token.className='token';token.textContent=emoji[color];
    token.style.position='absolute';token.style.fontSize='13px';token.style.zIndex='2';
    token.title=`${COLOR_NAMES[color]} ${i+1}`;cell.appendChild(token);
  }));
}
function globalSquare(color,p){return (START[color]+p)%52;}
function legalMoves(color,total){
  return state.pieces[color].map((p,piece)=>{
    if(p===-1)return total===6?{piece,from:-1,to:0}:null;
    if(p>=57||p+total>57)return null;
    return {piece,from:p,to:p+total};
  }).filter(Boolean);
}
function captures(move,color){
  if(move.to<0||move.to>51||SAFE.has(globalSquare(color,move.to)))return [];
  const sq=globalSquare(color,move.to),out=[];
  COLORS.filter(c=>c!==color).forEach(c=>state.pieces[c].forEach((p,i)=>{
    if(p>=0&&p<=51&&globalSquare(c,p)===sq)out.push({color:c,piece:i});
  }));
  return out;
}
function available(color,total){
  const moves=legalMoves(color,total),captureMoves=moves.filter(m=>captures(m,color).length);
  return captureMoves.length?captureMoves:moves;
}
function drawControls(){
  $('pieces').innerHTML='';
  const player=state?.players?.[state.turn],color=player?.color;
  $('gameInfo').textContent=state?.winner?`🏆 ${COLOR_NAMES[state.winner]} gagne !`:`Tour : ${player?.name||COLOR_NAMES[color]||'—'} (${COLOR_NAMES[color]||''})`;
  if(state?.phase==='move' && mode==='offline' && color){
    offlineMoves.forEach(m=>{
      const b=document.createElement('button');b.textContent=`Déplacer le pion ${m.piece+1}`;
      b.onclick=()=>offlineMove(m);$('pieces').appendChild(b);
    });
  } else if(state?.phase==='move' && mode==='online' && color===myColor){
    (state.moves||[]).forEach(m=>{
      const b=document.createElement('button');b.textContent=`Déplacer le pion ${m.piece+1}`;
      b.onclick=()=>socket.emit('game:move',{piece:m.piece},r=>{if(r?.error)$('gameInfo').textContent=r.error;});
      $('pieces').appendChild(b);
    });
  }
  $('rollBtn').disabled=state?.phase!=='roll'||(mode==='online'&&color!==myColor)||!!state?.winner;
  $('startBtn').classList.toggle('hidden',mode!=='online'||!!state);
  renderTokens();
}
function setDice(d){$('die1').textContent=d?`🎲 ${d[0]}`:'⚀';$('die2').textContent=d?`🎲 ${d[1]}`:'⚀';$('diceTotal').textContent=d?`Total : ${d[0]+d[1]}`:'Total : —';}
function offlineStart(){
  mode='offline';players=COLORS.map((c,i)=>({id:'local'+i,name:['Rouge','Vert','Jaune','Bleu'][i],color:c}));
  state=freshState(players);offlineTurn=0;showGame();$('chat').classList.add('hidden');$('startBtn').classList.add('hidden');
  setDice(null);renderBoard();drawControls();
}
$('offlineBtn').onclick=()=>{if(!ensureProfile())return;offlineStart();};
function offlineRoll(){
  const d=[1+Math.floor(Math.random()*6),1+Math.floor(Math.random()*6)];
  offlineDice=d;const total=d[0]+d[1];offlineMoves=available(players[offlineTurn].color,total);
  setDice(d);
  if(!offlineMoves.length){state.turn=(state.turn+1)%4;state.phase='roll';$('gameInfo').textContent='Aucun déplacement possible : tour suivant.';drawControls();maybeAI();return;}
  state.phase='move';drawControls();
  if(aiEnabled && offlineTurn===1){setTimeout(()=>{const m=offlineMoves[Math.floor(Math.random()*offlineMoves.length)];offlineMove(m);},700);}
}
function offlineMove(move){
  const color=players[offlineTurn].color;
  const captured=captures(move,color);
  state.pieces[color][move.piece]=move.to;
  captured.forEach(c=>state.pieces[c.color][c.piece]=-1);
  if(state.pieces[color].every(p=>p===57)){state.winner=color;state.phase='finished';}
  else {state.turn=(state.turn+1)%4;state.phase='roll';}
  offlineTurn=state.turn;offlineMoves=[];drawControls();maybeAI();
}
function maybeAI(){
  if(mode!=='offline'||state.winner)return;
  // L'ordinateur contrôle le joueur vert (2e place).
  if(offlineTurn===1&&state.phase==='roll')setTimeout(offlineRoll,650);
}
$('rollBtn').onclick=()=>{
  if(mode==='offline')offlineRoll();
  else if(mode==='online')socket.emit('game:roll',r=>{if(r?.error)$('gameInfo').textContent=r.error;});
};
$('createRoom').onclick=()=>{
  if(!ensureProfile()||!socket)return;
  socket.emit('room:create',profile,r=>{if(r?.error)$('roomStatus').textContent=r.error;else{roomCode=r.room.code;myColor='red';mode='online';showGame();$('chat').classList.remove('hidden');$('roomStatus').textContent=`Salon créé : ${roomCode}. Partage ce code !`;renderBoard();}});
};
$('joinRoom').onclick=()=>{
  if(!ensureProfile()||!socket)return;
  socket.emit('room:join',{...profile,code:$('roomCode').value.trim()},r=>{
    if(r?.error){$('roomStatus').textContent=r.error;return;}
    roomCode=r.room.code;mode='online';myColor=r.room.players.find(p=>p.id===profile.id)?.color;
    showGame();$('chat').classList.remove('hidden');renderBoard();$('roomStatus').textContent='Salon rejoint !';
  });
};
$('startBtn').onclick=()=>socket?.emit('game:start',r=>{if(r?.error)$('gameInfo').textContent=r.error;});
if(socket){
  socket.on('room:update',room=>{
    if(room.code!==roomCode)return;
    players=room.players;state=room.state;
    if(!myColor)myColor=players.find(p=>p.id===profile?.id)?.color;
    if(state?.dice)setDice(state.dice);else setDice(null);
    if(!state)$('gameInfo').textContent=`Salon ${room.code} : ${players.map(p=>p.name).join(', ')}. Le créateur peut démarrer.`;
    drawControls();
  });
  socket.on('chat:message',m=>{const el=document.createElement('p');el.textContent=`${m.name} : ${m.text}`;$('messages').appendChild(el);});
}
$('sendChat').onclick=()=>{const text=$('chatInput').value.trim();if(text&&socket){socket.emit('chat:send',{text});$('chatInput').value='';}};
$('loadBoard').onclick=async()=>{
  try{const data=await fetch('/api/leaderboard').then(r=>r.json());$('leaderboard').innerHTML='';
    data.forEach(p=>{const li=document.createElement('li');li.textContent=`${p.avatar} ${p.name} — ${p.wins} victoires, ${p.coins} pièces`;$('leaderboard').appendChild(li);});
  }catch(e){$('leaderboard').textContent='Le classement sera disponible lorsque le serveur sera en ligne.';}
};
renderBoard();
