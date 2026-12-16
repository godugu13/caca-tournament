import { Component, OnInit, ChangeDetectorRef, ChangeDetectionStrategy, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { timeout, Subscription } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { AppConfigService } from '../../services/app-config.service';
interface Player {id:string;name:string;grade:number|null;historicalRank:number|null;style:string;preference:string;description:string;team:string|null;}
interface Lineup {round:number;opponent:string|null;singles:number;strict:boolean;own:number[]|null;
 fixtures:{type:string;own:string;other:string;venue:number;wave:number}[];}
interface View {lineup?:Lineup|null;teamsLocked?:boolean;rosterNames:string[];token:string;draftGrade:number|null;draftPaused:boolean;activeCaptain:number|null;eventName:string;teamName:string;logo:string;captainRank:number;teamSize:number;players:Player[];}
@Component({changeDetection:ChangeDetectionStrategy.Default,standalone:true,imports:[CommonModule,FormsModule],template:`
<section><h1>Captain Portal</h1><p role="status" [class.problem]="message!=='Selection locked.'">{{message}}</p>
<form *ngIf="!view" (ngSubmit)="login()">
<button type="button" [disabled]="busy" (click)="toggleSetup()">{{activateMode?'Back to login':'First-time password setup'}}</button>
<button type="button" [disabled]="busy" *ngIf="!recoverMode" (click)="beginRecovery()">Use admin code</button>
<p *ngIf="recoverMode">Missed setup or forgot your password? Ask the admin for a one-time code. Enter it below to set your password.</p>
<label>Team Event<select name="event" [(ngModel)]="id" required [disabled]="busy"><option value="">Select event</option><option *ngFor="let e of events" [value]="e.id">{{e.name}}</option></select></label>
<label>Registered phone<input name="phone" type="tel" autocomplete="username" [(ngModel)]="phone" required [disabled]="busy"></label>
<small>Use the phone number on your captain roster.</small>
<label *ngIf="recoverMode">One-time admin code<input name="recoveryCode" autocomplete="one-time-code" [(ngModel)]="recoveryCode" required [disabled]="busy"></label>
<label for="capPass">{{activateMode?'Create password':'Password'}}</label>
<div class="secret"><input id="capPass" name="password" [type]="showPassword?'text':'password'" [attr.autocomplete]="activateMode?'new-password':'current-password'" [(ngModel)]="password" [disabled]="busy" required maxlength="72"><button class="eye" type="button" [attr.aria-label]="showPassword?'Hide password':'Show password'" [attr.aria-pressed]="showPassword" (click)="showPassword=!showPassword">
 <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
 <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path *ngIf="showPassword" d="M3 3L21 21"/></svg></button></div>
<ng-container *ngIf="activateMode">
<small [class.problem]="password.length>0 && password.length<10">Use 10–72 characters.</small>
<label for="capRepeat">Confirm password</label>
<div class="secret"><input id="capRepeat" name="confirm" [type]="showConfirm?'text':'password'" autocomplete="new-password" [(ngModel)]="confirm" [disabled]="busy" required maxlength="72"><button class="eye" type="button" [attr.aria-label]="showConfirm?'Hide confirmation password':'Show confirmation password'" [attr.aria-pressed]="showConfirm" (click)="showConfirm=!showConfirm">
 <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
 <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path *ngIf="showConfirm" d="M3 3L21 21"/></svg></button></div>
<small class="problem" *ngIf="confirm && password!==confirm">Passwords do not match.</small>
</ng-container>
<button type="submit" class="signin" [disabled]="busy || !id || !phone || !password || (recoverMode && !recoveryCode.trim()) || (activateMode && (password!==confirm || password.length<10))">{{busy?'Please wait…':recoverMode?'Set password and sign in':activateMode?'Create password':'Captain Login'}}</button></form>
<ng-container *ngIf="view as v"><header><div class="identity"><img *ngIf="v.logo" [src]="v.logo" alt="Team logo"><h2>{{v.teamName}}</h2><p>{{v.eventName}} · C{{v.captainRank}}</p></div><div class="live-roster"><h3>My Team Roster</h3><div class="roster-row" *ngFor="let g of grades"><b>{{g===1?'C'+v.captainRank:'G'+g}}</b><span [class.pending]="!v.rosterNames[g-1]" [class.captain-name]="g===1">{{v.rosterNames[g-1] || "Awaiting selection"}}<small *ngIf="g===1">Captain</small></span></div></div></header><button [disabled]="busy" (click)="logout()">Captain Logout</button><ng-container *ngIf="v.teamsLocked">
<p class="locked" role="status">Teams Locked</p>
<p *ngIf="!v.lineup">No active SRR pairing.</p>
<article *ngIf="v.lineup as l">
<h3>SRR Round {{l.round}} · {{l.opponent?'vs '+l.opponent:'BYE'}}</h3>
<ng-container *ngIf="l.opponent">
<div *ngIf="!l.fixtures.length">
<p>{{l.own?'Lineup locked. Waiting for the other captain.':l.strict?'Same rank order is required. Review and lock.':'Select a player to swap positions. Your order stays private until both captains lock.'}}</p>
<label *ngFor="let g of grades; let i=index">{{slotLabel(i,l.singles)}}
<select [ngModel]="order[i]" (ngModelChange)="swap(i,$event)" [disabled]="busy || l.strict || !!l.own">
<option *ngFor="let name of v.rosterNames;let j=index" [ngValue]="j">G{{j+1}} · {{name}}</option>
</select></label>
<button class="active" *ngIf="!l.own" (click)="submit(l)" [disabled]="busy">Lock lineup</button>
<p role="alert" *ngIf="lineupError">{{lineupError}}</p>
</div>
<div class="fixture" *ngFor="let m of l.fixtures"><strong>{{m.type}} · Venue #{{m.venue}} · Wave {{m.wave}}</strong><p>{{m.own}} vs {{m.other}}</p></div>
</ng-container></article></ng-container>
<ng-container *ngIf="!v.teamsLocked"><h3>Live draft</h3><p role="status">{{rosterComplete(v.rosterNames)?'Draft completed — Waiting for Admin to lock teams':v.draftPaused?'Draft paused':v.activeCaptain===v.captainRank?'IT IS YOUR TURN!':v.activeCaptain?'Waiting for C'+v.activeCaptain:'Waiting for Admin to activate a grade'}} · {{v.draftGrade?'G'+v.draftGrade:''}}</p><button (click)="sound=!sound">{{sound?'Mute turn sound':'Enable turn sound'}}</button><h3>Player pool</h3><p>Browse all grades. Only the active captain can lock an available player.</p><div class="tabs"><button *ngFor="let g of grades" (click)="selectGrade(g)" [class.active]="grade===g">G{{g}}</button></div><article *ngFor="let p of visible"><strong>{{p.name}}</strong><small>G{{p.grade}} · Rank {{p.historicalRank || 'Unassigned'}}</small><p>{{p.style}} {{p.preference}}</p><p *ngIf="p.description">{{p.description}}</p><small>{{p.team || 'Available'}}</small><button *ngIf="!p.team && !v.draftPaused && v.activeCaptain===v.captainRank && v.draftGrade===p.grade" [disabled]="busy" (click)="pick(p)">Confirm & lock player</button></article><p *ngIf="!visible.length">No players in this grade.</p></ng-container></ng-container></section>`,styles:[`.secret{position:relative}.secret input{padding-right:48px;margin:0}.secret button.eye{display:grid;place-items:center;position:absolute;right:2px;top:50%;transform:translateY(-50%);width:40px;height:40px;padding:0;background:transparent;color:#28576d;border:0}.eye:focus-visible{outline:2px solid #275e73}.signin{margin-top:16px}.locked{color:#b42318;font-weight:600}.problem,[role=alert]{color:#b42318;font-weight:400}.fixture{padding:12px 0;border-top:1px solid #cadde6}section{max-width:780px;margin:auto;padding:16px;color:#16354c}form,article{border:1px solid #c7dbe7;border-radius:10px;padding:16px;margin:10px 0}label{display:block;margin:12px 0}input,select{display:block;width:100%;box-sizing:border-box;padding:12px;border:1px solid #a7bdce;border-radius:6px}button{padding:10px;border:1px solid #006b91;border-radius:6px;background:white;color:#006b91}form button,.active{background:#285b71;color:white}button:disabled{opacity:.5}header{background:#006b91;color:white;text-align:center;padding:16px;border-radius:10px}header{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:center}.identity,.live-roster{min-width:0;overflow-wrap:anywhere}.live-roster{background:white;color:#16354c;text-align:left;padding:12px;border-radius:8px}.live-roster h3{margin:0 0 8px}.roster-row{display:grid;grid-template-columns:42px 1fr;gap:6px;padding:6px 0;border-bottom:1px solid #dce8ef}.pending{color:#52697b;font-size:12px}.captain-name{font-weight:bold}@media(max-width:380px){header{grid-template-columns:1fr}}header img{width:70px;height:70px;object-fit:contain;background:white}small{display:block;color:#52697b}.tabs{display:flex;flex-wrap:wrap;gap:6px}article p{margin:6px 0}`]})
export class CaptainComponent implements OnInit, OnDestroy {
  rosterComplete(names: string[]): boolean { return names.every(Boolean); }
 events:{id:string;name:string}[]=[];id='';phone='';password='';message='';busy=false;view:View|null=null;grade=2;
 activateMode=false;showConfirm=false;showPassword=false;confirm='';
 private requests=new Subscription(); private timer:any; private polling=false; sound=false;
 private headers(){return {headers:{'X-Captain-Token':this.view?.token??''}};}
 private submission=0;
 order:number[]=[];
 lineupError='';
 slotLabel(i:number,s:number){
  return i<s?'Singles '+(i+1):'Doubles '+(Math.floor((i-s)/2)+1)+' · Player '+((i-s)%2+1);
 }
 swap(i:number,j:number){
  const k=this.order.indexOf(j);
  if(k>=0)[this.order[i],this.order[k]]=[this.order[k],this.order[i]];
 }
 submit(l:Lineup){
  if(!this.view||this.busy||l.own||!confirm('Lock lineup for SRR '+l.round+'? This cannot be changed.'))return;
  const token=this.view.token;
  this.submission++;
  this.busy=true;
  this.lineupError='';
  this.requests.add(this.http.post<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/lineup',
   {round:l.round,order:this.order},this.headers()).pipe(timeout(20000)).subscribe({
    next:v=>{if(this.view?.token!==token)return;this.busy=false;this.apply(v);},
    error:e=>{if(this.view?.token!==token)return;this.busy=false;this.lineupError=e.status===409?'Another update was saved. Review and retry.':'Check lineup status before retrying.';this.cdr.detectChanges();}
   }));
 }
 private apply(v:View){
  if(v.lineup&&(v.lineup.own||this.view?.lineup?.round!==v.lineup.round||this.view?.token!==v.token)){
   this.order=v.lineup.own??v.rosterNames.map((_,i)=>i);
   this.lineupError='';
  }
const was=this.view?.activeCaptain===this.view?.captainRank&&!this.view?.draftPaused;this.view=v;if(!was&&v.activeCaptain===v.captainRank&&!v.draftPaused){this.grade=v.draftGrade??2;if(this.sound){try{const a=new AudioContext();const o=a.createOscillator();o.connect(a.destination);o.start();o.stop(a.currentTime+.15);o.onended=()=>{void a.close();};}catch{}}}this.cdr.detectChanges();}
 private poll(){if(!this.view||this.busy||this.polling)return;this.polling=true;const request=this.submission;const token=this.view.token;this.requests.add(this.http.get<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/draft',this.headers()).pipe(timeout(10000)).subscribe({next:v=>{this.polling=false;if(this.view?.token===token&&!this.busy&&request===this.submission)this.apply(v);},error:e=>{this.polling=false;if(this.view?.token!==token)return;if(e.status===401){this.logout();this.message='Session expired. Log in again.';}else this.message='Live refresh interrupted; retrying.';this.cdr.detectChanges();}}));}
 pick(p:Player){if(!this.view||this.busy||this.polling||!confirm('Lock '+p.name+'?'))return;this.busy=true;this.requests.add(this.http.post<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/pick',{playerId:p.id,grade:p.grade},this.headers()).pipe(timeout(20000)).subscribe({next:v=>{this.busy=false;this.message='Selection locked.';this.apply(v);},error:e=>{this.busy=false;this.message='Selection not confirmed. Check live roster before retrying.';this.cdr.detectChanges();}}));}

 constructor(private http:HttpClient,private config:AppConfigService,private cdr:ChangeDetectorRef){}
 private get url(){return this.config.apiBaseUrl()+'/team-events';}
 ngOnInit(){this.timer=setInterval(()=>this.poll(),2000);this.requests.add(this.http.get<{id:string;name:string}[]>(this.url+'/captain/events').pipe(timeout(20000)).subscribe({next:e=>{this.events=e;if(e.length===1)this.id=e[0].id;if(!e.length)this.message='No captain events available.';this.cdr.detectChanges();},error:()=>{this.message='Unable to load events. Try refreshing.';this.cdr.detectChanges();}}));}
 ngOnDestroy(){clearInterval(this.timer);this.requests.unsubscribe();}
 get grades(){return Array.from({length:this.view?.teamSize??0},(_,i)=>i+1);}
 get visible(){return (this.view?.players??[]).filter(p=>p.grade===this.grade).sort((a,b)=>(a.historicalRank??999999)-(b.historicalRank??999999));}
 recoverMode=false;recoveryCode='';
 beginRecovery(){
  this.activateMode=false;this.toggleSetup();this.recoverMode=true;
 }
 toggleSetup(){
  this.recoveryCode='';this.recoverMode=false;
  this.activateMode=!this.activateMode;
  this.showPassword=this.showConfirm=false;
  this.password=this.confirm=this.message='';
 }
 login(){
  if(this.busy||!this.id)return;
  if(!/\d/.test(this.phone)){this.message='Enter the phone number shown on the captain card.';return;}
  if(this.recoverMode&&!this.recoveryCode.trim()){this.message='Enter the one-time code from the admin.';return;}
  if(this.activateMode&&(this.password.length<10||this.password.length>72||this.confirm!==this.password)){
   this.message='Enter matching passwords of 10–72 characters.';return;
  }
  this.busy=true;this.message='';const password=this.password;this.showConfirm=false;this.showPassword=false;this.password='';this.confirm='';this.requests.add(this.http.post<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/'+(this.activateMode?'activate':'login'),{phone:this.phone,password,code:this.recoverMode?this.recoveryCode.trim():null}).pipe(timeout(20000)).subscribe({next:v=>{this.apply(v);this.recoveryCode='';this.recoverMode=false;this.activateMode=false;this.showConfirm=false;this.showPassword=false;this.grade=2;this.busy=false;this.cdr.detectChanges();},error:e=>{this.busy=false;this.message=e.name==='TimeoutError'?'Login timed out. Check the backend and retry.':e.status===0?'Cannot reach backend. Check that it is running.':e.status>=500?'Backend error. Check server logs.':e.status===429?'Wait a few seconds before retrying.':e.status===409?'Account already registered. Log in or contact Admin.':this.activateMode?(e.status===400&&e.error?.message?e.error.message:'Check the event and phone. Ask the admin to confirm this number belongs to exactly one captain.'):'Check the event, phone and password. For a reset, ask the admin for a code and select Use admin code.';this.cdr.detectChanges();}}));}
 selectGrade(g:number){this.grade=g;this.cdr.detectChanges();}
 logout(){if(this.view)this.requests.add(this.http.post(this.url+'/'+encodeURIComponent(this.id)+'/captain/logout',{},this.headers()).subscribe({error:()=>{}}));this.recoveryCode='';this.recoverMode=false;this.activateMode=false;this.showConfirm=false;this.showPassword=false;this.confirm='';this.view=null;this.phone='';this.password='';this.message='';this.busy=false;this.cdr.detectChanges();}
}
