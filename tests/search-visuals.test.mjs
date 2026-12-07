import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseHTML} from 'linkedom';
import {FACTORIES} from '../src/games/index.js';
import {seededRandom} from '../src/core/random.js';
import {searchChoices,searchPreview,searchMemoryNote} from '../src/search-ui.js';
import {searchTargetStatus} from '../src/play-ui.js';
import {searchOutcomeArt} from '../src/search-art.js';
import {symbol} from '../src/visuals.js';
import {FIRST_SEARCH_SHAPE_VERSION,SEARCH_SHAPES,SEARCH_SHAPE_GROUPS,SEARCH_SHAPE_VERSION} from '../src/search-shapes.js';
import {describeStimulus} from '../src/stimuli.js';
import {setLocale} from '../src/i18n.js';
import {canonicalResult,normalizeSettings} from '../server/domain.js';
import {playSession} from './helpers/play-session.mjs';

test('search artwork preserves every symbol and seeded layout, and gives no hidden-target hint',()=>{
 for(const level of ['easy','medium','hard'])for(const material of ['shapes','letters'])for(const layout of ['grid','scattered'])for(const targetCount of [1,2]){
  const session=FACTORIES.search({level,material,layout,targetCount,now:()=>0,random:seededRandom(42)});
  const snapshot=()=>JSON.stringify({current:session.current,metrics:session.metrics,outcomes:session.outcomes}),before=snapshot();
  const preview=parseHTML(searchPreview(session)).document;
  assert.deepEqual([...preview.querySelectorAll('.preview-symbol>.symbol')].map(node=>node.outerHTML),session.current.targets.map(target=>parseHTML(symbol(target)).document.querySelector('.symbol').outerHTML));
  const {document}=parseHTML(searchChoices(session));
  assert.equal(document.querySelectorAll('.search-choice').length,session.current.choices.length);
  for(const [i,choice] of session.current.choices.entries()){
   const node=document.querySelector(`.search-choice[data-index="${i}"]`);
   assert.equal(node.querySelector('.symbol').outerHTML,parseHTML(symbol(choice)).document.querySelector('.symbol').outerHTML);
   assert.equal(node.classList.length,1);assert.ok(node.classList.contains('search-choice'));assert.equal(node.hasAttribute('data-target'),false);
   if(layout==='scattered'){assert.ok(node.getAttribute('style').includes(`left:${choice.position.x}%`));assert.ok(node.getAttribute('style').includes(`--scatter-angle:${choice.angle}deg`));}
  }
  assert.equal(parseHTML(searchTargetStatus(session)+searchMemoryNote()).document.querySelectorAll('.symbol').length,0);
  assert.equal(snapshot(),before);
 }
});

test('only an already discovered target appears in the tracker and result stamps reflect actual finds',()=>{
 let now=0;const session=FACTORIES.search({level:'hard',targetCount:2,now:()=>now,random:seededRandom(42)});
 now=2000;const first=session.current.choices.findIndex(choice=>choice.targetIndex===0);session.choose(first);
 const status=parseHTML(searchTargetStatus(session)).document;
 assert.equal(status.querySelectorAll('.symbol').length,1);assert.equal(status.querySelector('[data-target-index="1"] .symbol'),null);
 const remaining=session.current.choices.findIndex(choice=>choice.targetIndex===1);session.choose(remaining);
 now+=2000;for(const [i,choice] of session.current.choices.entries())if(choice.target)session.choose(i);
 while(!session.done){now+=32000;session.tick();}
 const before=JSON.stringify(session.result),result=parseHTML(searchOutcomeArt(session)).document;
 assert.equal(result.querySelectorAll('.search-result-stamp').length,10);
 assert.equal(result.querySelectorAll('.search-result-stamp.discovered').length,2);
 assert.equal(result.querySelectorAll('.search-result-stamp.unfinished').length,8);
 assert.equal(JSON.stringify(session.result),before);
});

test('dedicated search stickers cover eight categories, with visible details and names in both languages',()=>{
 assert.equal(new Set(SEARCH_SHAPES).size,48);
 assert.deepEqual(SEARCH_SHAPE_GROUPS.map(group=>group.length),Array(8).fill(6));
 const artwork=SEARCH_SHAPES.map(shape=>parseHTML(symbol({shape})).document.querySelector('[data-search-shape]>g').innerHTML);
 assert.equal(new Set(artwork).size,48);
 for(const shape of SEARCH_SHAPES){
  const illustrations=Array.from({length:12},(_,detail)=>symbol({shape,color:'purple',detail}));
  assert.equal(new Set(illustrations).size,12,shape);
  assert.match(illustrations[10],/shape-attachment.*search-shape-mark/);
  assert.match(illustrations[0],/#9846da/);
 }
 try{
  for(const locale of ['fa','en']){
   setLocale(locale);
   const descriptions=SEARCH_SHAPES.map(shape=>describeStimulus({shape,color:'blue',detail:1}));
   assert.equal(new Set(descriptions).size,48);
   assert.equal(descriptions.every(label=>/[\u0600-\u06ff]/u.test(label)),locale==='fa');
  }
 }finally{setLocale('fa');}
});

test('every illustrated board mixes distinct drawings with close matches for each target at its level',()=>{
 const minimumShapes={easy:12,medium:10,hard:8},sameColorMatches={easy:1,medium:3,hard:11};
 for(const layout of ['grid','scattered'])for(const level of ['easy','medium','hard'])for(const targetCount of [1,2]){
  for(const seed of [0,42,7643]){
   const settings={...normalizeSettings({gameId:'search',layout,targetCount,clientSearchStimulusVersion:SEARCH_SHAPE_VERSION}),level,seed};
   assert.equal(settings.stimulusVersion,SEARCH_SHAPE_VERSION);
   const session=FACTORIES.search({...settings,random:seededRandom(seed),now:()=>0}),shapes=[];
   for(let index=0;index<session.total;index++){
    const board=index===0?session.current:session.drawBoard(index);
    assert.ok(board.choices.every(choice=>SEARCH_SHAPES.includes(choice.shape)));
    assert.equal(new Set(board.choices.map(choice=>choice.shape)).size,minimumShapes[level]);
    assert.equal(new Set(board.choices.map(c=>[c.shape,c.color,c.detail].join(':'))).size,board.choices.length);
    for(const target of board.targets){
     const close=board.choices.filter(choice=>choice.shape===target.shape&&choice.color===target.color);
     assert.equal(close.filter(choice=>choice.detail===target.detail).length,1);
     assert.equal(close.filter(choice=>!choice.target).length,sameColorMatches[level]);
    }
    shapes.push(...board.targets.map(target=>target.shape));
   }
   assert.equal(new Set(shapes).size,shapes.length);
   const run={settings,kind:'training',id:'versioned-search'};
   const result=canonicalResult(run,playSession(run));
   assert.equal(result.score,10*targetCount);
   assert.equal(result.stimulusVersion,SEARCH_SHAPE_VERSION);
  }
 }
});

test('version negotiation preserves the original sticker boards and English letters',()=>{
 const legacy=normalizeSettings({gameId:'search'}),letters=normalizeSettings({gameId:'search',material:'letters',clientSearchStimulusVersion:SEARCH_SHAPE_VERSION});
 assert.equal(legacy.stimulusVersion,9);
 assert.equal(letters.stimulusVersion,9);
 for(const settings of [legacy,letters]){
  const run={settings:{...settings,seed:42},kind:'training',id:'legacy-search'};
  assert.equal(canonicalResult(run,playSession(run)).score,10);
 }
 const originalHashes={
  easy:'981e6ebf2246e2c6dfb6035ae1fca8b0f28b7a9df5c59fa99e8045e35759411f',
  medium:'71e1bddb42abd4be1121675d74beafea9198d00cf4c1a61f3ef2bfcadebf9e89',
  hard:'ff41696b4ae34e1243e3954f0080cb3d2607c941ce4c83d102cda9ce5efb6630',
 };
 for(const [level,hash] of Object.entries(originalHashes)){
  const settings={...normalizeSettings({gameId:'search',layout:'scattered',targetCount:2,clientSearchStimulusVersion:FIRST_SEARCH_SHAPE_VERSION}),level,seed:42};
  assert.equal(settings.stimulusVersion,FIRST_SEARCH_SHAPE_VERSION);
  const session=FACTORIES.search({...settings,random:seededRandom(settings.seed),now:()=>0});
  const rounds=Array.from({length:session.total},(_,index)=>index===0?session.current:session.drawBoard(index));
  assert.equal(createHash('sha256').update(JSON.stringify(rounds)).digest('hex'),hash);
  const run={settings,kind:'training',id:'original-stickers'};
  assert.equal(canonicalResult(run,playSession(run)).score,20);
 }
});
