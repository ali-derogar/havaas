import {t as uiText} from '../i18n.js';
import { Session, ActiveClock } from './session.js';
import { RULE_NOTICE_MS } from '../config.js';

export class ReactionSession extends Session {
  constructor(options, trials) {
    super(options); this.trials = trials; this.index = 0; this.onset = 0; this.response = null; this.gate = false;
    Object.assign(this,this.timing);
    this.transitionClock=null;
    this.maxScore = trials.filter(t => t.scored !== false && t.target).length;
    this.total = trials.filter(t => t.scored !== false).length;
  }
  get current() { return this.trials[this.index]; }
  get position() { return this.trials.slice(0, this.index).filter(t => t.scored !== false).length; }
  get score() { return Math.max(0, this.metrics.hits - this.metrics.falseAlarms); }
  get visible() { return !this.done && !this.gate && !this.paused && this.clock.elapsed - this.onset < this.visibleMs; }
  get remainingMs() { return Math.max(0, this.intervalMs - (this.clock.elapsed - this.onset)); }
  tick() {
    if(this.transitionClock){
      if(!this.transitionClock.paused&&this.transitionClock.elapsed>=RULE_NOTICE_MS){
        this.transitionClock=null;this.gate=false;this.clock.resume();this.onset=this.clock.elapsed;
      }
      return;
    }
    const elapsed=this.clock.elapsed;
    while(!this.done&&!this.paused&&!this.gate&&elapsed-this.onset>=this.intervalMs){
      const old=this.current,deadline=this.onset+this.intervalMs;
      if (old.scored !== false) this.record(old.target, !!this.response, this.response?.reactionMs ?? null, { atMs:Math.round(deadline),phase: old.phase, stimulus: old.stimulus, ...(this.response ? { selectedTarget: this.response.selectedTarget, selectedStimulus: this.response.selectedStimulus } : {}) });
      if (old.scored !== false && !this.response) {
        this.feedback = old.target ? uiText('هدف از دست رفت؛ در نوبت بعد با دقت نگاه کن.') : uiText('آفرین! به محرک غیرهدف پاسخ ندادی.');
        this.feedbackKind = old.target ? 'wrong' : 'good';
      }
      if (old.scored !== false && this.reviewEnabled) {
        this.beginReview({kind:'reaction',trial:old,outcome:this.outcomes.at(-1)});return;
      }
      this.advanceTrial(deadline);
    }
  }
  advanceTrial(atMs=this.clock.elapsed) {
    const old=this.current;this.index++;this.response=null;
    if(this.index>=this.trials.length){this.finish();return;}
    this.onset=atMs;
    if(old.phase!==this.current.phase){
      this.onPhaseChange?.(this.current.phase);
      if(this.experienceVersion>=2&&this.experienceVersion<4&&!this.practice&&this.gameId==='hunt')return;
      this.gate=true;this.clock.pause();
      if(!this.practice&&((this.experienceVersion>=2&&this.gameId==='stroop')||(this.experienceVersion>=4&&this.gameId==='hunt')))this.transitionClock=new ActiveClock(this.clock.now);
    }
  }
  continueReview(){if(!this.review)return;this.review=null;this.clock.resume();this.advanceTrial();}
  respond(selectedTarget = this.current?.target, selectedStimulus = this.current?.stimulus) {
    if (this.done || this.paused || this.gate) return null;
    // Expired input belongs to the old display, never to an unseen next trial.
    if (this.clock.elapsed - this.onset >= this.intervalMs) { this.tick(); return null; }
    if (this.response || this.current.scored === false) return null;
    this.response = { reactionMs: this.clock.elapsed - this.onset, selectedTarget, selectedStimulus };
    const correct = this.current.target && selectedTarget;
    this.feedback = correct ? uiText('آفرین، درست بود!') : uiText('این یکی هدف نبود؛ با دقت ادامه بده.');
    this.feedbackKind = correct ? 'good' : 'wrong';
    return correct;
  }
  respondToStimulus(index, choiceIndex = null) {
    if (index !== this.index || !this.visible) return null;
    if (choiceIndex !== null) {
      const choice = Number.isInteger(choiceIndex) ? this.current.choices?.[choiceIndex] : null;
      if (!choice || this.choiceSelectable?.(choice)===false) return null;
      return this.respond(choice.target, choice.stimulus);
    }
    return this.respond();
  }
  pause() { super.pause();this.transitionClock?.pause(); }
  resume() {
    if(this.transitionClock){this.transitionClock.resume();return;}
    if (this.gate || this.review) return;
    super.resume();
    // A replay is the same trial. Its previous response, if any, remains locked.
    if (!this.response && !this.moving) this.onset = this.clock.elapsed;
  }
  acknowledge() { if (!this.gate||this.transitionClock) return; this.gate = false; this.clock.resume(); this.onset = this.clock.elapsed; }
}
