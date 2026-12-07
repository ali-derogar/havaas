import {t as uiText} from '../i18n.js';
import { Session } from '../core/session.js';
import { pick, shuffle } from '../core/random.js';
import { LEVELS, LEGACY_ITEM_COUNTS, PRESENTATION_VERSION, PROTOCOL } from '../config.js';
import { FIRST_SEARCH_SHAPE_VERSION, ORIGINAL_SEARCH_SHAPE_GROUPS, SEARCH_SHAPE_GROUPS, SEARCH_SHAPE_VERSION, SEARCH_STICKER_COLORS } from '../search-shapes.js';

export const searchVariant = ({ material, layout, targetCount } = {}) => [material === 'letters' ? 'letters' : '', layout === 'scattered' ? 'scattered' : '', targetCount === 2 ? 'dual' : ''].filter(Boolean).join('-') || 'standard';
const sameStimulus = (a, b) => a.shape === b.shape && a.color === b.color && a.detail === b.detail;
const originalStickers = ORIGINAL_SEARCH_SHAPE_GROUPS.flat();
const stickerRules = {
  easy: {differentShapes:12,sameColor:1,targetDetails:[1,2],details:[0,1,2,3]},
  medium: {differentShapes:10,sameColor:3,targetDetails:[1,2,3,4,5],details:[0,1,2,3,4,5,6,7,8,9,10,11]},
  hard: {differentShapes:8,sameColor:11,targetDetails:[4,5,6,7,8,9,10,11],details:[0,1,2,3,4,5,6,7,8,9,10,11]},
};
const unrelatedCount = 12;

function illustratedSearch(level, random, targetCount, targetColor, targetShapes) {
  const {differentShapes,sameColor,targetDetails,details} = stickerRules[level];
  const drawnShapes = targetShapes.length===targetCount ? targetShapes : stickerDeck(random,SEARCH_SHAPE_GROUPS).slice(0,targetCount);
  const firstColor = SEARCH_STICKER_COLORS.includes(targetColor) ? targetColor : pick(SEARCH_STICKER_COLORS,random);
  const targets = drawnShapes.map((shape,index)=>({
    shape,
    color: index===0 ? firstColor : pick(SEARCH_STICKER_COLORS.filter(color=>color!==firstColor),random),
    detail: pick(targetDetails,random),
  }));
  const otherShapes = stickerDeck(random,SEARCH_SHAPE_GROUPS)
    .filter(shape=>!drawnShapes.includes(shape)).slice(0,differentShapes-targets.length);
  const unrelated = otherShapes.flatMap((shape,index)=>{
    const count=Math.ceil((unrelatedCount-index)/otherShapes.length);
    return shuffle(SEARCH_STICKER_COLORS,random).slice(0,count).map(color=>({shape,color,detail:pick(details,random)}));
  });
  const lookalikeCount = LEVELS[level].items-targetCount-unrelated.length;
  const lookalikes = targets.flatMap(({shape,color,detail},index)=>{
    const count = Math.ceil((lookalikeCount-index)/targets.length);
    const close = shuffle(details.filter(value=>value!==detail),random)
      .slice(0,Math.min(sameColor,count)).map(detail=>({shape,color,detail}));
    const otherColors = SEARCH_STICKER_COLORS.filter(value=>value!==color)
      .flatMap(color=>details.map(detail=>({shape,color,detail})));
    return [...close,...shuffle(otherColors,random).slice(0,count-close.length)];
  });
  return {targets,options:[...unrelated,...lookalikes].map(stimulus=>({...stimulus,target:false}))};
}

function classicSearch(level, random, material, targetCount, stimulusVersion, targetColor, targetShapes) {
  const letter=material==='letters', stickers=!letter&&stimulusVersion>=FIRST_SEARCH_SHAPE_VERSION;
  const shapes = letter ? ['letter-F','letter-E','letter-P','letter-R','letter-L'] : stickers ? originalStickers : ['star', 'circle', 'diamond', 'square', 'triangle'];
  const colors = ['blue', 'green', 'purple', 'pink'];
  const revised=stimulusVersion>=6,rich=stimulusVersion>=8;
  const details=letter?(rich?[0,1,2,3,4,5,6]:[0,1,2,3]):rich?[0,1,2,3,4,5,6,7,8,9,10,11]:revised?[0,1,2,3,4,5,6,7]:[0,1,2,3];
  const targetDetails=letter?(level==='easy'?[1]:rich&&level==='hard'?[4,5,6]:[1,2,3]):level==='easy'?[1,2]:level==='medium'?[1,2,3,4,5]:rich?[4,5,6,7,8,9,10,11]:[4,5,6,7];
  const target = { shape: targetShapes[0] ?? pick(shapes, random), color: pick(colors, random), detail: revised?pick(targetDetails,random):level === 'easy' ? 0 : Math.floor(random() * 4) };
  if(colors.includes(targetColor))target.color=targetColor;
  const targets = [target];
  if (targetCount === 2) targets.push(level === 'hard' ? { ...target, detail: revised?pick(targetDetails.filter(detail=>detail!==target.detail),random):(target.detail + 1 + Math.floor(random() * 3)) % 4 } : {
    shape: level === 'medium' ? target.shape : targetShapes[1] ?? pick(shapes.filter(shape=>shape!==target.shape), random),
    color: pick(colors.filter(color=>color!==target.color), random), detail: revised?pick(targetDetails,random):level === 'easy' ? 0 : Math.floor(random() * 4),
  });
  let pool = shapes.flatMap(shape => colors.flatMap(color => details.map(detail => ({ shape, color, detail }))));
  if (level === 'medium') pool = pool.filter(s => s.shape === target.shape);
  if (level === 'hard') pool = pool.filter(s => s.shape === target.shape && s.color === target.color);
  pool = pool.filter(s => !targets.some(target=>sameStimulus(s,target)));
  const optionCount=(revised?LEVELS[level].items:LEGACY_ITEM_COUNTS[level])-targets.length;
  const variety = stickers&&level==='easy'
    ? shuffle(shapes.filter(shape=>!targets.some(target=>target.shape===shape)),random).slice(0,6-targets.length)
      .map(shape=>pick(pool.filter(stimulus=>stimulus.shape===shape),random))
    : [];
  if(variety.length)pool=pool.filter(stimulus=>!variety.some(sample=>sameStimulus(stimulus,sample)));
  // Cover the available lookalikes before repeating them, instead of letting a
  // random draw omit most details from a hard board. Retain old seeded boards.
  const remaining=optionCount-variety.length;
  const options = rich ? [...variety,...Array.from({length:Math.ceil(remaining/pool.length)},()=>shuffle(pool,random)).flat().slice(0,remaining)].map(stimulus=>({...stimulus,target:false})) : Array.from({ length: optionCount }, () => ({ ...pick(pool, random), target: false }));
  return {targets,options};
}

export function generateSearch(level, random = Math.random, layout = 'grid', material = 'shapes', targetCount = 1, stimulusVersion = PRESENTATION_VERSION, targetColor=null, targetShapes=[]) {
  const {targets,options} = material!=='letters'&&stimulusVersion>=SEARCH_SHAPE_VERSION
    ? illustratedSearch(level,random,targetCount,targetColor,targetShapes)
    : classicSearch(level,random,material,targetCount,stimulusVersion,targetColor,targetShapes);
  const revised=stimulusVersion>=6;
  const choices = shuffle([...options, ...targets.map((stimulus,targetIndex)=>({ ...stimulus, target: true, targetIndex }))], random);
  const columns = level === 'hard' ? 5 : 4, rows = Math.ceil(choices.length/columns);
  if (layout === 'scattered') choices.forEach((choice,index)=>{
    choice.position={x:100*(index%columns+.5+(random()-.5)*(revised ? .10 : .12))/columns,y:100*(Math.floor(index/columns)+.5+(random()-.5)*(revised ? .30 : .34))/rows};
    choice.angle=(random()-.5)*(revised?10:4);
  });
  return { target:targets[0], targets, choices, columns, rows };
}

function stickerDeck(random, shapeGroups) {
  const groups = shuffle(shapeGroups, random).map(group=>shuffle(group, random));
  // Draw from each category before cycling back to the first one.
  return groups[0].flatMap((_, index)=>groups.map(group=>group[index]));
}

export class SearchSession extends Session {
  constructor(options) {
    super({ ...options, gameId:'search', variant:searchVariant(options) });
    this.material = options.material === 'letters' ? 'letters' : 'shapes';
    this.layout = options.layout === 'scattered' ? 'scattered' : 'grid';
    this.targetCount = options.targetCount === 2 ? 2 : 1;
    this.reactionMeasure = 'search-onset'; this.index = 0;this.pacedRounds=this.experienceVersion===1&&options.pacedRounds===true;this.roundBreak=null;
    this.total = options.practice ? PROTOCOL.practiceTrials : PROTOCOL.searchRounds;
    this.maxScore = this.total * this.targetCount; this.roundTargets=[];
    const groups=this.stimulusVersion>=SEARCH_SHAPE_VERSION?SEARCH_SHAPE_GROUPS:ORIGINAL_SEARCH_SHAPE_GROUPS;
    this.targetShapes=this.material==='shapes'&&this.stimulusVersion>=FIRST_SEARCH_SHAPE_VERSION?stickerDeck(this.random,groups):[];
    this.newRound();
  }
  get score() { return this.metrics.hits; }
  get preview() { return this.clock.elapsed < this.revealAt; }
  get remainingMs() { return Math.max(0, this.deadline - this.clock.elapsed); }
  drawBoard(index) {
    const count=this.level==='easy'||this.stimulusVersion>=SEARCH_SHAPE_VERSION?this.targetCount:1;
    return generateSearch(this.level, this.random, this.layout, this.material, this.targetCount, this.stimulusVersion,
      this.stimulusPlan?.colorsByPhase[index]?.[0], this.targetShapes.slice(index*count,(index+1)*count));
  }
  newRound() {
    const paused=this.clock.paused;this.clock.pause();
    this.current = this.drawBoard(this.index);
    this.roundTargets[this.index]=this.current.targets.map(target=>({...target}));
    this.rejected = new Set(); this.found = new Set();this.feedback=uiText('نمونهٔ تازه را به خاطر بسپار.');this.feedbackKind='';
    this.revealAt = this.clock.elapsed + this.timing.previewMs;
    this.deadline = this.revealAt + this.timing.searchMs;
    if(!paused)this.clock.resume();
  }
  next() {
    if(this.reviewEnabled){this.beginReview({kind:'search',targets:this.current.targets,found:this.found.size,total:this.targetCount});return;}
    if(this.pacedRounds&&!this.practice&&this.index+1<this.total){
      this.roundBreak={round:this.index+1,found:this.found.size,total:this.targetCount};this.clock.pause();return;
    }
    this.advanceRound();
  }
  continueRound(){if(!this.roundBreak)return false;this.roundBreak=null;this.clock.resume();this.advanceRound();return true;}
  resume(){if(!this.roundBreak)super.resume();}
  advanceRound(){this.index++;if(this.index>=this.total)this.finish();else this.newRound();}
  continueReview(){if(!this.review)return;this.review=null;this.clock.resume();this.advanceRound();}
  tick() {
    if (this.done || this.paused || this.clock.elapsed < this.deadline) return;
    for (const [index,stimulus] of this.current.choices.entries()) if (stimulus.target && !this.found.has(index)) this.record(true, false, null, { round: this.index + 1, stimulus, choiceIndex:index });
    this.feedback = uiText('وقت این دور تموم شد؛ نمونهٔ بعدی رو به خاطر بسپار.'); this.feedbackKind = 'wrong'; this.next();
  }
  choose(index) {
    if (this.done || this.paused || this.preview || !Number.isInteger(index)) return null;
    if (this.clock.elapsed >= this.deadline) { this.tick(); return null; }
    if (this.rejected.has(index) || this.found.has(index) || !this.current.choices[index]) return null;
    const stimulus = this.current.choices[index], target = stimulus.target;
    this.record(target, true, target ? this.clock.elapsed - this.revealAt : null, { round: this.index + 1, stimulus, choiceIndex:index });
    this.feedback = target ? uiText('دقیقاً همون بود! آفرین.') : uiText('شبیهشه، ولی همون نیست. دوباره نگاه کن!'); this.feedbackKind = target ? 'good' : 'wrong';
    if (target) {
      this.found.add(index);
      if (this.found.size === this.targetCount) this.next();
      else this.feedback = uiText('یکی رو پیدا کردی! حالا هدف دوم رو پیدا کن.');
    } else this.rejected.add(index);
    return target;
  }
  get result() { return { ...super.result, targetsPerRound: this.targetCount, rounds: this.total,roundFlow:!this.practice&&this.pacedRounds?'ready':'continuous' }; }
}
