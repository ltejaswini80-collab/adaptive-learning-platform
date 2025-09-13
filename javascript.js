/*
  Frontend logic for AdaptiveStudy prototype.
  - Uses localStorage to persist profiles, decks, plans, notes
  - Chart.js for charts
  - Simple heuristics to simulate question generation and recommendations
*/

// -------------------- Utilities --------------------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// Local storage keys
const LS_PROFILES = 'as_profiles_v1';
const LS_STATE = 'as_state_v1';

function uid(prefix = ''){return prefix + Math.random().toString(36).slice(2,9)}

// load/save
function loadState(){
  const raw = localStorage.getItem(LS_STATE);
  return raw ? JSON.parse(raw) : {profiles:{}, currentProfile:null};
}

function saveState(state){localStorage.setItem(LS_STATE, JSON.stringify(state));}

let state = loadState();

// -------------------- App Init & Routing --------------------
const content = $('#content');
const sidebarItems = $$('.sidebar li');

function setActiveView(view){
  sidebarItems.forEach(li=>li.classList.toggle('active', li.dataset.view===view));
  renderView(view);
}

// initial profile management
function ensureProfile(){
  if(!state.currentProfile){
    const id = uid('u_');
    state.profiles[id] = {id, name:'Learner', uploads:[], stats:{sessions:0, mastery:0}, deck:[], notes:[], plans:[]};
    state.currentProfile = id;
    saveState(state);
  }
}

ensureProfile();

function populateProfileSelect(){
  const sel = $('#profileSelect');
  sel.innerHTML = '';
  for(const id in state.profiles){
    const opt = document.createElement('option'); opt.value=id; opt.textContent=state.profiles[id].name;
    if(id===state.currentProfile) opt.selected = true;
    sel.appendChild(opt);
  }
}

populateProfileSelect();

$('#newProfileBtn').addEventListener('click',()=>{
  const name = prompt('Profile name') || 'Learner';
  const id = uid('u_');
  state.profiles[id] = {id,name,uploads:[],stats:{sessions:0,mastery:0},deck:[],notes:[],plans:[]};
  state.currentProfile = id;
  saveState(state); populateProfileSelect(); renderView('dashboard');
});

$('#profileSelect').addEventListener('change', e=>{
  state.currentProfile = e.target.value; saveState(state); renderView('dashboard');
});

$('#themeToggle').addEventListener('click', ()=>document.documentElement.classList.toggle('dark'));

// sidebar clicks
sidebarItems.forEach(li=>li.addEventListener('click', ()=>setActiveView(li.dataset.view)));

// Render view function
function renderView(view){
  content.innerHTML = '';
  const tpl = $(`#${view}Tpl`);
  if(!tpl) return content.textContent = 'Not found';
  const clone = tpl.content.cloneNode(true);
  content.appendChild(clone);
  bindView(view);
}

// initial view
setActiveView('dashboard');

// -------------------- View Bindings --------------------
function bindView(view){
  const profile = state.profiles[state.currentProfile];
  if(view==='dashboard'){
    $('#userNameTpl').textContent = profile.name;
    const recent = $('#recentUploads'); recent.innerHTML='';
    profile.uploads.slice(-5).reverse().forEach(u=>{const li=document.createElement('li'); li.textContent=u.name; recent.appendChild(li)});
    $('#startSessionBtn').addEventListener('click', startAdaptiveSession);
    updateQuickStats();
  }

  if(view==='upload'){
    const fileInput = $('#fileInput');
    const uploadArea = $('#uploadArea');
    fileInput.addEventListener('change', async (e)=>handleFileUpload(e.target.files[0]));
    uploadArea.addEventListener('dragover', e=>e.preventDefault());
    uploadArea.addEventListener('drop', e=>{e.preventDefault(); handleFileUpload(e.dataTransfer.files[0])});
  }

  if(view==='assess'){
    $('#createAutoQuiz').addEventListener('click', createAutoQuiz);
    $('#submitQuiz').addEventListener('click', submitQuiz);
  }

  if(view==='flashcards'){
    $('#addCardBtn').addEventListener('click', addCard);
    $('#showAnswer').addEventListener('click', showAnswer);
    $('#markEasy').addEventListener('click', ()=>gradeCard('easy'));
    $('#markHard').addEventListener('click', ()=>gradeCard('hard'));
    renderDeck();
  }

  if(view==='planner'){
    $('#addPlan').addEventListener('click', addPlan);
    renderPlans();
  }

  if(view==='notes'){
    $('#saveNote').addEventListener('click', saveNote);
    renderNotes();
  }

  if(view==='analytics'){
    renderAnalytics();
    $('#exportCSV').addEventListener('click', exportCSV);
  }

  if(view==='recommendations'){
    $('#refreshReco').addEventListener('click', refreshRecommendations);
    refreshRecommendations();
  }
}

// -------------------- File handling & question generation (simulation) --------------------
async function handleFileUpload(file){
  if(!file) return;
  const profile = state.profiles[state.currentProfile];
  profile.uploads.push({id:uid('f_'), name:file.name, size:file.size, time:Date.now()});
  saveState(state); populateProfileSelect();

  // simple text extraction for txt/md files
  const preview = $('#uploadedPreview');
  const previewContent = $('#previewContent');
  previewContent.textContent = 'Parsing...'; preview.classList.remove('hidden');

  if(file.type==='text/plain' || file.name.endsWith('.md')){
    const text = await file.text();
    previewContent.textContent = text.slice(0,2000);
    $('#generateQs').addEventListener('click', ()=>generateQuestionsFromText(text));
  } else {
    // For PDFs or others we show a stub preview (no PDF parsing in this frontend-only prototype)
    previewContent.textContent = `Preview unavailable for ${file.name}. Using filename and size to generate a stub.`;
    $('#generateQs').addEventListener('click', ()=>generateQuestionsFromText(`Stub content from ${file.name}`));
  }
}

function generateQuestionsFromText(text){
  const qList = $('#questionsList'); qList.innerHTML='';
  document.getElementById('extractedQs').classList.remove('hidden');
  // naive heuristic: split by sentences and create cloze questions
  const sentences = text.split(/(?<=[.!?])\s+/).filter(s=>s.length>20);
  const take = sentences.slice(0,6);
  take.forEach((s,i)=>{
    const words = s.split(' ').filter(w=>w.length>3);
    const blank = Math.floor(words.length/2);
    const answer = words[blank];
    const prompt = s.replace(answer, '____');
    const li = document.createElement('li'); li.textContent = prompt + '  (answer: ' + answer + ')';
    qList.appendChild(li);
  });
}

// -------------------- Assessments --------------------
let currentQuiz = null;

function createAutoQuiz(){
  const n = Number($('#numQs').value) || 5;
  // generate n simple multiple choice from recent uploads and deck
  const profile = state.profiles[state.currentProfile];
  const pool = (profile.uploads.map(u=>u.name)).concat(profile.deck.map(c=>c.front));
  const questions = [];
  for(let i=0;i<n;i++){
    const correct = pool[i % pool.length] || ('Topic ' + (i+1));
    const options = shuffle([correct, 'Distractor A', 'Distractor B', 'Distractor C']);
    questions.push({id:uid('q_'), prompt:`What is most related to: ${truncate(correct,40)}`, options, answer:correct});
  }
  currentQuiz = questions; renderQuiz();
}

function renderQuiz(){
  if(!currentQuiz) return;
  const area = $('#quizArea'); area.classList.remove('hidden');
  const form = $('#quizForm'); form.innerHTML='';
  currentQuiz.forEach((q,idx)=>{
    const div = document.createElement('div'); div.className='card';
    const h = document.createElement('h4'); h.textContent = `Q${idx+1}: ${q.prompt}`; div.appendChild(h);
    q.options.forEach(opt=>{
      const id = uid('opt_');
      const label = document.createElement('label');
      label.innerHTML = `<input type='radio' name='q${idx}' value='${opt}'/> ${opt}`;
      div.appendChild(label);
    });
    form.appendChild(div);
  });
}

function submitQuiz(e){
  e?.preventDefault?.();
  if(!currentQuiz) return alert('No quiz');
  const answers = [];
  currentQuiz.forEach((q,idx)=>{
    const sel = $(`#quizForm input[name='q${idx}']:checked`);
    answers.push(sel ? sel.value : null);
  });
  // score
  let score=0;
  answers.forEach((a,i)=>{ if(a===currentQuiz[i].answer) score++ });
  const percent = Math.round(score / currentQuiz.length * 100);
  const profile = state.profiles[state.currentProfile];
  profile.stats.sessions += 1; profile.stats.mastery = Math.round((profile.stats.mastery + percent)/2);
  saveState(state); updateQuickStats(); alert(`You scored ${score}/${currentQuiz.length} (${percent}%)`);
  currentQuiz = null; $('#quizArea').classList.add('hidden');
}

// -------------------- Flashcards & Spaced Repetition --------------------
function addCard(){
  const front = $('#cardFront').value.trim(); const back = $('#cardBack').value.trim();
  if(!front||!back) return alert('Add both sides');
  const profile = state.profiles[state.currentProfile];
  const card = {id:uid('c_'), front, back, interval:1, ease:2.5, due:Date.now()};
  profile.deck.push(card); saveState(state); renderDeck();
}

function renderDeck(){
  const profile = state.profiles[state.currentProfile];
  const list = $('#deckList'); list.innerHTML='';
  profile.deck.forEach(c=>{const li=document.createElement('li'); li.textContent = `${c.front} → ${truncate(c.back,30)}`; list.appendChild(li)});
  const dueCount = profile.deck.filter(c=>c.due<=Date.now()).length;
  $('#statDue').textContent = dueCount;
  if(dueCount>0){
    $('#cardStudy').classList.remove('hidden'); showNextCard();
  }
}

let studyQueue = [];
let currentCard = null;

function showNextCard(){
  const profile = state.profiles[state.currentProfile];
  studyQueue = profile.deck.filter(c=>c.due<=Date.now());
  if(studyQueue.length===0){ $('#currentCard').textContent='No cards due'; return; }
  currentCard = studyQueue[0]; $('#currentCard').textContent = currentCard.front;
}

function showAnswer(){
  if(!currentCard) return;
  alert('Answer: ' + currentCard.back);
}

function gradeCard(rating){
  if(!currentCard) return;
  // simple SM-2-like update
  if(rating==='easy'){ currentCard.interval = Math.round(currentCard.interval * 2.5); currentCard.ease = Math.min(3.5, currentCard.ease + 0.15); }
  else { currentCard.interval = Math.max(1, Math.round(currentCard.interval * 1.2)); currentCard.ease = Math.max(1.3, currentCard.ease - 0.2); }
  currentCard.due = Date.now() + currentCard.interval * 24*60*60*1000;
  saveState(state); renderDeck();
}

// -------------------- Planner --------------------
function addPlan(){
  const date = $('#planDate').value; const len = Number($('#planLength').value) || 60;
  if(!date) return alert('Pick a date');
  const profile = state.profiles[state.currentProfile];
  profile.plans.push({id:uid('p_'), date, len, created:Date.now()}); saveState(state); renderPlans();
}

function renderPlans(){
  const profile = state.profiles[state.currentProfile]; const list = $('#planList'); list.innerHTML='';
  profile.plans.forEach(p=>{ const li=document.createElement('li'); li.textContent = `${p.date} — ${p.len} min`; list.appendChild(li)});
}

// -------------------- Notes --------------------
function saveNote(){
  const content = $('#noteContent').value.trim(); if(!content) return alert('Write a note');
  const profile = state.profiles[state.currentProfile]; profile.notes.push({id:uid('n_'), text:content, time:Date.now()}); saveState(state); renderNotes();
}
function renderNotes(){
  const profile = state.profiles[state.currentProfile]; const list = $('#notesList'); list.innerHTML='';
  profile.notes.slice().reverse().forEach(n=>{ const li=document.createElement('li'); li.textContent = new Date(n.time).toLocaleString() + ' — ' + truncate(n.text,120); list.appendChild(li)});
}

// -------------------- Analytics --------------------
function renderAnalytics(){
  const profile = state.profiles[state.currentProfile];
  const masteryCtx = $('#masteryChart').getContext('2d');
  const activityCtx = $('#activityChart').getContext('2d');
  // sample data: last 7 days mastery & sessions
  const labels = Array.from({length:7},(_,i)=>{
    const d = new Date(); d.setDate(d.getDate()- (6-i)); return `${d.getMonth()+1}/${d.getDate()}`;
  });
  const masteryData = labels.map((l,i)=> Math.max(10, Math.round(profile.stats.mastery * (0.5 + Math.random()))) );
  const activityData = labels.map(()=> Math.round(Math.random()*3));
  new Chart(masteryCtx, {type:'line', data:{labels, datasets:[{label:'Mastery', data:masteryData, fill:false}]}});
  new Chart(activityCtx, {type:'bar', data:{labels, datasets:[{label:'Sessions', data:activityData}]}});
}

function exportCSV(){
  const profile = state.profiles[state.currentProfile];
  const rows = [['type','detail','time']];
  profile.uploads.forEach(u=>rows.push(['upload',u.name,new Date(u.time).toISOString()]));
  profile.notes.forEach(n=>rows.push(['note',n.text,new Date(n.time).toISOString()]));
  const csv = rows.map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob([csv],{type:'text/csv'}); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href=url; a.download='progress.csv'; a.click(); URL.revokeObjectURL(url);
}

// -------------------- Recommendations (simple heuristic simulated AI) --------------------
function refreshRecommendations(){
  const profile = state.profiles[state.currentProfile];
  const recContainer = $('#recoList'); recContainer.innerHTML='';
  const master = profile.stats.mastery;
  const recs = [];
  if(master < 40) recs.push('Focus on core concepts: review uploaded materials and create 10 flashcards from key paragraphs.');
  else if(master < 70) recs.push('Mix practice with retrieval: do 2 short quizzes and 20 minutes of spaced flashcards.');
  else recs.push('You are doing well — attempt a timed assessment and push new topics.');
  if(profile.deck.length>0) recs.push(`You have ${profile.deck.length} flashcards. Study ${Math.min(10, profile.deck.length)} due cards.`);
  if(profile.plans.length===0) recs.push('Create a weekly planner to keep consistent sessions.');
  recs.forEach(r=>{const div=document.createElement('div'); div.className='card'; div.textContent = r; recContainer.appendChild(div)});
}

// -------------------- Adaptive Session (simulation) --------------------
function startAdaptiveSession(){
  const profile = state.profiles[state.currentProfile];
  profile.stats.sessions = (profile.stats.sessions || 0) + 1; saveState(state); updateQuickStats();
  // pick mix: a short quiz + some cards
  alert('Adaptive session started: 5-min quiz + spaced cards. This is a frontend simulation.');
}

// -------------------- Pomodoro --------------------
let pomTimer = null; let pomSeconds=25*60;
$('#startPom').addEventListener('click', ()=>{
  if(pomTimer) return; pomTimer = setInterval(()=>{pomSeconds--; renderPom(); if(pomSeconds<=0){clearInterval(pomTimer); pomTimer=null; alert('Pomodoro finished!');}}, 1000);
});
$('#resetPom').addEventListener('click', ()=>{ clearInterval(pomTimer); pomTimer=null; pomSeconds=25*60; renderPom(); });
function renderPom(){ const m=Math.floor(pomSeconds/60).toString().padStart(2,'0'); const s=(pomSeconds%60).toString().padStart(2,'0'); $('#timer').textContent=`${m}:${s}` }
renderPom();

// -------------------- Helpers --------------------
function updateQuickStats(){ const p = state.profiles[state.currentProfile]; $('#statSessions').textContent = p.stats.sessions || 0; $('#statMastery').textContent = (p.stats.mastery || 0) + '%'; $('#statDue').textContent = p.deck.filter(c=>c.due<=Date.now()).length; }
function truncate(s,n){return s.length>n? s.slice(0,n-1)+'…':s}
function shuffle(a){ return a.slice().sort(()=>Math.random()-0.5) }

// update stats on load
updateQuickStats();

// Keyboard navigation for sidebar
document.addEventListener('keydown', e=>{ if(e.key==='1') setActiveView('dashboard'); if(e.key==='2') setActiveView('upload'); });

// end of app.js
     